import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isbot } from 'isbot';
import { RenderPool } from './pool.js';
import path from 'node:path';

class HtmlCache {
  private readonly maxBytes: number;
  private readonly entries = new Map<string, { html: string; at: number; status: number }>();
  bytes = 0;

  constructor(maxBytes: number) {
    this.maxBytes = maxBytes;
  }
  get(key: string): { html: string; at: number; status: number } | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined)
      return undefined;

    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }
  set(key: string, html: string, status: number): void {
    const prev = this.entries.get(key);
    if (prev !== undefined) {
      this.bytes -= prev.html.length;
      this.entries.delete(key);
    }

    this.entries.set(key, { html, at: Date.now(), status });
    this.bytes += html.length;
    while (this.bytes > this.maxBytes && this.entries.size > 0) {
      const oldest = this.entries.keys().next();
      if (oldest.done)
        break;

      const removed = this.entries.get(oldest.value);
      if (removed !== undefined)
        this.bytes -= removed.html.length;

      this.entries.delete(oldest.value);
    }
  }
  stats(): { entries: number; bytes: number } {
    return { entries: this.entries.size, bytes: this.bytes };
  }
}

function readCookie(header: string | undefined, name: string): string {
  if (!header)
    return '';

  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0 || part.slice(0, index).trim() !== name)
      continue;

    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return part.slice(index + 1).trim();
    }
  }

  return '';
}
function isDocumentRequest(pathname: string): boolean {
  if (pathname === '/' || pathname.endsWith('/'))
    return true;

  const extension = path.extname(pathname).toLowerCase();
  return extension === '' || extension === '.html';
}
function wantsMarkdown(req: IncomingMessage): boolean {
  return /(^|,)\s*text\/markdown\s*(?:[;,]|\s*$)/i.test(req.headers.accept || '');
}
function isWalkable(rawUrl: string): boolean {
  const candidates = [rawUrl];
  try {
    candidates.push(decodeURIComponent(rawUrl));
  } catch { }
  for (const candidate of candidates) {
    if (walkableSegment.test(candidate.split(/[?#]/)[0]))
      return true;
  }
  return false;
}
function resolveStatic(pathname: string): string | null {
  let target: string;
  try {
    target = path.normalize(decodeURIComponent(pathname).replace(/^[/\\]+/, ''));
  } catch {
    return null;
  }

  if (target === '' || target === '..' || target.startsWith('..' + path.sep))
    return null;

  if (target.toLowerCase().startsWith('server' + path.sep) || target.toLowerCase() === 'server')
    return null;

  const file = path.join(config.distDir, target);
  if (!file.startsWith(config.distDir))
    return null;

  return file;
}
function wrapShell(shell: string, inner: string, forBot: boolean): string {
  let html = shell.replace(/<div id="root"><\/div>/, '<div id="root">' + inner + '</div>');
  if (html === shell)
    html = shell.replace(/<div id="root">/, '<div id="root">' + inner);

  if (!html.includes(inner))
    html = html.replace(/<\/head>/, inner + '</head>');

  const bypass = '<style id="fx-bypass">.fx-in,.gate-view{animation:none !important}</style>';
  if (!html.includes('fx-bypass'))
    html = html.includes('<head>') ? html.replace('<head>', '<head>' + bypass) : html.replace(/<html[^>]*>/, (m) => m + bypass);

  if (forBot)
    html = html.replace(/<script type="module"[^>]*src="[^"]*"[^>]*><\/script>/g, '').replace(/<link rel="modulepreload"[^>]*>/g, '');

  return html;
}
const headReplacements: RegExp[] = [
  /<meta name="description"[^>]*>\s*/g,
  /<meta name="robots"[^>]*>\s*/g,
  /<meta property="og:title"[^>]*>\s*/g,
  /<meta property="og:description"[^>]*>\s*/g,
  /<meta property="og:url"[^>]*>\s*/g,
  /<meta property="og:image[^>]*>\s*/g,
  /<meta name="twitter:image"[^>]*>\s*/g,
  /<meta name="twitter:title"[^>]*>\s*/g,
  /<meta name="twitter:description"[^>]*>\s*/g,
  /<meta name="twitter:url"[^>]*>\s*/g,
  /<link rel="canonical"[^>]*>\s*/g,
  /<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/g
];
function applyHead(shell: string, head: { title: string; tags: string } | null): string {
  if (head == null)
    return shell;

  const titleTag = '<title>' + head.title + '</title>';
  let html = shell.replace(/<title>[\s\S]*?<\/title>/, () => titleTag);
  if (html === shell)
    html = shell.includes('<head>') ? shell.replace('<head>', () => '<head>' + titleTag) : shell.replace(/<html[^>]*>/, (m) => m + titleTag);

  for (const pattern of headReplacements)
    html = html.replace(pattern, '');

  if (html.includes('</head>'))
    return html.replace('</head>', () => head.tags + '</head>');

  return html.replace(titleTag, () => titleTag + head.tags);
}
function main(): void {
  if (!staticOnly) {
    pool.start().then(() => {
      console.log('[ssr] render pool ready (%d workers, keep-alive %dm)', config.workers, Math.round(KEEP_ALIVE_MS / 60000));
      for (const warm of ['/', '/explorer', '/?view=pairs'])
        pool.render({ path: warm, account: '', quote: '' }).then((r) => console.log('[ssr] warmed %s route=%s %dms', warm, r.route, r.ms)).catch(() => { });
      void loadDocsSitemap()
        .then(() => pool.sitemap())
        .then((xml) => { sitemapCache = { xml: appendDocsSitemap(xml), at: Date.now() }; })
        .catch(() => { });
    }).catch((error: unknown) => {
      console.error('[ssr] render pool init failed: %s', String((error as Error | null)?.stack || error));
    });
  } else {
    console.log('[ssr] network=%s is not eligible for pre-rendering, serving static SPA shell only', config.network);
  }
  server.listen(config.port, config.host, () => console.log('[ssr] listening on http://%s:%d dist=%s network=%s', config.host, config.port, config.distDir, config.network));
}
function shutdown(signal: string): void {
  console.log('[ssr] %s received, shutting down', signal);
  pool.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
}
function fail(message: string): never {
  console.error('[ssr] %s\n%s', message, usage);
  process.exit(2);
}
function parseArgs(argv: string[]): {
  host: string,
  port: number,
  distDir: string,
  network: string,
  validator: string | null,
  exchange: string | null,
  workers: number,
  verbose: boolean
} {
  const values: Record<string, string> = {};
  let verbose = false;
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (!token.startsWith('--'))
      fail(`unexpected argument '${token}'`);

    const name = token.slice(2);
    if (name === 'verbose') {
      verbose = true;
      continue;
    }

    if (name !== 'host' && name !== 'port' && name !== 'network' && name !== 'validator' && name !== 'exchange' && name !== 'workers')
      fail(`unknown option '--${name}'`);

    if (name in values)
      fail(`option '--${name}' specified twice`);

    const value = argv[index + 1];
    if (value == null || value.startsWith('--'))
      fail(`option '--${name}' requires a value`);

    values[name] = value;
    index++;
  }

  const port = Number(values.port ?? '18422');
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    fail(`invalid --port '${values.port}'`);

  let workers = RenderPool.autoSize();
  if ('workers' in values) {
    const requested = Number(values.workers);
    if (!Number.isInteger(requested) || requested < 1 || requested > 32)
      fail(`invalid --workers '${values.workers}' (1..32)`);
    workers = requested;
  }

  return {
    host: values.host ?? '0.0.0.0',
    port,
    distDir: path.resolve(here, '..'),
    network: (values.network ?? 'mainnet').toLowerCase(),
    validator: values.validator != null ? values.validator.replace(/^(?:wss?|https?):\/\//, '') : null,
    exchange: values.exchange != null ? values.exchange.replace(/^(?:wss?|https?):\/\//, '') : null,
    workers,
    verbose
  };
}
function addressNetwork(address: string): string {
  if (address.startsWith('tcrt1'))
    return 'regtest';

  if (address.startsWith('tct1'))
    return 'testnet';

  return 'mainnet';
}
async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  let file = resolveStatic(pathname);
  if (file == null) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  let body: Buffer;
  try {
    const info = await stat(file);
    if (info.isDirectory())
      file = path.join(file, 'index.html');
    body = await readFile(file);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(file).toLowerCase();
  const headers: Record<string, string> = {
    'Content-Type': contentTypes[ext] || 'application/octet-stream',
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
  };
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}
async function loadShell(): Promise<string> {
  const info = await stat(path.join(config.distDir, 'index.html'));
  if (shellTemplate === null || info.mtimeMs !== shellMtime) {
    shellTemplate = await readFile(path.join(config.distDir, 'index.html'), 'utf8');
    shellMtime = info.mtimeMs;
  }
  return shellTemplate;
}
const OG_CACHE_MAX_ENTRIES = 128;
const OG_TTL_MS = 5 * 60 * 1000;
const ogCache = new Map<string, { buffer: Uint8Array; status: number; at: number }>();
async function serveOgImage(req: IncomingMessage, res: ServerResponse, url: URL, method: string | undefined): Promise<void> {
  const stripped = url.pathname.slice(0, url.pathname.length - '/og.png'.length);
  const path = (stripped.length > 0 ? stripped : '/') + url.search;
  const key = config.network + '|' + path;
  const hit = ogCache.get(key);
  if (hit != null) {
    if (Date.now() - hit.at <= OG_TTL_MS) {
      res.writeHead(hit.status, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400', 'X-SSR': 'cache' });
      res.end(method === 'HEAD' ? undefined : hit.buffer);
      return;
    }

    ogCache.delete(key);
  }

  const quote = readCookie(req.headers.cookie, COOKIE_QUOTE);
  const rendered = await pool.image({ path, quote });
  const buffer = rendered.buffer ?? new Uint8Array(0);
  const status = rendered.status ?? 200;
  if (buffer.length > 0) {
    if (ogCache.size >= OG_CACHE_MAX_ENTRIES)
      ogCache.delete(ogCache.keys().next().value as string);

    ogCache.set(key, { buffer, status, at: Date.now() });
  }

  res.writeHead(status, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400', 'X-SSR': 'rendered', 'X-SSR-Time': String(rendered.ms) });
  res.end(method === 'HEAD' ? undefined : buffer);
}
async function renderDocument(url: URL, cookieHeader: string | undefined, forBot: boolean, markdown: boolean): Promise<{ html: string; status: number; ms: number }> {
  const quote = readCookie(cookieHeader, COOKIE_QUOTE);
  if (markdown) {
    const rendered = await pool.markdown({ path: url.pathname + url.search, quote });
    return { html: rendered.text ?? '', status: rendered.status ?? 200, ms: rendered.ms };
  }

  const account = readCookie(cookieHeader, COOKIE_ACCOUNT);
  const rendered = await pool.render({ path: url.pathname + url.search, account, quote });
  const shell = await loadShell();
  return { html: applyHead(wrapShell(shell, rendered.html ?? '', forBot), rendered.head ?? null), status: rendered.status ?? 200, ms: rendered.ms };
}
async function serveSitemap(res: ServerResponse, method: string | undefined): Promise<void> {
  if (sitemapCache == null || Date.now() - sitemapCache.at >= SITEMAP_TTL_MS) {
    try {
      sitemapCache = { xml: appendDocsSitemap(await pool.sitemap()), at: Date.now() };
    } catch (error) {
      console.error('[ssr] sitemap generation failed: %s', String((error as Error | null)?.message || error));
    }
  }

  if (sitemapCache == null) {
    res.writeHead(503, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    res.end('Sitemap unavailable');
    return;
  }

  const body = Buffer.from(sitemapCache.xml, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'public, max-age=3600'
  });
  res.end(method === 'HEAD' ? undefined : body);
}
async function loadDocsSitemap(): Promise<void> {
  try {
    const xml = await readFile(path.join(config.distDir, 'docs', 'sitemap.xml'), 'utf8');
    docsSitemapUrls = xml.match(/<url>[\s\S]*?<\/url>/g) ?? [];
    console.log('[ssr] docs sitemap loaded: %d urls', docsSitemapUrls.length);
  } catch (error) {
    console.warn('[ssr] docs sitemap unavailable: %s', String((error as Error | null)?.message || error));
  }
}
function appendDocsSitemap(xml: string): string {
  if (docsSitemapUrls.length == 0)
    return xml;
  return xml.replace('</urlset>', () => docsSitemapUrls.join('') + '</urlset>');
}
async function serveSpaShell(res: ServerResponse, reason: string, method: string | undefined): Promise<void> {
  counters.fallbacks++;
  let html: Buffer;
  try {
    html = await readFile(path.join(config.distDir, 'index.html'));
  } catch {
    res.writeHead(503, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    res.end('SSR unavailable and SPA shell missing');
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Vary': 'Cookie',
    'X-SSR': 'fallback'
  });
  res.end(method === 'HEAD' ? undefined : html);
  if (config.verbose)
    console.warn('[ssr] fallback (%s)', reason);
}

let shellMtime = 0;
let shellTemplate: string | null = null;
let sitemapCache: { xml: string; at: number } | null = null;
let docsSitemapUrls: string[] = [];
const here = path.dirname(fileURLToPath(import.meta.url));
const walkableSegment = /(?:^|[/\\])\.{1,2}(?:[/\\]|$)/;
const COOKIE_ACCOUNT = 'tga';
const COOKIE_QUOTE = 'tgq';
const HTML_TTL_MS = 15000;
const HTML_STALE_MS = 60000;
const SITEMAP_TTL_MS = 10 * 60 * 1000;
const HTML_CACHE_BYTES = 48 * 1024 * 1024;
const RENDER_TIMEOUT_MS = 20000;
const RENDER_QUEUE_MAX = 128;
const KEEP_ALIVE_MS = 15 * 60 * 1000;
const SHUTDOWN_GRACE_MS = 3000;
const usage = 'usage: node index.js [--host <host>] [--port <port>] [--network <mainnet|testnet|regtest>] [--validator <host:port>] [--exchange <host:port>] [--workers <n>] [--verbose]';
const config = parseArgs(process.argv.slice(2));
const staticOnly = !['mainnet', 'testnet', 'regtest'].includes(config.network);
const contentTypes: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};
const started = Date.now();
const counters = { documents: 0, rendered: 0, fallbacks: 0, inFlight: 0, renderMsTotal: 0, hits: 0, stale: 0 };
const htmlCache = new HtmlCache(HTML_CACHE_BYTES);
const revalidating = new Set<string>();
const pool = new RenderPool({
  workerEntry: path.join(here, 'worker.js'),
  rtsEntry: path.join(here, 'server.js'),
  network: config.network,
  validator: config.validator,
  exchange: config.exchange,
  appearance: 'dark',
  keepAliveMs: KEEP_ALIVE_MS,
  timeoutMs: RENDER_TIMEOUT_MS,
  queueMax: RENDER_QUEUE_MAX,
  size: config.workers,
  verbose: config.verbose
});
const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain', 'Allow': 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  const rawUrl = req.url || '/';
  if (isWalkable(rawUrl)) {
    res.writeHead(400, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    res.end('Bad Request');
    return;
  }

  let url: URL;
  try {
    url = new URL(rawUrl, `http://${req.headers.host || config.host}`);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    res.end('Bad Request');
    return;
  }
  if (url.pathname === '/healthz') {
    const body = JSON.stringify({
      ok: staticOnly || pool.ready(),
      uptimeMs: Date.now() - started,
      network: config.network,
      staticOnly,
      counters,
      pool: pool.stats(),
      averageRenderMs: counters.rendered > 0 ? Math.round(counters.renderMsTotal / counters.rendered) : 0,
      htmlCache: htmlCache.stats()
    });
    res.writeHead(200, { 'Content-Type': contentTypes['.json'], 'Cache-Control': 'no-store' });
    res.end(body);
    return;
  }

  if (url.pathname === '/legal') {
    res.writeHead(301, {
      'Location': url.searchParams.get('view') == 'privacy' ? '/privacy-policy' : '/terms-of-use',
      'Cache-Control': 'public, max-age=86400'
    });
    res.end();
    return;
  }

  if (url.pathname === '/sitemap.xml') {
    if (staticOnly || !pool.ready()) {
      res.writeHead(503, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end('Sitemap unavailable');
      return;
    }

    await serveSitemap(res, method);
    return;
  }

  if (url.pathname === '/docs' || url.pathname.startsWith('/docs/')) {
    await serveStatic(req, res, url.pathname);
    return;
  }

  if (url.pathname === '/og.png' || url.pathname.endsWith('/og.png')) {
    if (staticOnly || !pool.ready()) {
      res.writeHead(503, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end('Image unavailable');
      return;
    }

    try {
      await serveOgImage(req, res, url, method);
    } catch (error: unknown) {
      console.error('[ssr] image failed for %s: %s', url.pathname, String((error as Error | null)?.stack || error));
      if (!res.headersSent)
        res.writeHead(500, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end('Image failed');
    }

    return;
  }

  const markdownExtension = url.pathname.toLowerCase().endsWith('.md');
  const markdown = markdownExtension || wantsMarkdown(req);
  if (markdownExtension)
    url.pathname = url.pathname.slice(0, -3) || '/';

  if (!isDocumentRequest(url.pathname)) {
    await serveStatic(req, res, url.pathname);
    return;
  }

  const account = readCookie(req.headers.cookie, COOKIE_ACCOUNT);
  const quote = readCookie(req.headers.cookie, COOKIE_QUOTE);
  const bot = isbot(req.headers['user-agent'] || '');
  const anonymous = account.length == 0 && quote.length == 0;
  const legalPage = url.pathname == '/terms-of-use' || url.pathname == '/privacy-policy';
  const documentHeaders = (ssr: string, status: number, extra?: Record<string, string>): Record<string, string> => ({
    'Content-Type': markdown ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8',
    'Cache-Control': status == 200 && anonymous && !bot ? (legalPage ? 'public, max-age=3600, stale-while-revalidate=86400' : 'public, max-age=60, stale-while-revalidate=600') : 'no-cache',
    'Vary': markdown ? 'Accept' : 'Cookie, Accept',
    'X-SSR': ssr,
    ...extra
  });
  if (staticOnly) {
    await serveSpaShell(res, 'static-only', method);
    return;
  }

  if (addressNetwork(account) !== config.network) {
    await serveSpaShell(res, 'network-mismatch', method);
    return;
  }

  const cacheKey = [config.network, markdown ? 'md' : bot ? 'bot' : 'usr', account.length > 0 ? account : '-', quote.length > 0 ? quote : '-', url.pathname + url.search].join('|');
  const cached = htmlCache.get(cacheKey);
  if (cached !== undefined) {
    const age = Date.now() - cached.at;
    if (age < HTML_TTL_MS || age < HTML_STALE_MS) {
      if (age >= HTML_TTL_MS && !revalidating.has(cacheKey)) {
        revalidating.add(cacheKey);
        const revalidateUrl = url;
        const revalidateCookie = req.headers.cookie;
        renderDocument(revalidateUrl, revalidateCookie, bot, markdown)
          .then((result) => {
            htmlCache.set(cacheKey, result.html, result.status);
          })
          .catch(() => { })
          .finally(() => revalidating.delete(cacheKey));
      }

      if (age < HTML_TTL_MS)
        counters.hits++;
      else
        counters.stale++;

      res.writeHead(cached.status, documentHeaders(age < HTML_TTL_MS ? 'cache' : 'stale', cached.status, { 'X-SSR-Age': String(age) }));
      res.end(method === 'HEAD' ? undefined : cached.html);
      return;
    }
  }

  counters.documents++;
  counters.inFlight++;
  try {
    const result = await renderDocument(url, req.headers.cookie, bot, markdown);
    counters.rendered++;
    htmlCache.set(cacheKey, result.html, result.status);
    counters.renderMsTotal += result.ms;
    res.writeHead(result.status, documentHeaders('rendered', result.status, { 'X-SSR-Time': String(result.ms) }));
    res.end(method === 'HEAD' ? undefined : result.html);
    if (config.verbose || result.ms > 1000)
      console.log('[ssr] rendered %s %sms', url.pathname, result.ms);
  } catch (error) {
    console.error('[ssr] render failed for %s: %s', url.pathname, String((error as Error | null)?.stack || error));
    await serveSpaShell(res, String((error as Error | null)?.message || error), method);
  } finally {
    counters.inFlight--;
  }
});
server.on('error', (error: Error) => {
  console.error('[ssr] server error: %s', String(error?.message || error));
  process.exit(1);
});
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (error: Error) => {
  console.error('[ssr] uncaught (survived):', String(error?.stack || error).split('\n').slice(0, 6).join('\n'));
});
process.on('unhandledRejection', (error: unknown) => {
  const err = error as Error | null;
  console.error('[ssr] unhandled rejection (survived):', String(err?.stack || err).split('\n').slice(0, 6).join('\n'));
});
main();