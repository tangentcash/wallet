import { Worker } from 'node:worker_threads';
import path from 'node:path';
import os from 'node:os';

type PoolOptions = {
  workerEntry: string;
  rtsEntry: string;
  network: string;
  validator: string | null;
  exchange: string | null;
  appearance: 'dark' | 'light';
  keepAliveMs: number;
  timeoutMs: number;
  queueMax: number;
  size: number;
  verbose: boolean;
};

export type RenderResult = {
  html?: string;
  head?: { title: string, tags: string } | null;
  text?: string;
  buffer?: Uint8Array;
  status?: number;
  route: string | null;
  ms: number;
  xml?: string;
};

type RenderJob = {
  id: number;
  kind: 'render' | 'markdown' | 'image' | 'sitemap';
  path: string;
  account: string;
  quote: string;
  resolve: (result: RenderResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
  worker: PoolWorker | null;
  settled: boolean;
};

type PoolWorker = {
  id: number;
  worker: Worker;
  ready: boolean;
  job: RenderJob | null;
  dead: boolean;
};

export type PoolStats = {
  size: number;
  ready: number;
  busy: number;
  queued: number;
  restarts: number;
  timeouts: number;
  failures: number;
};

export class RenderPool {
  private readonly options: PoolOptions;
  private readonly workers: PoolWorker[] = [];
  private readonly queue: RenderJob[] = [];
  private nextId = 1;
  private nextWorkerId = 1;
  private closing = false;
  private restarts = 0;
  private timeouts = 0;
  private failures = 0;

  constructor(options: PoolOptions) {
    this.options = options;
  }
  start(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let remaining = this.options.size;
      if (remaining <= 0) {
        reject(new Error('pool size must be positive'));
        return;
      }

      for (let index = 0; index < this.options.size; index++) {
        const worker = this.spawn();
        const wait = () => {
          if (settled)
            return;

          remaining--;
          if (worker.ready) {
            settled = true;
            resolve();
          } else if (remaining <= 0)
            reject(new Error('no render worker became ready'));
        };
        worker.worker.once('message', (message) => {
          if (message?.ready === true && this.options.verbose)
            console.log('[ssr] worker %d ready', worker.id);
          wait();
        });
        worker.worker.once('error', (error: unknown) => {
          console.error('[ssr] worker %d error during init: %s', worker.id, String(error instanceof Error ? error.message : error));
          wait();
        });
      }
      setTimeout(() => {
        if (!settled) {
          settled = true;
          if (this.workers.some((w) => w.ready))
            resolve();
          else
            reject(new Error('render workers did not become ready in time'));
        }
      }, 120000).unref?.();
    });
  }
  render(p: { path: string, account: string, quote: string }): Promise<RenderResult> {
    return this.enqueue('render', p);
  }
  markdown(p: { path: string, quote: string }): Promise<RenderResult> {
    return this.enqueue('markdown', { path: p.path, account: '', quote: p.quote });
  }
  image(p: { path: string, quote: string }): Promise<RenderResult> {
    return this.enqueue('image', { path: p.path, account: '', quote: p.quote });
  }
  async sitemap(): Promise<string> {
    const result = await this.enqueue('sitemap', { path: '/sitemap.xml', account: '', quote: '' });
    if (typeof result.xml != 'string')
      throw new Error('sitemap produced no result');
    return result.xml;
  }
  private enqueue(kind: 'render' | 'markdown' | 'image' | 'sitemap', p: { path: string, account: string, quote: string }): Promise<RenderResult> {
    return new Promise<RenderResult>((resolve, reject) => {
      if (this.closing) {
        reject(new Error('pool is closing'));
        return;
      }

      if (this.workers.length == 0 || !this.workers.some((w) => !w.dead)) {
        reject(new Error('no render workers available'));
        return;
      }

      const job: RenderJob = {
        id: this.nextId++,
        kind,
        path: p.path,
        account: p.account,
        quote: p.quote,
        resolve,
        reject,
        timer: null,
        worker: null,
        settled: false
      };
      if (this.queue.length >= this.options.queueMax) {
        reject(new Error('render queue full'));
        return;
      }

      this.queue.push(job);
      job.timer = setTimeout(() => {
        if (job.settled)
          return;
        this.timeouts++;
        this.settle(job, new Error('render timeout'), null);
        const worker = job.worker;
        if (worker != null && !worker.dead) {
          console.error('[ssr] render timeout for %s, recycling worker %d', job.kind == 'sitemap' ? '/sitemap.xml' : job.kind != 'render' ? job.kind + ' ' + job.path : job.path, worker.id);
          this.kill(worker);
        } else
          this.drain();
      }, this.options.timeoutMs);
      job.timer.unref?.();
      this.drain();
    });
  }
  ready(): boolean {
    return this.workers.some((w) => !w.dead && w.ready);
  }
  stats(): PoolStats {
    return {
      size: this.workers.filter((w) => !w.dead).length,
      ready: this.workers.filter((w) => !w.dead && w.ready).length,
      busy: this.workers.filter((w) => !w.dead && w.job != null).length,
      queued: this.queue.length,
      restarts: this.restarts,
      timeouts: this.timeouts,
      failures: this.failures
    };
  }
  close(): void {
    this.closing = true;
    for (const job of this.queue.splice(0))
      this.settle(job, new Error('pool closed'), null);

    for (const worker of this.workers.splice(0)) {
      worker.dead = true;
      void worker.worker.terminate().catch(() => { });
    }
  }
  private spawn(): PoolWorker {
    const options = this.options;
    const entry = path.resolve(options.workerEntry);
    const worker = new Worker(entry, {
      workerData: {
        rtsEntry: options.rtsEntry,
        network: options.network,
        validator: options.validator,
        exchange: options.exchange,
        keepAliveMs: options.keepAliveMs,
        verbose: options.verbose
      }
    });
    const handle: PoolWorker = { id: this.nextWorkerId++, worker, ready: false, job: null, dead: false };
    worker.on('message', (message: any) => {
      if (message?.ready === true) {
        handle.ready = true;
        this.drain();
        return;
      }

      if (message?.ready === false) {
        console.error('[ssr] worker %d reported init failure: %s', handle.id, String(message.error));
        this.kill(handle);
        return;
      } else if (typeof message?.id != 'number') {
        return;
      }

      const job = handle.job;
      if (job == null || job.id != message.id || job.settled)
        return;

      this.finish(handle, job, message.ok === true ? null : new Error(String(message.error || 'render failed')), message.ok === true ? message : null);
    });
    worker.on('error', (error: Error) => {
      console.error('[ssr] worker %d error: %s', handle.id, String(error?.stack || error).split('\n').slice(0, 4).join('\n'));
      this.fail(handle, new Error('worker error'));
    });
    worker.on('exit', (code) => {
      handle.dead = true;
      handle.ready = false;
      this.fail(handle, new Error('worker exited (' + code + ')'));
      const index = this.workers.indexOf(handle);
      if (index >= 0)
        this.workers.splice(index, 1);

      if (!this.closing) {
        this.restarts++;
        if (options.verbose)
          console.log('[ssr] respawning worker after exit', handle.id);

        setTimeout(() => {
          if (!this.closing) {
            this.spawn();
            this.drain();
          }
        }, 100).unref?.();
      }
    });
    this.workers.push(handle);
    return handle;
  }
  private fail(handle: PoolWorker, error: Error): void {
    const job = handle.job;
    if (job != null) {
      handle.job = null;
      this.settle(job, error, null);
    }
  }
  private finish(handle: PoolWorker, job: RenderJob, error: Error | null, result: any): void {
    handle.job = null;
    if (error != null)
      this.failures++;
    
    this.settle(job, error, result != null ? { html: result.html, head: result.head ?? null, text: result.text, buffer: result.buffer, status: result.status, route: result.route ?? null, ms: result.ms, xml: result.xml } : null);
    this.drain();
  }
  private settle(job: RenderJob, error: Error | null, result: RenderResult | null): void {
    if (job.settled)
      return;

    job.settled = true;
    if (job.timer != null) {
      clearTimeout(job.timer);
      job.timer = null;
    }

    if (error != null)
      job.reject(error);
    else if (result != null)
      job.resolve(result);
    else
      job.reject(new Error('render produced no result'));
  }
  private drain(): void {
    while (this.queue.length > 0) {
      const free = this.workers.find((w) => !w.dead && w.ready && w.job == null);
      if (free == null)
        return;

      const job = this.queue.shift() as RenderJob;
      if (job.settled)
        continue;
      
      free.job = job;
      job.worker = free;
      free.worker.postMessage({ id: job.id, kind: job.kind, path: job.path, account: job.account, appearance: this.options.appearance, quote: job.quote });
    }
  }
  private kill(handle: PoolWorker): void {
    handle.dead = true;
    handle.ready = false;
    this.fail(handle, new Error('worker recycled'));
    void handle.worker.terminate().catch(() => { });
  }
  static autoSize(): number {
    return Math.max(1, Math.min(8, os.cpus().length - 1));
  }
}
