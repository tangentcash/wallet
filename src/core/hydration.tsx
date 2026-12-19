import { renderToString } from 'react-dom/server';
import { matchRoutes } from 'react-router';
import { NodeHtmlMarkdown } from 'node-html-markdown';
import { parse, TextNode, type Node, HTMLElement as HtmlElement } from 'node-html-parser';
import { RPC } from 'tangentsdk/rpc';
import { AssetId } from 'tangentsdk/algorithm';
import { UiUtil } from 'tangentsdk/ui';
import { Exchange, AggregatedPair } from './exchange';
import { assetHandleToString } from './utils';
import { renderOgImage } from './og';
import { App, AppData, BRAND, brandTitle, ROUTE_DEFS, useSsrPageMeta, useSsrPage, useSsrPages, SsrMarker, type SsrPageMeta } from './app';

export type { MarkerData } from './app';
export { SsrMarker };

export class Connections {
  static readonly defaultKeepAliveMs = 15 * 60 * 1000;
  private static lastActivity = Date.now();
  private static keepAliveMs = Connections.defaultKeepAliveMs;
  private static sweeper: ReturnType<typeof setInterval> | null = null;

  static init(keepAliveMs: number): void {
    Connections.keepAliveMs = keepAliveMs > 0 ? keepAliveMs : Connections.defaultKeepAliveMs;
    Connections.touch();
    if (Connections.sweeper != null)
      return;
    Connections.sweeper = setInterval(() => {
      if (RPC.socket == null && Exchange.socket == null) {
        Connections.lastActivity = Date.now();
        return;
      }
      if (Date.now() - Connections.lastActivity < Connections.keepAliveMs)
        return;
      Connections.close('idle');
    }, Math.max(5000, Math.min(60000, Math.floor(Connections.keepAliveMs / 4))));
    Connections.sweeper.unref?.();
  }
  static touch(): void {
    Connections.lastActivity = Date.now();
  }
  private static close(reason: string): void {
    try {
      void RPC.disconnectSocket();
    } catch { }
    try {
      Exchange.closeSocket();
    } catch { }
    console.log('[connections] closed (%s)', reason);
  }
}


