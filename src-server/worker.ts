import { parentPort, workerData } from 'node:worker_threads';
import { initRts, renderImageRts, renderMarkdownRts, renderRts, renderSitemap } from './rts.js';

type WorkerData = {
  rtsEntry: string;
  network: string;
  validator: string | null;
  exchange: string | null;
  keepAliveMs: number;
  verbose: boolean;
};

type RenderRequest = {
  id: number;
  kind: 'render' | 'markdown' | 'image' | 'sitemap';
  path: string;
  account: string;
  appearance: 'dark' | 'light';
  quote: string;
};

const data = workerData as WorkerData;
const port = parentPort;
if (port == null)
  throw new Error('ssr worker must run inside a worker thread');

let ready = false;
let stopping = false;
port.on('message', (message: RenderRequest) => {
  if (stopping || message == null || typeof message.id != 'number')
    return;

  if (!ready) {
    port.postMessage({ id: message.id, ok: false, error: 'worker not ready' });
    return;
  }

  if (message.kind === 'sitemap') {
    renderSitemap()
      .then((result) => port.postMessage({ id: message.id, ok: true, xml: result.xml, ms: result.ms }))
      .catch((error: unknown) => port.postMessage({ id: message.id, ok: false, error: String((error as Error | null)?.message || error) }));
    return;
  }

  if (message.kind === 'markdown') {
    renderMarkdownRts(message.path, message.appearance, message.quote)
      .then((result) => port.postMessage({ id: message.id, ok: true, text: result.text, status: result.status, route: result.route, ms: result.ms }))
      .catch((error: unknown) => port.postMessage({ id: message.id, ok: false, error: String((error as Error | null)?.message || error) }));
    return;
  }

  if (message.kind === 'image') {
    renderImageRts(message.path, message.appearance, message.quote)
      .then((result) => port.postMessage({ id: message.id, ok: true, buffer: result.buffer, status: result.status, route: result.route, ms: result.ms }))
      .catch((error: unknown) => port.postMessage({ id: message.id, ok: false, error: String((error as Error | null)?.message || error) }));
    return;
  }

  renderRts(message.path, message.account, message.appearance, message.quote)
    .then((result) => port.postMessage({ id: message.id, ok: true, html: result.html, head: result.head, status: result.status, route: result.route, ms: result.ms }))
    .catch((error: unknown) => port.postMessage({ id: message.id, ok: false, error: String((error as Error | null)?.message || error) }));
});
process.on('uncaughtException', (error: Error) => {
  console.error('[ssr-worker] uncaught (survived):', String(error?.stack || error).split('\n').slice(0, 6).join('\n'));
});
process.on('unhandledRejection', (error: unknown) => {
  const err = error as Error | null;
  console.error('[ssr-worker] unhandled rejection (survived):', String(err?.stack || err).split('\n').slice(0, 6).join('\n'));
});
process.on('SIGTERM', () => {
  stopping = true;
});
initRts(data.rtsEntry, data.network, data.keepAliveMs, data.validator, data.exchange, data.verbose)
  .then(() => {
    ready = true;
    port.postMessage({ ready: true });
  })
  .catch((error: unknown) => {
    console.error('[ssr-worker] init failed: %s', String((error as Error | null)?.stack || error));
    port.postMessage({ ready: false, error: String((error as Error | null)?.message || error) });
  });
