import { renderToString } from 'react-dom/server';
import { matchRoutes } from 'react-router';
import { BigNumber } from 'bignumber.js';
import { EventResolver, RPC } from 'tangentsdk/rpc';
import { Whitelist } from 'tangentsdk/whitelist';
import { AssetId } from 'tangentsdk/algorithm';
import { Stream, Viewable } from 'tangentsdk/serialization';
import { Exchange } from './exchange';
import { App, AppData, useSsrPages, SsrMarker } from './app';

export type RouteDef = {
  id: string,
  path: string
};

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

export class RouteData {
  private static readonly blockCount = 64;
  private static readonly transactionCount = 16;
  static readonly defs: RouteDef[] = [
    { id: 'home', path: '/' },
    { id: 'explorer', path: '/explorer' },
    { id: 'block', path: '/block/:id' },
    { id: 'transaction', path: '/transaction/:id' },
    { id: 'account', path: '/account/:id' },
    { id: 'program', path: '/program/:id' },
    { id: 'markets', path: '/markets/:account?' },
    { id: 'orderbook', path: '/market/:orderbook' },
    { id: 'swaps', path: '/swaps/:booking?' },
    { id: 'app', path: '/app' },
    { id: 'legal', path: '/legal' },
  ];

  static async load(id: string, params: Record<string, string | undefined>, query: URLSearchParams): Promise<Record<string, unknown> | null> {
    switch (id) {
      case 'explorer': {
        const view = query.get('view') || 'blocks';
        const wantTransactions = view == 'transactions';
        const wantBlocks = view == 'blocks';
        const [tip, transactions] = await Promise.all([
          RouteData.tipNumber().catch(() => 0),
          wantTransactions ? RPC.getFinalizedTransactions(0, RouteData.transactionCount, 2).catch(() => null) : Promise.resolve(null)
        ]);
        const hashes = wantBlocks && tip > 0 ? await RPC.getBlocks(Math.max(1, tip - RouteData.blockCount + 1), RouteData.blockCount).catch(() => null) : null;
        const blocks = Array.isArray(hashes)
          ? hashes.map((hash: string, index: number) => ({ blockNumber: Math.max(1, tip - (RouteData.blockCount - 1 - index)), blockHash: hash }))
          : null;
        return {
          tip: tip > 0 ? tip : null,
          blocks,
          transactions: wantTransactions && Array.isArray(transactions)
            ? transactions.map((value: any) => ({ ...value, state: EventResolver.calculateSummaryState(value?.receipt?.events) }))
            : null
        };
      }
      case 'block': {
        const target = params.id || '';
        const number = Number(target);
        const [block, tip] = await Promise.all([
          (!isNaN(number) && number > 0 ? RPC.getBlockByNumber(number, 1) : RPC.getBlockByHash(target, 1)).catch(() => null),
          RouteData.tipNumber().catch(() => 0)
        ]);
        if (block == null)
          return null;
        const child = await RPC.getBlockByNumber(block.number.toNumber() + 1).catch(() => null);
        return { block, hasChildBlock: child != null, tip: tip > 0 ? tip : null };
      }
      case 'transaction': {
        const [targets, tip] = await Promise.all([
          RPC.getTransactionsByHash(params.id || '', 2).catch(() => null),
          RouteData.tipNumber().catch(() => 0)
        ]);
        if (!Array.isArray(targets) || targets.length == 0)
          return null;
        return {
          tip: tip > 0 ? tip : null,
          targets: targets.map((target: any) => target?.transaction != null
            ? { ...target, state: EventResolver.calculateSummaryState(target.receipt?.events) }
            : target)
        };
      }
      case 'account': {
        const owner = params.id || '';
        if (owner.length == 0)
          return null;
        return RouteData.loadAccountData(owner);
      }
      case 'home': {
        const owner = AppData.props.account;
        if (owner == null || owner.length == 0)
          return await RouteData.loadHype();
        return RouteData.loadAccountData(owner);
      }
      case 'program': {
        const program = await RPC.getWitnessProgram(params.id || '').catch(() => null);
        if (program == null)
          return null;
        return { program };
      }
      case 'orderbook': {
        const orderbook = Exchange.fromOrderbookQuery(params.orderbook || '');
        if (orderbook?.primaryAsset == null || orderbook.secondaryAsset == null)
          return null;
        Exchange.quiet = true;
        let pair = await Exchange.marketPair(orderbook.primaryAsset, orderbook.secondaryAsset, false).catch(() => null);
        let inverted = false;
        if (pair == null) {
          pair = await Exchange.marketPair(orderbook.secondaryAsset, orderbook.primaryAsset, false).catch(() => null);
          inverted = pair != null;
        }
        Exchange.quiet = false;
        if (pair == null)
          return null;
        const [levels, logs] = await Promise.all([
          Exchange.marketPairPriceLevels(pair.id, 128).catch(() => null),
          Exchange.marketPairLogs({ pairId: pair.id, page: 0 }).catch(() => null)
        ]);
        return {
          pair,
          inverted,
          levels: levels != null ? { ask: levels.ask ?? [], bid: levels.bid ?? [] } : null,
          logs: Array.isArray(logs) ? logs : null,
          exchange: RouteData.exchangeSnapshot()
        };
      }
      case 'swaps': {
        Exchange.quiet = true;
        let target: { asset: string, amount: string } | null = null;
        const bookingParam = params.booking;
        if (bookingParam != null && bookingParam.length > 0) {
          try {
            const query = Stream.decode(bookingParam);
            const asset = query.readInteger(query.readType() || Viewable.Invalid);
            const amount = query.readDecimal(query.readType() || Viewable.Invalid);
            if (asset != null && amount != null)
              target = { asset: new AssetId(asset.toHex()).id, amount: amount.toString() };
          } catch { }
        }
        if (target != null) {
          const booking = await Exchange.swapsBooking(target.asset, target.amount).catch(() => null);
          Exchange.quiet = false;
          return { booking: booking ?? null, exchange: RouteData.exchangeSnapshot() };
        }
        const history = await Exchange.swapsHistory(0, undefined, ['finalized']).catch(() => null);
        Exchange.quiet = false;
        if (!Array.isArray(history) || history.length == 0)
          return null;
        return { history, exchange: RouteData.exchangeSnapshot() };
      }
      case 'markets': {
        const view = query.get('view') || '';
        const wantPairs = !view.startsWith('wallet');
        const wantPools = view == 'market-pools';
        const wantDelegatedPools = view == 'market-delegated-pools';
        const account = params.account ?? AppData.props.account ?? '';
        const wantWalletLists = view == 'wallet' && account.length > 0;
        const loadAll = async <T,>(fn: (page: number) => Promise<T[] | null | undefined>): Promise<T[] | null> => {
          const all: T[] = [];
          for (let page = 0; page < 8; page++) {
            const data = await fn(page);
            if (!Array.isArray(data))
              return null;
            for (const item of data) all.push(item);
            if (data.length < 32)
              return all;
          }
          return null;
        };
        const [pairs, balances, pools, delegatedPools, accountOrders, accountPools, accountDelegatedPools] = await Promise.all([
          wantPairs ? Exchange.marketPairs().catch(() => null) : Promise.resolve(null),
          account.length > 0
            ? Promise.race([
              Exchange.accountBalances({ address: account }).catch(() => null),
              new Promise<null>((resolve) => { const t = setTimeout(() => resolve(null), 2500); t.unref?.(); })
            ])
            : Promise.resolve(null),
          wantPools ? Exchange.marketPools({ page: 0 }).catch(() => null) : Promise.resolve(null),
          wantDelegatedPools ? Exchange.marketDelegatedPools().catch(() => null) : Promise.resolve(null),
          wantWalletLists ? loadAll((page) => Exchange.accountOrders({ address: account, page, active: true })).catch(() => null) : Promise.resolve(null),
          wantWalletLists ? loadAll((page) => Exchange.accountPools({ address: account, page, active: true })).catch(() => null) : Promise.resolve(null),
          wantWalletLists ? loadAll((page) => Exchange.accountDelegatedPools({ address: account, page, active: true })).catch(() => null) : Promise.resolve(null)
        ]);
        if (wantPairs && !Array.isArray(pairs))
          return null;
        if (pairs == null && balances == null && pools == null && delegatedPools == null && accountOrders == null)
          return null;
        return {
          pairs: Array.isArray(pairs) ? pairs : null,
          balances: Array.isArray(balances) ? balances : null,
          pools: Array.isArray(pools) ? pools : null,
          delegatedPools: Array.isArray(delegatedPools) ? delegatedPools : null,
          accountOrders: Array.isArray(accountOrders) ? accountOrders : null,
          accountPools: Array.isArray(accountPools) ? accountPools : null,
          accountDelegatedPools: Array.isArray(accountDelegatedPools) ? accountDelegatedPools : null,
          exchange: RouteData.exchangeSnapshot()
        };
      }
      case 'app':
        return await RouteData.loadHype();
      default:
        return null;
    }
  }
  private static async loadHype(): Promise<Record<string, unknown>> {
    const [metrics, prices, pairs] = await Promise.all([
      Exchange.marketMetrics().catch(() => null),
      Exchange.assetPrices().catch(() => null),
      Exchange.marketPairs().catch(() => null)
    ]);
    return {
      metrics: metrics ?? null,
      prices: prices ?? null,
      pairs: Array.isArray(pairs) ? [...pairs].sort((a, b) => (b.price?.totalLiquidity?.toNumber() ?? 0) - (a.price?.totalLiquidity?.toNumber() ?? 0)).slice(0, 10) : null,
      swaps: Exchange.amsContract() != null
    };
  }
  private static tipNumber(): Promise<number> {
    return (async () => {
      const value = await RPC.getBlockTipNumber();
      if (typeof value == 'string')
        return new BigNumber(value, 16).toNumber();
      if (BigNumber.isBigNumber(value))
        return (value as BigNumber).toNumber();
      return Number(value) || 0;
    })();
  }
  private static exchangeSnapshot(): Record<string, unknown> {
    return {
      equity: Exchange.equityAsset.chain ?? null,
      prices: Exchange.prices,
      contracts: Exchange.contracts,
      descriptors: Exchange.descriptors,
      tip: Exchange.tip,
      rate: Exchange.equityRate
    };
  }
  private static async loadAccountData(owner: string): Promise<Record<string, unknown> | null> {
    const [assetData, transactions, witnessAccounts, tip] = await Promise.all([
      RPC.fetchAll((offset: number, count: number) => RPC.getAccountBalances(owner, offset, count)).catch(() => null),
      RPC.getTransactionsByOwner(owner, 0, RouteData.transactionCount, 0, 2).catch(() => null),
      RPC.fetchAll((offset: number, count: number) => RPC.getWitnessAccounts(owner, offset, count)).catch(() => null),
      RouteData.tipNumber().catch(() => 0)
    ]);
    const scopedAddresses: string[] = Array.isArray(witnessAccounts)
      ? [...new Set(witnessAccounts.flatMap((item: any) => Array.isArray(item?.addresses) ? item.addresses : []))]
        .filter((address: any) => typeof address == 'string' && address.length > 0)
      : [];
    const [mempoolTransactions, preattestations] = await Promise.all([
      RPC.getMempoolTransactionsByOwner(owner, 0, RouteData.transactionCount, 0, 1).catch(() => null),
      RPC.getMempoolPreattestations(0, RouteData.transactionCount, { addresses: scopedAddresses, memoAccount: owner }).catch(() => null)
    ]);
    let balances: any[] = [];
    if (Array.isArray(assetData)) {
      balances = assetData
        .sort((a: any, b: any) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle))
        .filter((item: any) => item.balance?.gt(0) || item.reserve?.gt(0) || item.supply?.gt(0))
        .map((x: any) => ({ ...x, contractAddress: Whitelist.contractAddressOf(x.asset) }));
    }
    return {
      balances,
      transactions: Array.isArray(transactions)
        ? transactions.map((value: any) => ({ ...value, state: EventResolver.calculateSummaryState(value?.receipt?.events) }))
        : [],
      mempoolTransactions: Array.isArray(mempoolTransactions) ? mempoolTransactions : [],
      preattestations: Array.isArray(preattestations) ? [...preattestations].reverse() : [],
      witnessAccounts: Array.isArray(witnessAccounts) ? witnessAccounts : null,
      tip: tip > 0 ? tip : null
    };
  }
}

