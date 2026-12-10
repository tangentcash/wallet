import { pathToFileURL } from 'node:url';

type RtsEntry = {
  Renderer: {
    renderRoute: (path: string, quote: string) => Promise<{ html: string; head: { title: string, tags: string }; status: number; route: string | null; ms: number }>;
    renderMarkdown: (path: string, quote: string) => Promise<{ text: string; status: number; route: string | null; ms: number }>;
    renderImage: (path: string, quote: string) => Promise<{ buffer: Uint8Array; status: number; route: string | null; ms: number }>;
    sitemap: () => Promise<string>;
    setScope: (account: string | null, appearance: 'dark' | 'light') => void;
    init: (keepAliveMs: number, verbose: boolean) => void;
  };
};

class MemoryStorage {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    const value = this.map.get(key);
    return value !== undefined ? value : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  key(index: number): string | null {
    let i = 0;
    for (const entry of this.map) {
      if (i++ === index)
        return entry[0];
    }
    return null;
  }
  clear(): void {
    this.map.clear();
  }
  get length(): number {
    return this.map.size;
  }
}

const storage = new MemoryStorage();
let entry: RtsEntry | null = null;
let tail: Promise<unknown> = Promise.resolve();

export function rtsReady(): boolean {
  return entry !== null;
}
export async function initRts(entryFile: string, network: string, keepAliveMs?: number, validator?: string | null, exchange?: string | null, verbose?: boolean): Promise<void> {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  Object.defineProperty(globalThis, '__SSR__', { value: true, configurable: true, writable: true });
  storage.setItem('__application__', JSON.stringify({ validator: validator ?? null, exchange: exchange ?? null, account: null, appearance: 'dark' }));
  if (network.length > 0 && network !== 'mainnet')
    storage.setItem('__network__', JSON.stringify(network));

  const prepareStackTrace = Error.prepareStackTrace;
  const stackTraceLimit = Error.stackTraceLimit;
  try {
    entry = await import(pathToFileURL(entryFile).href) as RtsEntry;
    entry.Renderer.init(keepAliveMs != null && keepAliveMs > 0 ? keepAliveMs : 15 * 60 * 1000, verbose === true);
  } finally {
    Error.prepareStackTrace = prepareStackTrace;
    Error.stackTraceLimit = stackTraceLimit;
  }
}
export async function renderRts(pathWithSearch: string, account: string, appearance: 'dark' | 'light', quote: string = ''): Promise<{ html: string; head: { title: string, tags: string }; status: number; route: string | null; ms: number }> {
  const current = entry;
  if (current === null)
    throw new Error('rts not initialized');
  
  const task = async (): Promise<{ html: string; head: { title: string, tags: string }; status: number; route: string | null; ms: number }> => {
    if (account.length > 0)
      storage.setItem('__passphrase__', JSON.stringify('pre-render'));
    else
      storage.removeItem('__passphrase__');
    
    current.Renderer.setScope(account.length > 0 ? account : null, appearance);
    return current.Renderer.renderRoute(pathWithSearch, quote);
  };
  const result = tail.then(task, task);
  tail = result.catch(() => undefined);
  return result;
}
export async function renderMarkdownRts(pathWithSearch: string, appearance: 'dark' | 'light', quote: string = ''): Promise<{ text: string; status: number; route: string | null; ms: number }> {
  const current = entry;
  if (current === null)
    throw new Error('rts not initialized');

  const task = async (): Promise<{ text: string; status: number; route: string | null; ms: number }> => {
    storage.removeItem('__passphrase__');
    current.Renderer.setScope(null, appearance);
    return current.Renderer.renderMarkdown(pathWithSearch, quote);
  };
  const result = tail.then(task, task);
  tail = result.catch(() => undefined);
  return result;
}
export async function renderImageRts(pathWithSearch: string, appearance: 'dark' | 'light', quote: string = ''): Promise<{ buffer: Uint8Array; status: number; route: string | null; ms: number }> {
  const current = entry;
  if (current === null)
    throw new Error('rts not initialized');

  const task = async (): Promise<{ buffer: Uint8Array; status: number; route: string | null; ms: number }> => {
    storage.removeItem('__passphrase__');
    current.Renderer.setScope(null, appearance);
    return current.Renderer.renderImage(pathWithSearch, quote);
  };

  const result = tail.then(task, task);
  tail = result.catch(() => undefined);
  return result;
}
export async function renderSitemap(): Promise<{ xml: string; ms: number }> {
  const current = entry;
  if (current === null)
    throw new Error('rts not initialized');

  const task = async (): Promise<{ xml: string; ms: number }> => {
    const start = Date.now();
    const xml = await current.Renderer.sitemap();
    return { xml, ms: Date.now() - start };
  };
  const result = tail.then(task, task);
  tail = result.catch(() => undefined);
  return result;
}