const ORIGIN = 'https://tangent.cash';
const DEFAULT_DESCRIPTION = 'A cross-chain DeFi app built on its own public blockchain: swap, trade and earn yield across Bitcoin, Ethereum and more — self-custodial, no accounts, no tracking.';

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function escapeXml(value: string): string {
  return escapeAttribute(value).replace(/'/g, '&apos;');
}
function siteJsonLd(): unknown[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      'name': BRAND,
      'url': ORIGIN + '/',
      'description': DEFAULT_DESCRIPTION,
      'inLanguage': 'en',
      'publisher': { '@id': ORIGIN + '/#organization' }
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': ORIGIN + '/#organization',
      'name': BRAND,
      'url': ORIGIN + '/',
      'logo': ORIGIN + '/web-app-manifest-512x512.png',
      'sameAs': [
        'https://x.com/tangentcash',
        'https://discord.gg/TyubmucCTB'
      ]
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      'name': BRAND + ' sections',
      'itemListElement': [
        { '@type': 'ListItem', 'position': 1, 'name': 'Swap coins', 'item': ORIGIN + '/markets?view=router' },
        { '@type': 'ListItem', 'position': 2, 'name': 'Markets', 'item': ORIGIN + '/markets' },
        { '@type': 'ListItem', 'position': 3, 'name': 'Liquidity pools', 'item': ORIGIN + '/markets?view=delegated-pools' },
        { '@type': 'ListItem', 'position': 4, 'name': 'Explorer', 'item': ORIGIN + '/explorer' }
      ]
    }
  ];
}
function renderHead(meta: SsrPageMeta): { title: string, tags: string } {
  const title = brandTitle(meta.title);
  const url = meta.canonical != null ? ORIGIN + meta.canonical : null;
  const tags: string[] = [];
  if (meta.canonical != null)
    tags.push(`<link rel="canonical" href="${escapeAttribute(url!)}" />`);
  tags.push(`<meta name="description" content="${escapeAttribute(meta.description)}" />`);
  if (meta.robots != null)
    tags.push(`<meta name="robots" content="${escapeAttribute(meta.robots)}" />`);
  tags.push(`<meta property="og:title" content="${escapeAttribute(title)}" />`);
  tags.push(`<meta property="og:description" content="${escapeAttribute(meta.description)}" />`);
  if (url != null) {
    tags.push(`<meta property="og:url" content="${escapeAttribute(url)}" />`);
    tags.push(`<meta name="twitter:url" content="${escapeAttribute(url)}" />`);
    const image = ORIGIN + (meta.canonical == '/' ? '' : meta.canonical) + '/og.png';
    tags.push(`<meta property="og:image" content="${escapeAttribute(image)}" />`);
    tags.push(`<meta property="og:image:width" content="1200" />`);
    tags.push(`<meta property="og:image:height" content="630" />`);
    tags.push(`<meta property="og:image:alt" content="${escapeAttribute(title)}" />`);
    tags.push(`<meta name="twitter:image" content="${escapeAttribute(image)}" />`);
  }
  tags.push(`<meta name="twitter:title" content="${escapeAttribute(title)}" />`);
  tags.push(`<meta name="twitter:description" content="${escapeAttribute(meta.description)}" />`);
  if (meta.jsonLd != null && meta.jsonLd.length > 0)
    tags.push('<script type="application/ld+json">' + JSON.stringify(meta.jsonLd.length == 1 ? meta.jsonLd[0] : meta.jsonLd).replace(/</g, '\\u003c') + '</script>');
  return { title: escapeAttribute(title), tags: tags.join('') };
}
function homeMeta(data: Record<string, unknown> | null): SsrPageMeta {
  const stats: { label: string, value: string, delta?: string, labelAccent?: boolean }[] = [];
  const rawPairs = data?.pairs;
  if (Array.isArray(rawPairs)) {
    const top = (rawPairs as AggregatedPair[])
      .filter((pair) => pair?.primaryAsset != null && pair.secondaryAsset != null && pair.price?.close != null)
      .sort((a, b) => (b.price.totalLiquidity?.toNumber() ?? 0) - (a.price.totalLiquidity?.toNumber() ?? 0))
      .slice(0, 3);
    for (const pair of top) {
      const symbol = UiUtil.toAssetSymbol(pair.primaryAsset) + '/' + UiUtil.toAssetSymbol(pair.secondaryAsset);
      stats.push({ label: symbol, value: UiUtil.toMoney(null, pair.price.close), labelAccent: true });
    }
  }

  return useSsrPageMeta({
    title: BRAND + ': The Home of Cross-Chain DeFi',
    description: DEFAULT_DESCRIPTION,
    jsonLd: siteJsonLd(),
    image: stats.length > 0 ? stats : null
  });
}
function notFoundMeta(): SsrPageMeta {
  return useSsrPageMeta({ title: 'Page Not Found', description: 'The requested page does not exist on tangent.cash.', robots: 'noindex,nofollow', notFound: true, canonical: null });
}