export class Renderer {
  private static registered = false;
  private static booted = false;
  private static account: string | null = null;
  private static appearance: 'dark' | 'light' = 'dark';
  private static verbose = false;
  private static quietRpc = false;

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
  static async renderRoute(path: string, quote?: string): Promise<{ html: string; route: string | null; ms: number }> {
    const start = Date.now();
    Connections.touch();
    await Renderer.prepare();
    if (!Renderer.booted) {
      await AppData.main(true);
      Renderer.booted = true;
      AppData.props.account = Renderer.account;
      AppData.props.appearance = Renderer.appearance;
    }
    Renderer.applyRpcLogging();
    Exchange.setEquityAsset(AssetId.fromHandle(quote != null && quote.length > 0 ? quote : 'USD'));
    await Exchange.connectSocket(false);
    const matches = matchRoutes(RouteData.defs, path);
    const last = matches != null && matches.length > 0 ? matches[matches.length - 1] : null;
    const routeId = last != null ? last.route.id : null;
    const data = routeId != null ? await RouteData.load(routeId, (last != null ? last.params : {}) as Record<string, string>, new URL(path, 'http://ssr.local').searchParams) : null;
    AppData.preload(data);
    let html = renderToString(<App location={path} />);
    AppData.preload(null);
    if (data != null)
      html += '<script id="__ssr_data__" type="application/json">' + SsrMarker.serialize({ path, at: Date.now(), data }) + '</script>';
    Connections.touch();
    return { html, route: routeId, ms: Date.now() - start };
  }
  private static async prepare(): Promise<void> {
    if (Renderer.registered)
      return;

    await useSsrPages();
    Renderer.registered = true;
  }
}