const markdownConverter = new NodeHtmlMarkdown({
  bulletMarker: '-',
  codeBlockStyle: 'fenced',
  maxConsecutiveNewlines: 2,
  ignore: ['script', 'style', 'noscript', 'svg', 'iframe', 'canvas', 'template']
});
const gluedBefore = /[.,;:!?%)\]}”’'"]/, gluedAfter = /[(\[{“‘'"]/;
const firstText = (node: Node): string => {
  if (node.nodeType === 3) {
    const data = (node as TextNode).text;
    return data.length > 0 ? data.charAt(0) : '';
  }

  for (const child of node.childNodes) {
    const character = firstText(child);
    if (character.length > 0)
      return character;
  }

  return '';
};
const lastText = (node: Node): string => {
  if (node.nodeType === 3) {
    const data = (node as TextNode).text;
    return data.length > 0 ? data.charAt(data.length - 1) : '';
  }

  for (let index = node.childNodes.length - 1; index >= 0; index--) {
    const character = lastText(node.childNodes[index]);
    if (character.length > 0)
      return character;
  }

  return '';
};
const spaceBoundary = (node: Node): boolean => node.nodeType === 1 || node.nodeType === 3;
function spaceInlineSiblings(parent: Node): void {
  const children = parent.childNodes;
  for (let index = children.length - 1; index >= 0; index--) {
    const child = children[index];
    if (child.nodeType == 1 && (child as HtmlElement).getAttribute('aria-hidden') == 'true')
      children.splice(index, 1);
  }

  for (let index = children.length - 1; index > 0; index--) {
    const previous = children[index - 1], next = children[index];
    if (!spaceBoundary(previous) || !spaceBoundary(next))
      continue;

    const before = lastText(previous), after = firstText(next);
    if (before.length == 0 || after.length == 0 || /\s/.test(before) || /\s/.test(after) || gluedAfter.test(before) || gluedBefore.test(after))
      continue;

    children.splice(index, 0, new TextNode(' '));
  }

  for (const child of parent.childNodes)
    if (child.nodeType === 1)
      spaceInlineSiblings(child);
}
function toMarkdown(html: string): string {
  const root = parse(html);
  spaceInlineSiblings(root);
  return markdownConverter.translate(root.toString())
    .replace(/\]\(\//g, `](${ORIGIN}/`)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export class Renderer {
  private static registered = false;
  private static booted = false;
  private static account: string | null = null;
  private static appearance: 'dark' | 'light' = 'dark';
  private static verbose = false;
  private static quietRpc = false;
  private static readonly sitemapPairs = 128;

  static init(keepAliveMs: number, verbose?: boolean): void {
    Renderer.verbose = verbose === true;
    Connections.init(keepAliveMs);
  }
  private static applyRpcLogging(): void {
    if (Renderer.verbose || Renderer.quietRpc)
      return;
    RPC.onNodeMessage = (method: string, data: { args: any, result: any } | { args: any, error: unknown }, size: number): void => {
      const bytes = 100 + size;
      const error = (data as { error?: unknown }).error;
      if (error != null)
        console.error('[rpc] %s error "%s" %dB', method, String((error as Error | null)?.message ?? error).split('\n')[0].slice(0, 160), bytes);
      else
        console.log('[rpc] %s ok %dB', method, bytes);
    };
    Renderer.quietRpc = true;
  }
  static setScope(account: string | null, appearance: 'dark' | 'light'): void {
    Renderer.account = account;
    Renderer.appearance = appearance;
    AppData.props.account = account;
    AppData.props.appearance = appearance;
  }
  static async renderRoute(path: string, quote?: string): Promise<{ html: string; head: { title: string, tags: string }; status: number; route: string | null; ms: number }> {
    const start = Date.now();
    const page = await Renderer.renderPage(path, quote);
    return { html: page.html, head: renderHead(page.meta), status: page.meta.notFound ? 404 : 200, route: page.route, ms: Date.now() - start };
  }
  static async renderMarkdown(path: string, quote?: string): Promise<{ text: string; status: number; route: string | null; ms: number }> {
    const start = Date.now();
    const page = await Renderer.renderPage(path, quote);
    const url = page.meta.canonical != null ? ORIGIN + page.meta.canonical : ORIGIN + path;
    const text = [
      `# ${page.meta.title}`,
      '',
      `> ${page.meta.description}`,
      '',
      `URL: ${url}`,
      '',
      '---',
      '',
      toMarkdown(page.html),
      '',
      '---',
      `Source: ${BRAND} (${ORIGIN}) — cross-chain DeFi app, non-custodial exchange and block explorer.`
    ].join('\n');
    return { text, status: page.meta.notFound ? 404 : 200, route: page.route, ms: Date.now() - start };
  }
  static async renderImage(path: string, quote?: string): Promise<{ buffer: Uint8Array; status: number; route: string | null; ms: number }> {
    const start = Date.now();
    const page = await Renderer.renderPage(path, quote);
    const buffer = await renderOgImage({ title: page.meta.title, description: page.meta.description, path: page.meta.canonical ?? path.split('?')[0], titleAccent: page.meta.titleAccent ?? undefined, stats: page.meta.image ?? undefined });
    return { buffer, status: page.meta.notFound ? 404 : 200, route: page.route, ms: Date.now() - start };
  }
  private static async renderPage(path: string, quote?: string): Promise<{ html: string; meta: SsrPageMeta; route: string | null }> {
    Connections.touch();
    await Renderer.ensureBooted();
    Renderer.applyRpcLogging();
    Exchange.setEquityAsset(AssetId.fromHandle(quote != null && quote.length > 0 ? quote : 'USD'));
    await Exchange.connectSocket(false);
    const matches = matchRoutes(ROUTE_DEFS, path);
    const last = matches != null && matches.length > 0 ? matches[matches.length - 1] : null;
    const routeId = last != null ? last.route.id : null;
    const params = (last != null ? last.params : {}) as Record<string, string>;
    const query = new URL(path, 'http://ssr.local').searchParams;
    const handler = routeId != null && routeId != 'home' ? useSsrPage(routeId) : undefined;
    const data = routeId == 'home' ? await Renderer.loadHome(query) : handler?.load != null ? await handler.load(params, query) : null;
    const meta = routeId == null
      ? notFoundMeta()
      : routeId == 'home'
        ? homeMeta(data)
        : handler?.meta != null
          ? handler.meta(params, data, query)
          : useSsrPageMeta({ title: BRAND, description: DEFAULT_DESCRIPTION });
    AppData.preload(data, path);
    let html = renderToString(<App location={path} />);
    AppData.preload(null);
    if (data != null)
      html += '<script id="__ssr_data__" type="application/json">' + SsrMarker.serialize({ path, at: Date.now(), data }) + '</script>';
    Connections.touch();
    return { html, meta, route: routeId };
  }
  private static async ensureBooted(): Promise<void> {
    await Renderer.prepare();
    if (Renderer.booted)
      return;

    await AppData.main(true);
    Renderer.booted = true;
    AppData.props.account = Renderer.account;
    AppData.props.appearance = Renderer.appearance;
  }
  static async sitemap(): Promise<string> {
    Connections.touch();
    await Renderer.ensureBooted();
    const urls: string[] = [];
    const add = (loc: string, changefreq: string | null, priority: string | null, lastmod: string | null) => {
      urls.push('<url><loc>' + escapeXml(ORIGIN + loc) + '</loc>'
        + (lastmod != null ? '<lastmod>' + lastmod + '</lastmod>' : '')
        + (changefreq != null ? '<changefreq>' + changefreq + '</changefreq>' : '')
        + (priority != null ? '<priority>' + priority + '</priority>' : '')
        + '</url>');
    };

    add('/', 'daily', '1.0', null);
    add('/explorer', 'hourly', '0.9', null);
    add('/explorer?view=transactions', 'hourly', '0.8', null);
    add('/explorer?view=vaults', 'daily', '0.7', null);
    add('/markets', 'daily', '0.9', null);
    add('/markets?view=router', 'daily', '0.8', null);
    add('/markets?view=atomic-router', 'daily', '0.8', null);
    add('/markets?view=pairs', 'daily', '0.7', null);
    add('/markets?view=pools', 'daily', '0.7', null);
    add('/markets?view=delegated-pools', 'daily', '0.6', null);
    add('/terms-of-use', 'yearly', '0.3', null);
    add('/privacy-policy', 'yearly', '0.3', null);

    Exchange.quiet = true;
    const [pairs, chains] = await Promise.all([
      Exchange.marketPairs().catch(() => null),
      RPC.getBlockchains().catch(() => null)
    ]);
    Exchange.quiet = false;

    const native = new AssetId();
    const listedAssets = new Set<string>([native.handle]);
    add('/token/' + native.handle, 'weekly', '0.8', null);
    if (Array.isArray(chains)) {
      for (const chain of chains) {
        const name = chain != null && typeof chain == 'object' && 'chain' in chain && typeof chain.chain == 'string' ? chain.chain : null;
        if (name != null && name.length > 0 && name != native.handle && !listedAssets.has(name)) {
          listedAssets.add(name);
          add('/token/' + encodeURIComponent(name), 'weekly', '0.6', null);
        }
      }
    }

    if (Array.isArray(pairs)) {
      for (const pair of pairs.slice(0, Renderer.sitemapPairs)) {
        if (pair.primaryAsset != null && pair.secondaryAsset != null) {
          const primary = assetHandleToString(pair.primaryAsset);
          const secondary = assetHandleToString(pair.secondaryAsset);
          add('/market/' + primary + '/' + secondary, 'hourly', '0.7', null);
          for (const handle of [primary, secondary]) {
            if (handle != null && handle.length > 0 && !listedAssets.has(handle)) {
              listedAssets.add(handle);
              add('/token/' + handle, 'weekly', '0.5', null);
            }
          }
        }
      }
    }

    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.join('') + '</urlset>';
  }
  private static async loadHome(query: URLSearchParams): Promise<Record<string, unknown> | null> {
    return await useSsrPage('markets')?.load?.({}, query) ?? null;
  }
  private static async prepare(): Promise<void> {
    if (Renderer.registered)
      return;

    await useSsrPages();
    Renderer.registered = true;
  }
}
