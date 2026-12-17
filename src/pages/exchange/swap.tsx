import { lazy, Suspense, useCallback, type ComponentProps, type ComponentType, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { AssetId, ByteUtil, Chain, Hashing, Seckey, Signing, Uint256 } from 'tangentsdk/algorithm';
import { Stream, Viewable } from 'tangentsdk/serialization';
import { UiUtil } from 'tangentsdk/ui';
import { Assetlist } from 'tangentsdk/assetlist';
import { toAddressVariant } from '../../components/address';
import WalletHead from '../../components/wallet-head';
import { mdiAlertCircleOutline, mdiArrowRight, mdiCheck, mdiCheckDecagram, mdiClockOutline, mdiCloudUpload, mdiCog, mdiContentCopy, mdiContactlessPayment, mdiHistory, mdiLockOutline, mdiOpenInNew, mdiProgressDownload, mdiSwapVertical } from '@mdi/js';
import { Button, Dialog, Select, TextField } from '@radix-ui/themes';
import { AlertBox, AlertType } from '../../components/alert';
import { Booking, BridgeQuote, SwapPreview, SwapLeg, SendQuota, Exchange } from '../../core/exchange';
import { AppStorage, BigStorage } from '../../core/storage';
import { useEffectAsync } from '../../core/react';
import { AppData, usePageTitle, useSsrPageMeta, type SsrPage } from "../../core/app";
import { toFancyMoney, toChainAssetSymbol, assetHandleParam, parseAssetRef } from '../../core/utils';
import { addressToMemo, type WcAsset, type WcContext } from '../../components/wc/types';
import type WcAdapterComponent from '../../components/wc/adapter';
import { AssetImage } from '../../components/asset-image';
import { Whitelist } from 'tangentsdk/whitelist';
import BigNumber from 'bignumber.js';
import QRCode from 'react-qr-code';
import AssetSelector from '../../components/exchange/selector';
import Icon from '../../components/icon';
import InfiniteScroll from 'react-infinite-scroll-component';

const WcAdapter: ComponentType<ComponentProps<typeof WcAdapterComponent>> = (import.meta as any).env.SSR ? () => null : lazy(() => import('../../components/wc/adapter'));
const STEPPER_NODES = ['Booked', 'Paid', 'Executed'];
const HISTORY_PAGE_SIZE = 32;
const HISTORY_PULSE = ['awaiting_deposit', 'finalizing_deposit', 'awaiting_execution', 'awaiting_withdrawal', 'finalizing_withdrawal', 'failing_withdrawal'];
const AUTO_CONFIRM_SECONDS = 15;
const AUTO_CONFIRM_SHOWN = 10;
const STATUS_STEPS: Record<string, { step: number, tone: 'progress' | 'success' | 'danger' | 'muted', label: string }> = {
  awaiting_deposit: { step: 1, tone: 'progress', label: 'Booked' },
  finalizing_deposit: { step: 1, tone: 'progress', label: 'Payment seen' },
  awaiting_execution: { step: 2, tone: 'progress', label: 'Paid' },
  awaiting_withdrawal: { step: 3, tone: 'progress', label: 'Sending' },
  finalizing_withdrawal: { step: 3, tone: 'progress', label: 'Sent' },
  failing_withdrawal: { step: 3, tone: 'danger', label: 'Transaction failed' },
  finalized: { step: 3, tone: 'success', label: 'Done' },
  expired: { step: -1, tone: 'muted', label: 'Expired' },
  lost: { step: -1, tone: 'danger', label: 'Lost on-chain' }
};

type SigningContext = {
  contract: string;
  asset: string;
  amount: string;
  seckey: string;
  bridgeHash: string;
  routingAddress: string;
  tokenPath: SwapLeg[];
  feePath: SwapLeg[];
};

type Bridge = {
  hash: string,
  name: string,
  chain: string,
  feeRate: BigNumber,
  simulated: boolean
};

function netAfterFee(gross: string | null, feeLegs: SwapLeg[], feeRate: BigNumber | string | null | undefined, worst: boolean = false): BigNumber | null {
  if (gross == null)
    return null;
  const first = feeLegs[0];
  const feeCost = first != null ? (first.buying ? new BigNumber(first.amount).times(first.price).times(worst ? new BigNumber(first.slippage || '0').plus(1) : 1) : new BigNumber(first.amount).div(new BigNumber(first.price).times(worst ? new BigNumber(1).minus(first.slippage || '0') : 1))) : new BigNumber(feeRate ?? 0);
  const net = new BigNumber(gross).minus(feeCost);
  return net.gt(0) ? net : new BigNumber(0);
}
function preferredFee(quoted: { feeRate: string, sendFee?: string | null } | null): BigNumber {
  const rate = new BigNumber(quoted?.feeRate ?? 0);
  const send = quoted?.sendFee != null ? new BigNumber(quoted.sendFee) : null;
  return send != null && !send.isNaN() && send.gt(0) ? send : rate;
}
function bridgeFrom(quoted: BridgeQuote | null, target: AssetId): Bridge {
  if (quoted != null && quoted.hash.length > 0)
    return { hash: quoted.hash, name: quoted.name, chain: quoted.chain.length > 0 ? quoted.chain : (target.chain ?? ''), feeRate: preferredFee(quoted), simulated: quoted.simulated };

  return { hash: '', name: `${target.token ?? target.chain ?? ''} bridge`, chain: target.chain ?? '', feeRate: new BigNumber(0), simulated: true };
}
function quotaFrom(raw: SendQuota | null | undefined): SendQuota | null {
  return raw != null && typeof raw.signature == 'string' && raw.signature.length > 0 ? { signature: raw.signature, blockNumber: String(raw.blockNumber), feeRate: String(raw.feeRate) } : null;
}

type DepositDestination =
  | { mode: 'address', to: string, chain: string | null, all?: string[] }
  | { mode: 'wc', network: WcAsset, to: string, memo: string, chain: string }
  | { mode: 'manual', to: string, memo: string, chain: string }
  | { mode: 'notice', text: string };


class AmsKeyring {
  private static readonly storageKey = 'ams.keys';

  private static async load(): Promise<Record<string, SigningContext>> {
    const stored = await BigStorage.get(AmsKeyring.storageKey);
    return stored != null && typeof stored == 'object' && !Array.isArray(stored) ? stored : {};
  }
  static async get(handle: string): Promise<SigningContext | null> {
    return (await AmsKeyring.load())[handle] ?? null;
  }
  static async save(context: SigningContext): Promise<void> {
    const stored = await AmsKeyring.load();
    stored[bookingHandle(context.asset, context.amount)] = context;
    await BigStorage.set(AmsKeyring.storageKey, stored);
  }
  static async publicKeys(): Promise<string[]> {
    const keys: string[] = [];
    for (const context of Object.values(await AmsKeyring.load())) {
      try {
        keys.push(ByteUtil.uint8ArrayToHexString(Signing.derivePublicKey(new Seckey(context.seckey)).data).toLowerCase());
      } catch { }
    }

    return keys;
  }
}

function bookingHandle(asset: string, amount: string): string {
  try {
    return `${asset.toLowerCase()}|${new BigNumber(amount).toString()}`;
  } catch {
    return `${asset}|${amount}`;
  }
}
function contextMatches(context: SigningContext, publicKey: string | null | undefined): boolean {
  try {
    return publicKey != null && ByteUtil.uint8ArrayToHexString(Signing.derivePublicKey(new Seckey(context.seckey)).data).toLowerCase() == publicKey.toLowerCase();
  } catch {
    return false;
  }
}
function bookingQuery(asset: string, amount: string, id?: string | null): string {
  const query = new Stream();
  query.writeInteger(new AssetId(asset).toUint256());
  query.writeDecimal(new BigNumber(amount));
  if (id != null && id.length > 0)
    query.writeString(id);
  return query.encode();
}
function hashRef(hash: string | null): any {
  if (hash == null)
    return <span className="dim mono">—</span>;

  return <>
    <span className="copyable" title={hash} onClick={() => { navigator.clipboard.writeText(hash); AlertBox.open(AlertType.Info, 'Transaction hash copied!') }}>{UiUtil.toAddress(hash)}</span>
    <a className="dl-open" href={'/transaction/' + hash} target="_blank" rel="noreferrer"><Icon path={mdiOpenInNew} size={0.6}></Icon></a>
  </>;
}
function writeAddress(message: Stream, address: string): void {
  const decoded = Signing.decodeAddress(address);
  if (!decoded)
    throw new Error('invalid address: ' + address);

  message.writeBinaryStringOptimized(decoded.data);
}
function signMessage(message: Uint8Array, seckeyHex: string): string {
  const signature = Signing.sign(new Uint256(Hashing.hash256(message)), new Seckey(seckeyHex));
  if (!signature)
    throw new Error('Failed to sign the message');

  return ByteUtil.uint8ArrayToHexString(signature.data).toLowerCase();
}
function assetIdOf(value: any): string {
  return typeof value == 'object' && value != null ? String(value.id) : String(value);
}
function symbolOf(assetId: string | null | undefined): string {
  if (assetId == null || assetId.length < 1)
    return '?';

  try {
    const asset = new AssetId(assetId);
    return asset.token || asset.chain || asset.id;
  } catch {
    return assetId.substring(0, 6);
  }
}
function useEquity(): string {
  const [equity, setEquity] = useState(Exchange.equityAsset.chain || 'USD');
  useEffect(() => {
    const update = () => setEquity(Exchange.equityAsset.chain || 'USD');

    window.addEventListener('ams:display-asset', update);
    return () => window.removeEventListener('ams:display-asset', update);
  }, []);

  return equity;
}
function fiatValue(equity: string, assetId: string | null | undefined, amount: string | BigNumber | null | undefined): string | null {
  if (assetId == null || amount == null)
    return null;

  try {
    const price = Exchange.priceOf(new AssetId(assetId)).close;
    const value = price?.gt(0) ? new BigNumber(amount).times(price) : null;
    return toFancyMoney(AssetId.fromHandle(equity), value?.precision(4) || null);
  } catch {
    return null;
  }
}
function baseOfAsset(assetId: string): string | null {
  try {
    const asset = new AssetId(assetId);
    return AssetId.fromHandle(asset.chain != null && asset.chain.length > 0 ? asset.chain : Chain.policy.TOKEN_NAME).id;
  } catch {
    return null;
  }
}
function routingError(chain: string | null | undefined, value: string): string | null {
  const address = value.trim();
  if (address.length < 1)
    return null;

  switch ((chain ?? '').toUpperCase()) {
    case 'BTC':
      if (/^(bcrt1|tb1|bc1)[a-z0-9]{14,90}$/.test(address) || /^[13mn][a-km-zA-HJ-NP-Z1-9]{25,41}$/.test(address))
        return null;

      return 'not a valid BTC address (bech32 bc1…/tb1…/bcrt1… or legacy)';
    case 'ETH':
      if (/^0x[0-9a-fA-F]{40}$/.test(address))
        return null;

      return 'not a valid ETH address (0x followed by 40 hex characters)';
    case 'TRON': case 'TRX':
      if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address))
        return null;

      return 'not a valid TRON address (T followed by 33 base58 characters)';
    default:
      return null;
  }
}
function receiverPlaceholder(chain: string | null | undefined): string {
  return chain != null && chain.length > 0 ? `${chain} address` : 'Address';
}
function stepDot(reached: boolean, current: boolean, failed: boolean): string {
  if (reached && !(current && failed))
    return '✓';
  if (current && failed)
    return '!';
  return '';
}
async function unifiedSymbolOf(assetId: string): Promise<string> {
  try {
    const polys = await Exchange.marketAssets(new AssetId(assetId));
    const match = polys.find((poly) => poly.id.toLowerCase() == assetId.toLowerCase());
    return match?.token ?? '';
  } catch {
    return '';
  }
}
async function quoteSwapRoute(assetInId: string, outAsset: AssetId, amountIn: string, slippage: string): Promise<{ legs: SwapLeg[], received: string | null, capped: boolean, bridge: Bridge, quota: SendQuota | null }> {
  const fraction = new BigNumber(slippage || '0').div(100).toFixed();
  const quoted = await Exchange.swapsQuote({ assetOut: outAsset.id, amount: amountIn, assetIn: assetInId, slippage: fraction });
  const bridge = bridgeFrom(quoted, outAsset);
  const quota = quotaFrom(quoted?.sendQuota);

  const best = quoted?.path != null && quoted.path.length > 0 ? quoted.path[0] : null;
  if (best == null)
    return { legs: [], received: null, capped: false, bridge, quota };

  const legs: SwapLeg[] = best.map((leg) => {
    const buying = Number(leg.side) == 0;
    const received = leg.pair?.[buying ? 'primaryAsset' : 'secondaryAsset']?.hash?.id ?? '';
    const paid = new BigNumber(leg.input?.max ?? 0);
    const expected = new BigNumber(leg.output?.max ?? leg.output?.min ?? 0);
    const floor = new BigNumber(leg.output?.min ?? leg.output?.max ?? 0);
    let price: string;
    if (buying)
      price = expected.gt(0) ? paid.div(expected).toFixed(18) : '0';
    else
      price = paid.gt(0) ? expected.div(paid).toFixed(18) : '0';
    return {
      symbol: '',
      asset: received,
      price,
      amount: floor.toFixed(),
      expected: expected.toFixed(),
      slippage: fraction,
      buying
    };
  });
  if (legs.length > 0 && legs[legs.length - 1].asset != outAsset.id) {
    legs[legs.length - 1].symbol = await unifiedSymbolOf(outAsset.id);
    legs[legs.length - 1].asset = outAsset.id;
  }

  const last = best[best.length - 1];
  const lastGot = new BigNumber(last.output?.max ?? last.output?.min ?? 0);
  return { legs, received: lastGot.toFixed(), capped: best.some((leg) => leg.capped === true), bridge, quota };
}
async function fetchSendQuota(assetId: string, amount: string | null): Promise<{ quota: SendQuota | null, error: string | null }> {
  try {
    const quota = quotaFrom((await Exchange.swapsQuote({ assetOut: assetId, amount: amount ?? undefined }))?.sendQuota);
    return { quota: quota != null && new BigNumber(quota.feeRate).gt(0) ? quota : null, error: null };
  } catch (exception: unknown) {
    return { quota: null, error: exception instanceof Error ? exception.message : 'failed to fetch the send fee quote' };
  }
}
async function quoteFeeLeg(outAssetId: string, bridge: Bridge | null, received: string | null, slippage: string, feeOverride?: BigNumber | null): Promise<SwapLeg[] | null> {
  const base = baseOfAsset(outAssetId);
  if (base == null)
    return null;

  if (base == outAssetId)
    return [];

  const fee = feeOverride != null && feeOverride.gt(0) ? feeOverride : bridge?.feeRate ?? null;
  if (fee == null || !fee.gt(0) || received == null || !new BigNumber(received).gt(0) || !/^\d*\.?\d+$/.test(slippage))
    return null;

  const fraction = new BigNumber(slippage).div(100).toFixed();
  const legOf = (leg: any): { price: BigNumber, buying: boolean, asset: string } | null => {
    const buying = Number(leg.side) == 0;
    const paid = new BigNumber(leg.input?.max ?? 0);
    const got = new BigNumber(leg.output?.max ?? leg.output?.min ?? 0);
    const asset = leg.pair?.[buying ? 'primaryAsset' : 'secondaryAsset']?.hash?.id ?? '';
    let price: BigNumber;
    if (buying)
      price = got.gt(0) ? paid.div(got) : new BigNumber(0);
    else
      price = paid.gt(0) ? got.div(paid) : new BigNumber(0);
    return asset.length > 0 && price.gt(0) ? { price, buying, asset } : null;
  };

  try {
    const first = await Exchange.marketPathsDirect(outAssetId, base, received, fraction);
    const firstPath = Array.isArray(first) && first.length > 0 ? first[0] as any[] : null;
    if (firstPath == null || firstPath.length < 1 || (firstPath as any[]).some((leg: any) => leg.capped === true))
      return [];

    const firstIn = new BigNumber(firstPath[0]?.input?.max ?? 0);
    const firstOut = new BigNumber(firstPath[firstPath.length - 1]?.output?.max ?? firstPath[firstPath.length - 1]?.output?.min ?? 0);
    if (!firstIn.gt(0) || !firstOut.gt(0))
      return [];

    const second = await Exchange.marketPathsDirect(outAssetId, base, fee.times(firstIn).div(firstOut).toFixed(), fraction);
    const path = Array.isArray(second) && second.length > 0 ? second[0] as any[] : null;
    if (path == null || path.length < 1 || (path as any[]).some((leg: any) => leg.capped === true))
      return [];

    const legs: SwapLeg[] = (path as any[]).map((leg: any) => {
      const priced = legOf(leg);
      return {
        symbol: '',
        asset: priced?.asset ?? '',
        price: priced?.price.toFixed(18) ?? '0',
        amount: '0', slippage: fraction, buying: priced?.buying ?? true
      };
    });

    if (legs.some((leg) => leg.asset.length < 1 || !new BigNumber(leg.price).gt(0)))
      return [];

    let need = fee;
    for (let i = legs.length - 1; i >= 0; i--) {
      const price = new BigNumber(legs[i].price);
      legs[i].amount = (legs[i].buying ? need : need.div(price)).toFixed();
      need = legs[i].buying ? need.times(price) : need.div(price);
    }

    return legs;
  } catch {
    return [];
  }
}

function SlippageGear({ slippage, setSlippage, error, warn }: { slippage: string, setSlippage: (value: string) => void, error?: string | null, warn?: boolean }) {
  return <Dialog.Root>
    <Dialog.Trigger><button className="ams-gear" title="Slippage"><Icon path={mdiCog} size={1.1}></Icon></button></Dialog.Trigger>
    <Dialog.Content className="sheet-content" maxWidth="360px">
      <Dialog.Title style={{ fontWeight: 750, fontSize: 16, margin: '0 0 14px', color: 'var(--text)' }}>Max slippage</Dialog.Title>
      <div className="ams-new-slip">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <input className="ams-slip" value={slippage} placeholder="0.50" inputMode="decimal" onChange={(event) => setSlippage(event.target.value.replace(/[^0-9.]/g, ''))} />
          <span className="dim tiny">%</span>
        </span>
        <span style={{ display: 'inline-flex', gap: 8 }}>
          {['0.25', '0.50', '1.00'].map((preset) => <button key={preset} className={'pct' + (slippage == preset ? ' hot' : '')} onClick={() => setSlippage(preset)}>{preset}</button>)}
        </span>
      </div>
      {error != null ? <div className={'ams-error' + (warn != null && warn ? ' ams-error-warn' : '')}>{error}</div> : null}
      <Dialog.Close>
        <Button className="btn-brand btn-block" color="jade" style={{ marginTop: 16, height: 42, fontWeight: 700 }}>Done</Button>
      </Dialog.Close>
    </Dialog.Content>
  </Dialog.Root>;
}
function SwapHistorySkeleton() {
  return <div style={{ display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
    {
      [0, 1, 2].map((i) =>
        <div className="card ams-hist-row" key={i} style={{ pointerEvents: 'none' }}>
          <span className="skel" style={{ width: 40, height: 40, borderRadius: 12, flex: 'none', display: 'inline-block' }}></span>
          <div className="ams-hist-text">
            <span className="skel" style={{ display: 'block', width: '55%', height: 13, borderRadius: 6, marginBottom: 6 }}></span>
            <span className="skel" style={{ display: 'block', width: '35%', height: 9, borderRadius: 6 }}></span>
          </div>
          <span className="skel" style={{ width: 64, height: 20, borderRadius: 999, flex: 'none', display: 'inline-block' }}></span>
        </div>
      )
    }
  </div>;
}
function SwapHistory() {
  const equity = useEquity();
  const [mode, setMode] = useState<'all' | 'mine'>('all');
  const seededHistory = useRef<Booking[] | null>((AppData.ssr?.history as Booking[] | undefined) ?? null);
  const [rows, setRows] = useState<Booking[]>(seededHistory.current ?? []);
  const [more, setMore] = useState(seededHistory.current != null && seededHistory.current.length >= HISTORY_PAGE_SIZE);
  const [loaded, setLoaded] = useState(seededHistory.current != null);
  const page = useRef(seededHistory.current != null ? 1 : 0);
  const busy = useRef(false);
  const findRun = useRef(0);
  const myKeys = useRef<string[] | null>(null);
  const find = useCallback(async () => {
    if (busy.current)
      return;

    const run = ++findRun.current;
    busy.current = true;
    try {
      const keys = myKeys.current != null ? myKeys.current : (myKeys.current = await AmsKeyring.publicKeys());
      if (mode == 'mine' && keys.length < 1) {
        if (run != findRun.current)
          return;
        setMore(false);
        setLoaded(true);
        return;
      }

      const next = await Exchange.swapsHistory(page.current, mode == 'mine' ? keys : undefined, mode == 'all' ? ['finalized'] : undefined);
      if (run != findRun.current)
        return;
      setMore(next.length >= HISTORY_PAGE_SIZE);
      setLoaded(true);

      if (next.length > 0) {
        page.current += 1;
        setRows((list) => [...list, ...next]);
      }
    } finally {
      if (run == findRun.current)
        busy.current = false;
    }
  }, [mode]);
  useEffectAsync(async () => {
    const seeded = mode == 'all' ? seededHistory.current : null;
    if (seeded != null) {
      seededHistory.current = null;
      page.current = 1;
      setMore(seeded.length >= HISTORY_PAGE_SIZE);
      setRows(seeded);
      return;
    }
    findRun.current += 1;
    busy.current = false;
    page.current = 0;
    setMore(true);
    setLoaded(false);
    setRows([]);
    await find();
  }, [mode]);
  const wordsOf = (row: Booking): string => {
    const from = symbolOf(assetIdOf(row.asset));
    const to = row.outAsset != null ? symbolOf(assetIdOf(row.outAsset)) : null;
    if (row.status == 'expired')
      return `Swap of ${from} expired`;

    return to != null ? `Swap ${from} into ${to}` : `Swap ${from}`;
  };
  return <div className="ams-hist">
    <div className="ams-hist-head"><Icon path={mdiHistory} size={0.8}></Icon>{mode == 'mine' ? 'My swaps' : 'Recent swaps'}<span className="ams-hist-switch"><button className={'ams-hist-seg' + (mode == 'all' ? ' on' : '')} onClick={() => setMode('all')}>All</button><button className={'ams-hist-seg' + (mode == 'mine' ? ' on' : '')} onClick={() => setMode('mine')}>Mine</button></span></div>
    {
      !loaded && rows.length < 1 ?
      <SwapHistorySkeleton /> :
      <InfiniteScroll dataLength={rows.length} hasMore={more} next={find} loader={<div className="dim tiny" style={{ padding: '10px 14px' }}>Loading more…</div>}>
      {loaded && rows.length < 1 ? <div className="ams-hist-empty fx-in">{mode == 'mine' ? 'No swaps found for this wallet yet' : 'No completed swaps on this DEX yet'}</div> : null}
      <div style={{ display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
        {rows.map((row) => {
          const tone = STATUS_STEPS[row.status]?.tone ?? 'muted';
          const label = STATUS_STEPS[row.status]?.label ?? row.status;
          const pulse = HISTORY_PULSE.includes(row.status);
          const pay = assetIdOf(row.asset);
          const out = row.outAsset != null ? assetIdOf(row.outAsset) : null;
          const fiat = fiatValue(equity, pay, row.amount);
          return <Link className="card ams-hist-row fx-in" key={row.id} to={`/swap/${bookingQuery(pay, row.amount, row.id)}`}>
            <div className="ams-hist-icons">
              <AssetImage asset={new AssetId(pay)} size="2" style={{ width: 40, height: 40 }}></AssetImage>
              {out != null ? <span className="ams-hist-badge"><AssetImage asset={new AssetId(out)} size="1" style={{ width: 18, height: 18 }}></AssetImage></span> : null}
            </div>
            <div className="ams-hist-text">
              <div className="ams-hist-main">{toFancyMoney(null, row.amount)} {symbolOf(pay)}{out != null ? <><Icon path={mdiArrowRight} size={0.7}></Icon>{' '}{toFancyMoney(null, row.outAmount ?? '0')} {symbolOf(out)}</> : null}</div>
              <div style={{ marginTop: '1px', fontSize: '10.5px', color: 'var(--text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{wordsOf(row)}{fiat != null ? <span> · {fiat}</span> : null}</div>
            </div>
            <span className={'ams-chip ams-chip-' + tone}>{pulse ? <span className="ams-chip-dot pulse"></span> : null}{label}</span>
          </Link>;
        })}
      </div>
      </InfiniteScroll>
    }
  </div>;
}
const SWAP_SELECTION = '__swap_selection__';
export function BookingUI(props: { onRouter?: () => any }) {
  const navigate = useNavigate();
  const equity = useEquity();
  const [contract, setContract] = useState<{ account: string } | null>(Exchange.amsContract());
  const [search, setSearch] = useSearchParams();
  const referral = useMemo(() => {
    const ref = search.get('ref');
    return ref != null && ref.trim().length > 0 ? ref.trim().substring(0, 128) : null;
  }, []);
  const prefill = useMemo((): { pay: AssetId | null, recv: AssetId | null, amount: string, slippage: string, address: string } => {
    const amount = search.get('amount');
    const slippageFraction = search.get('slippage');
    const fraction = slippageFraction != null && /^\d*\.?\d+$/.test(slippageFraction) ? new BigNumber(slippageFraction) : null;
    const address = search.get('address');
    return {
      pay: parseAssetRef(search.get('in')),
      recv: parseAssetRef(search.get('out')),
      amount: amount != null && /^[0-9]*\.?[0-9]+$/.test(amount) ? amount : '',
      slippage: fraction != null && fraction.gte(0) && fraction.lte(1) ? fraction.multipliedBy(100).toFixed(2) : '0.50',
      address: address != null && address.trim().length > 0 ? address.trim().substring(0, 128) : ''
    };
  }, []);
  const [payAsset, setPayAsset] = useState<AssetId | null>(prefill.pay);
  const [receiveAsset, setReceiveAsset] = useState<AssetId | null>(prefill.recv);
  useEffect(() => {
    const saved = AppStorage.get(SWAP_SELECTION) as { pay?: string, recv?: string } | null;
    if (saved == null)
      return;

    const restore = (id?: string): AssetId | null => {
      try {
        return id != null && id.length > 0 ? new AssetId(id) : null;
      } catch {
        return null;
      }
    };

    if (payAsset == null) {
      const pay = restore(saved.pay);
      if (pay != null)
        setPayAsset(pay);
    }

    if (receiveAsset == null) {
      const recv = restore(saved.recv);
      if (recv != null)
        setReceiveAsset(recv);
    }
  }, []);
  useEffect(() => {
    if (payAsset != null && receiveAsset != null)
      AppStorage.set(SWAP_SELECTION, { pay: payAsset.id, recv: receiveAsset.id });
  }, [payAsset, receiveAsset]);
  const [amountIn, setAmountIn] = useState<string>(prefill.amount);
  const [slippage, setSlippage] = useState(prefill.slippage);
  const slippageOk = useMemo(() => /^\d*\.?\d+$/.test(slippage) && new BigNumber(slippage).gte(0) && new BigNumber(slippage).lte(50), [slippage]);
  const [routing, setRouting] = useState(prefill.address);
  useEffect(() => {
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      const put = (key: string, value: string | null) => {
        if (value == null || value.length == 0)
          next.delete(key);
        else
          next.set(key, value);
      };
      put('in', assetHandleParam(payAsset));
      put('out', assetHandleParam(receiveAsset));
      const amount = new BigNumber(amountIn || '0');
      put('amount', amount.isFinite() && amount.gt(0) ? amount.toFixed() : null);
      put('slippage', slippageOk && new BigNumber(slippage || '0').gt(0) ? new BigNumber(slippage).dividedBy(100).toFixed() : null);
      put('address', routing.trim().length > 0 ? routing.trim() : null);
      return next;
    }, { replace: true });
  }, [payAsset, receiveAsset, amountIn, slippage, slippageOk, routing, setSearch]);
  const [quote, setQuote] = useState<{ legs: SwapLeg[], feeLegs: SwapLeg[], received: string | null, capped: boolean, error: string | null } | null>(null);
  const [bridge, setBridge] = useState<Bridge | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setPriceTick] = useState(0);
  const quoteRun = useRef(0);
  const feeRun = useRef(0);
  const sameAsset = useMemo(() => payAsset != null && receiveAsset != null && payAsset.id == receiveAsset.id, [payAsset, receiveAsset]);
  const destinationChain = useMemo(() => bridge?.chain ?? receiveAsset?.chain ?? null, [bridge, receiveAsset]);
  const baseAsset = useMemo(() => receiveAsset != null ? baseOfAsset(receiveAsset.id) : null, [receiveAsset]);
  const baseSymbol = useMemo(() => symbolOf(baseAsset), [baseAsset]);
  const netReceived = useMemo(() => {
    const net = netAfterFee(quote?.received ?? null, quote?.feeLegs ?? [], bridge?.feeRate);
    return net != null ? net.decimalPlaces(18, BigNumber.ROUND_DOWN).toFixed() : null;
  }, [quote, bridge?.feeRate]);
  const addressError = useMemo(() => routingError(destinationChain, routing), [destinationChain, routing]);
  const feeError = useMemo((): string | null => {
    if (receiveAsset == null || quote == null || bridge == null || quote.capped || new BigNumber(amountIn || '0').lte(0))
      return null;

    if (quote.received == null)
      return quoting ? null : 'no route found for this pair right now';

    const base = baseOfAsset(receiveAsset.id);
    if (base == null || base == receiveAsset.id)
      return null;

    if (quote.feeLegs.length < 1)
      return 'no market route to pay the bridge fee for this output';

    if (new BigNumber(netReceived ?? '0').lte(0))
      return `too small to receive — the ${bridge.chain} network fee of ${toFancyMoney(null, bridge.feeRate)} ${baseSymbol} consumes the entire output`;

    return null;
  }, [receiveAsset, quote, bridge, netReceived, baseSymbol, amountIn, quoting]);
  const ready = useMemo(() => contract != null && payAsset != null && receiveAsset != null && !sameAsset && new BigNumber(amountIn || '0').gt(0) && quote != null && quote.received != null && !quote.capped && new BigNumber(netReceived ?? '0').gt(0) && routing.length > 0 && bridge != null && !quoting && feeError == null && addressError == null && !booking && slippageOk, [contract, payAsset, receiveAsset, sameAsset, amountIn, quote, netReceived, routing, bridge, quoting, feeError, addressError, booking, slippageOk]);
  const submit = useCallback(async () => {
    if (contract == null || payAsset == null || receiveAsset == null || quote == null || quote.received == null)
      return;

    setBooking(true);
    setError(null);
    try {
      const exact = new BigNumber(amountIn);
      const seckey = Signing.keygen();
      const booked = await Exchange.swapsBook(payAsset.id, exact.toFixed(), ByteUtil.uint8ArrayToHexString(Signing.derivePublicKey(seckey).data).toLowerCase(), referral);
      const amount = booked?.amount != null && booked.amount.length > 0 ? booked.amount : exact.toFixed();
      await AmsKeyring.save({
        contract: contract.account,
        asset: payAsset.id,
        amount,
        seckey: ByteUtil.uint8ArrayToHexString(seckey.data).toLowerCase(),
        bridgeHash: bridge?.hash ?? '',
        routingAddress: routing,
        tokenPath: quote.legs,
        feePath: quote.feeLegs
      });
      navigate(`/swap/${bookingQuery(payAsset.id, amount)}`, { replace: true });
    } catch (exception: any) {
      setError(exception?.message != null ? String(exception.message) : 'booking failed');
      setBooking(false);
    }
  }, [contract, payAsset, receiveAsset, quote, amountIn, bridge, routing, navigate, referral]);
  useEffectAsync(async () => {
    await Exchange.connectSocket(false);
    const info = Exchange.amsContract();
    setContract(info);
    if (info != null)
      Exchange.listenAccounts([info.account]);

    try {
      await Exchange.connectSocket(false);
      setPriceTick((value) => value + 1);
    } catch { }
  }, []);
  useEffectAsync(async () => {
    const run = ++quoteRun.current;
    if (payAsset == null || receiveAsset == null || sameAsset || !slippageOk || !new BigNumber(amountIn || '0').gt(0)) {
      setQuote(null);
      setQuoting(false);
      return;
    }

    setQuoting(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (run != quoteRun.current)
      return;

    try {
      const route = await quoteSwapRoute(payAsset.id, receiveAsset, amountIn, slippage);
      if (run == quoteRun.current) {
        setQuote({ legs: route.legs, feeLegs: [], received: route.received, capped: route.capped, error: route.legs.length > 0 ? null : 'no route between these assets' });
        setBridge(route.bridge);
      }
    } catch (exception) {
      if (run == quoteRun.current) {
        setQuote({ legs: [], feeLegs: [], received: null, capped: false, error: exception instanceof Error ? exception.message : 'quote failed' });
        setBridge(null);
      }
    }

    if (run == quoteRun.current)
      setQuoting(false);
  }, [payAsset, receiveAsset, amountIn, slippage, slippageOk, sameAsset]);
  useEffectAsync(async () => {
    const run = ++feeRun.current;
    if (receiveAsset == null || quote == null || bridge == null)
      return;

    const base = baseOfAsset(receiveAsset.id);
    if (base == null || base == receiveAsset.id) {
      if (quote.feeLegs.length > 0)
        setQuote({ ...quote, feeLegs: [] });
      return;
    }

    const feeLegs = await quoteFeeLeg(receiveAsset.id, bridge, quote.received, slippage);
    if (run != feeRun.current)
      return;

    const next = feeLegs ?? [];
    if (next.length != quote.feeLegs.length) {
      setQuote({ ...quote, feeLegs: next });
      return;
    }

    const changed = next.some((leg, i) => leg.amount != quote.feeLegs[i].amount || leg.price != quote.feeLegs[i].price);
    if (changed)
      setQuote({ ...quote, feeLegs: next });
  }, [receiveAsset, bridge?.hash, quote?.received, slippage]);
  const amountInNumeric = new BigNumber(amountIn || '0');
  const slipNumeric = new BigNumber(slippage || '0');
  return <>
    <div>
    <div className="card-head" style={{ margin: '4px 2px 10px' }}>
      <div className="card-title">Atomic swap</div>
      {
        props.onRouter != null ?
        <button className="settled-toggle" style={{ color: 'var(--info)', background: 'none' }} onClick={props.onRouter}>Simple swap<Icon path={mdiArrowRight} size={0.7}></Icon></button> :
        <Link to="/markets?view=router" className="settled-toggle" style={{ textDecoration: 'none', color: 'var(--info)' }}>Simple swap<Icon path={mdiArrowRight} size={0.7}></Icon></Link>
      }
    </div>
    <div className="swap-box">
      <div className="swap-lab"><span>Pay · any token</span><span>{ fiatValue(equity, payAsset?.id, amountIn.length > 0 ? amountIn : '0') }</span></div>
      <div className="swap-amt">
        <TextField.Root placeholder="0.0" type="text" inputMode="decimal" value={amountIn} onChange={(event) => setAmountIn(event.target.value.replace(/[^0-9.]/g, ''))} />
        <AssetSelector title="Pay asset" value={payAsset} onChange={(asset) => { setPayAsset(asset); setError(null); }} offchain>
          <button className={payAsset != null ? 'token-select' : 'token-select dot'}>
            { payAsset != null && <AssetImage asset={payAsset} size="2" iconSize="26px"></AssetImage> }
            { payAsset != null ? toChainAssetSymbol(payAsset) : 'Select' }
            <span>▾</span>
          </button>
        </AssetSelector>
      </div>
    </div>
    <div className="swap-arrow">
      <button onClick={() => { setPayAsset(receiveAsset); setReceiveAsset(payAsset); setAmountIn(''); }} aria-label="flip" title="Flip direction"><Icon path={mdiSwapVertical} size={0.9}></Icon></button>
    </div>
    <div className="swap-box">
      <div className="swap-lab"><span>Receive · any token</span><span>{ quoting ? <span className="dim tiny">quoting…</span> : fiatValue(equity, receiveAsset?.id, netReceived ?? '0') }</span></div>
      <div className="swap-amt">
        <TextField.Root placeholder="0.0" type="text" readOnly value={netReceived ?? ''} tabIndex={-1} />
        <AssetSelector title="Receive asset" value={receiveAsset} onChange={(asset) => { setReceiveAsset(asset); setError(null); }} offchain>
          <button className={receiveAsset != null ? 'token-select' : 'token-select dot'}>
            { receiveAsset != null && <AssetImage asset={receiveAsset} size="2" iconSize="26px"></AssetImage> }
            { receiveAsset != null ? toChainAssetSymbol(receiveAsset) : 'Select' }
            <span>▾</span>
          </button>
        </AssetSelector>
      </div>
    </div>
    <div className={ 'field-lite field-lite-card' + (addressError != null && routing.length > 0 ? ' err' : '') }>
      <div className="lab"><span>Max slippage</span><span style={{ color: 'var(--text-3)' }}>max value loss { slippage.length > 0 ? slippage + '%' : '0%' }</span></div>
      <div className="val" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
          <TextField.Root className="slip-field" placeholder="0.50" value={slippage} onChange={(event) => setSlippage(event.target.value.replace(/[^0-9.]/g, ''))} />
          <span className="dim" style={{ fontWeight: 700, fontSize: 15 }}>%</span>
        </span>
        <span style={{ display: 'inline-flex', gap: 6 }}>
          <button className={ 'pct' + (slipNumeric.eq(0.25) ? ' hot' : '') } onClick={() => setSlippage('0.25')}>0.25</button>
          <button className={ 'pct' + (slipNumeric.eq(0.5) ? ' hot' : '') } onClick={() => setSlippage('0.50')}>0.50</button>
          <button className={ 'pct' + (slipNumeric.eq(1) ? ' hot' : '') } onClick={() => setSlippage('1.00')}>1.00</button>
        </span>
      </div>
      <div className="lab" style={{ marginTop: 14 }}><span>Receiver address</span>{ destinationChain != null ? <span style={{ color: 'var(--text-3)' }}>on { destinationChain }</span> : null }</div>
      <div className="val">
        <TextField.Root className="mono" placeholder={receiverPlaceholder(destinationChain)} value={routing}
          onChange={(event) => setRouting(event.target.value.trim())} />
      </div>
    </div>
    { ready || quoting || booking ? <Button className="btn-brand btn-cta btn-block" color="jade" disabled={!ready} loading={quoting || booking} onClick={submit}>
      { booking ? 'Booking…' : payAsset != null && receiveAsset != null ? `Swap ${payAsset.token || payAsset.chain} to ${receiveAsset.token || receiveAsset.chain}` : 'Swap tokens' }
    </Button> : <button className="btn-block" disabled style={{ background: 'var(--elev)', color: 'var(--text-3)', border: 0, borderRadius: 'var(--r-md)', height: 48, fontWeight: 700, fontSize: 14, cursor: 'not-allowed', opacity: 0.6 }}>{ contract == null ? 'Atomic swaps not supported' : quote?.error != null ? 'No routes for the swap.' : 'Swap tokens' }</button> }
    {quote?.received != null && amountInNumeric.gt(0) && payAsset != null && receiveAsset != null ? <div className="ams-fee-line" style={{ marginTop: 12 }}>1 {payAsset.token || payAsset.chain} ≈ {toFancyMoney(null, new BigNumber(quote.received).div(amountIn))} {receiveAsset.token || receiveAsset.chain}{bridge != null ? <span className="dim tiny"> · {toFancyMoney(null, bridge.feeRate)} {baseSymbol} gas fee{fiatValue(equity, baseAsset, bridge.feeRate) != null ? ` (${fiatValue(equity, baseAsset, bridge.feeRate)})` : ''}</span> : null}</div> : null}
    {!slippageOk ? <BookingError>{/^\d*\.?\d+$/.test(slippage) ? 'max slippage is 50% - higher trades far below market' : 'set a slippage value, e.g. 0.50'}</BookingError> : null}
    {addressError != null ? <BookingError>{addressError}</BookingError> : null}
    {sameAsset ? <BookingError>choose two different assets</BookingError> : null}
    {quote?.error != null ? <BookingError>{quote.error}</BookingError> : null}
    {feeError != null ? <BookingError>{feeError}</BookingError> : null}
    {error != null ? <BookingError>{error}</BookingError> : null}
    {quote?.capped === true && new BigNumber(amountIn || '0').gt(0) ? <BookingError><b>Cannot route the full amount.</b> Only part of it is fillable within the slippage limit and available liquidity — atomic swaps are all-or-none and will not execute. Lower the amount or raise max slippage.</BookingError> : null}
  </div>
    <SwapHistory />
  </>;
}
function BookingError({ children }: { children: ReactNode }) {
  return <div className="callout warn fx-in" style={{ width: '100%', marginTop: 16 }}>
    <Icon path={mdiAlertCircleOutline} size={1}></Icon>
    <span>{children}</span>
  </div>;
}
function TechQr({ seed }: { seed: string }) {
  const grid = useMemo(() => {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); h >>>= 0; }
    const rnd = () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
    const n = 25, cells: number[] = [];
    for (let i = 0; i < n * n; i++)
      if (rnd() < 0.45)
        cells.push(i);
    return { n, cells };
  }, [seed]);
  const s = 100 / grid.n;
  const finder = (x: number, y: number) => <rect key={`f${x}-${y}`} x={x + s} y={y + s} width={s * 5} height={s * 5} fill="none" stroke="currentColor" strokeWidth={s} />;
  return <svg className="ams-techqr" viewBox="0 0 100 100" aria-hidden="true">
    {grid.cells.map((i) => {
      const x = (i % grid.n) * s, y = Math.floor(i / grid.n) * s;
      if ((x < 8 * s && y < 8 * s) || (x > (grid.n - 8) * s && y < 8 * s) || (x < 8 * s && y > (grid.n - 8) * s))
        return null;
      return <rect key={i} x={x} y={y} width={s} height={s} fill="currentColor" />;
    })}
    {finder(0, 0)}
    {finder((grid.n - 7) * s, 0)}
    {finder(0, (grid.n - 7) * s)}
  </svg>;
}
function DepositCard({ booking, contract, status }: { booking: Booking, contract: string, status?: string }) {
  const [destination, setDestination] = useState<DepositDestination | null>(null);
  const equity = useEquity();
  const adapter = useRef<WcContext>(null);
  const [wcStatus, setWcStatus] = useState<string>('idle');
  const [wcToken, setWcToken] = useState<string | null>(null);
  const [submitTick, setSubmitTick] = useState(0);
  const submitPending = useRef<{ address: string, token: string | null } | null>(null);
  useEffect(() => {
    const pending = submitPending.current;
    if (pending != null && pending.token === wcToken) {
      submitPending.current = null;
      adapter.current?.submit(pending.address);
    }
  }, [submitTick, wcToken]);
  const [fallback, setFallback] = useState(false);
  const [addressIndex, setAddressIndex] = useState(0);
  const destRun = useRef(0);
  const asset = useMemo(() => assetIdOf(booking.asset), [booking.asset]);
  const chain = useMemo((): string => {
    try {
      return new AssetId(asset).chain ?? '';
    } catch {
      return '';
    }
  }, [asset]);
  const symbol = useMemo(() => symbolOf(asset), [asset]);
  useEffectAsync(async () => {
    if (contract.length < 1)
      return;

    const run = ++destRun.current;
    setDestination(null);
    setFallback(false);
    setAddressIndex(0);
    if (chain.length < 1) {
      setDestination({ mode: 'address', to: contract, chain: null });
      return;
    }

    const selected = await Exchange.swapsQuote({ assetOut: asset });
    if (run != destRun.current)
      return;

    if (selected == null) {
      setDestination({ mode: 'address', to: contract, chain: null });
      return;
    }

    if (selected.routingPolicy == 'account') {
      if (selected.master == null) {
        setDestination({ mode: 'notice', text: `${symbolOf(asset)} payments must come from an external wallet on the ${chain} network — but no ${chain} bridge with a master payment address is registered on this node, so this swap cannot be funded.` });
        return;
      }

      const network: WcAsset | null = ({ ETH: 'ETH', SOL: 'SOL', SOLANA: 'SOL', TRX: 'TRX', TRON: 'TRX' } as Record<string, WcAsset>)[chain.toUpperCase()] ?? null;
      setDestination(network != null ? { mode: 'wc', network, to: selected.master, memo: addressToMemo(contract), chain } : { mode: 'manual', to: selected.master, memo: addressToMemo(contract), chain });
    } else {
      setDestination(selected.witnesses.length > 0 ? { mode: 'address', to: selected.witnesses[0], chain, all: selected.witnesses } : { mode: 'address', to: contract, chain: null });
    }
  }, [chain, contract, asset]);

  if (destination == null)
    return <div className="dim ams-inner">{chain.length > 0 ? `checking the ${chain} payment address…` : 'preparing the payment address…'}</div>;
  else if (destination.mode == 'notice')
    return <div className="ams-notice ams-inner">{destination.text}</div>;

  const seen = (status ?? booking.status) == 'finalizing_deposit' || booking.depositStatus == 'pending';
  const depositStatusLine = () => {
    const depositEvidence = booking.depositId ?? booking.depositHash;
    if (seen && depositEvidence != null)
      return <div className="ams-pulse on"><span>Confirming payment {hashRef(depositEvidence)} — awaiting more confirmations</span></div>;
    if (seen)
      return <div className="ams-pulse on">Payment seen, awaiting more confirmations</div>;
    return <div className="ams-pulse warn">Watching for your payment — it registers once included in a block (1 confirmation)</div>;
  };
  const bottomLine = <div>{depositStatusLine()}</div>;
  const fiat = fiatValue(equity, asset, booking.amount);
  const amountSize = booking.amount.length <= 10 ? 38 : Math.max(19, Math.round(380 / booking.amount.length));
  const heroIconSize = Math.round(amountSize * 1.53);
  const amountLine = <div className="ams-pay-hero mono" title="Copy the exact deposit amount" onClick={() => { navigator.clipboard.writeText(booking.amount); AlertBox.open(AlertType.Info, 'Amount copied!'); }}>
    <AssetImage asset={new AssetId(asset)} size="1" iconSize={heroIconSize + 'px'} style={{ width: heroIconSize, height: heroIconSize }}></AssetImage>
    <div>
      <div className="ams-pay-amount" style={{ fontSize: amountSize }}>{booking.amount}<span>{symbol}</span></div>
      <div className="ams-pay-sub">{fiat != null ? fiat : 'tap to copy'}<Icon path={mdiContentCopy} size={0.7}></Icon></div>
    </div>
  </div>;

  const payField = (label: string, value: string, message: string, copyable: boolean) => {
    const body = <>
      <div style={{ font: '700 10px var(--sans)', letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--text-3)' }}>{label}</div>
      <div className="ams-pay-field-row">
        <span className="ams-pay-field-value mono">{UiUtil.toAddress(value)}</span>
        {copyable ? <Icon path={mdiContentCopy} size={0.9}></Icon> : null}
      </div>
    </>;
    return copyable ? <button className="ams-pay-field ams-pay-field-btn" title={'Copy the ' + message} onClick={() => { navigator.clipboard.writeText(value); AlertBox.open(AlertType.Info, message.charAt(0).toUpperCase() + message.slice(1) + ' copied!'); }}>
      {body}
    </button> : <div className="ams-pay-field">{body}</div>;
  };
  const fallbackable = (status ?? booking.status) == 'awaiting_deposit' && destination.to !== contract;
  const fb = fallback && fallbackable;
  const variants = destination.mode == 'address' ? destination.all ?? [destination.to] : [destination.to];
  const selectedIndex = Math.min(addressIndex, variants.length - 1);
  const currentTo = fb ? contract : variants[selectedIndex];
  const variantChain = destination.mode == 'wc' || destination.mode == 'manual' ? String(destination.chain) : chain;
  const variantLabels = variants.map((value) => `${Assetlist.toName(AssetId.fromHandle(variantChain), true)} payment · ${toAddressVariant(variantChain, value)}`);
  const payUri = (value: string): string => {
    const network = variantChain.toUpperCase();
    if (fb || network == Chain.policy.TOKEN_NAME) return value;
    if (network == 'BTC') return `bitcoin:${value}?amount=${booking.amount}`;
    if (network == 'LTC') return `litecoin:${value}?amount=${booking.amount}`;
    return value;
  };
  const contractLabel = 'Tangent payment · P2PKH';
  const finalizing = (status ?? booking.status) == 'finalizing_deposit';
  const paySquare = fb || destination.mode != 'wc' ? <div className={'ams-qr' + (finalizing ? ' dim' : '')}>
    <QRCode value={payUri(currentTo)} size={140} bgColor="transparent" fgColor="currentColor" />
  </div> : <button className="ams-pay-connect" disabled={wcStatus != 'idle' || finalizing} onClick={() => adapter.current?.acquire()}>
    <TechQr seed={contract} />
    <Icon path={mdiContactlessPayment} size={1.9}></Icon><b>{finalizing ? 'Payment seen…' : wcStatus == 'sending' ? 'Sending…' : wcStatus == 'connecting' ? 'Connecting…' : 'Connect wallet'}</b>
  </button>;
  return <div className="ams-inner ams-pay">
    <div className="ams-pay-grid">
      {paySquare}
      <div className="ams-pay-main">
        <div style={{ font: '800 10px var(--sans)', letterSpacing: '.11em', textTransform: 'uppercase', color: 'var(--text-3)' }}>{fallbackable ? <Select.Root value={fb ? 'contract' : String(selectedIndex)} onValueChange={(value) => { if (value == 'contract') { setFallback(true); } else { setFallback(false); setAddressIndex(Number(value)); } }}>
          <Select.Trigger className="ams-pay-overline-select" aria-label="Payment option">{fb ? contractLabel : variantLabels[selectedIndex]}</Select.Trigger>
          <Select.Content position="popper" side="bottom">
            <Select.Group>
              <Select.Label>Payment option</Select.Label>
              {variantLabels.map((label, index) => <Select.Item key={index} value={String(index)}>{label}</Select.Item>)}
              <Select.Item value="contract">{contractLabel}</Select.Item>
            </Select.Group>
          </Select.Content>
        </Select.Root> : fb ? <>on-chain {Chain.policy.TOKEN_NAME} payment</> : destination.mode == 'address' ? <>pay exactly once</> : <>pay from your {destination.chain} wallet</>}</div>
        {amountLine}
        {payField(fb ? 'Swap contract address' : destination.mode == 'address' ? 'Payment address' : 'Pay to address', currentTo, 'address', (fb || destination.mode != 'wc') && !finalizing)}
        {!fb && destination.mode == 'manual' ? payField('Memo · required', destination.memo, 'memo', true) : null}
      </div>
    </div>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', flexWrap: 'wrap' }}>{bottomLine}</div>
    {destination.mode == 'wc' && !fb ? <Suspense fallback={<></>}>
      <WcAdapter
        ref={adapter}
        network={destination.network}
        to={currentTo}
        amount={booking.amount}
        memo={destination.memo}
        token={wcToken}
        onAfterConnect={(address: string, tokens: { contractAddress: string, symbol: string }[] | null) => {
          let picked: string | null | undefined;
          try {
            const booked = new AssetId(asset);
            if (!AssetId.fromHandle(destination.network).equals(booked)) {
              for (const t of tokens ?? []) {
                if (AssetId.fromHandle(destination.network, t.symbol, t.contractAddress).equals(booked)) {
                  picked = t.contractAddress;
                  break;
                }
              }   
              if (picked === undefined) {
                const known = Whitelist.contractAddressOf(booked);
                if (typeof known == 'string' && known.length > 0)
                  picked = known;
              }
            } else {
              picked = null;
            }
          } catch {
            picked = undefined;
          }
          if (picked === undefined) {
            AlertBox.open(AlertType.Error, `The selected account has no ${symbol}.`);
            adapter.current?.reset();
            setWcStatus('idle');
            return;
          }
          submitPending.current = { address, token: picked };
          setWcToken(picked);
          setSubmitTick((v) => v + 1);
        }}
        onStatusChange={(value) => setWcStatus(value)}
        onError={(message: string) => { AlertBox.open(AlertType.Error, message); setWcStatus('idle'); }}
        onSent={() => setWcStatus('idle')}
      />
    </Suspense> : null}
  </div>;
}
function Authorize({ booking, context, sequencer, onDone, onOut, onError }: {
  booking: Booking, context: SigningContext | null, sequencer: string | null,
  onDone: () => Promise<void> | void, onOut: (symbol: string | null) => void, onError: (message: string | null) => void
}) {
  const [error, setError] = useState<string | null>(null);
  const equity = useEquity();
  const [submitting, setSubmitting] = useState(false);
  const [posted, setPosted] = useState<string | null>(null);
  const [routing, setRouting] = useState(context?.routingAddress ?? '');
  const initialized = useRef(false);
  const [outAsset, setOutAsset] = useState<AssetId | null>(null);
  const [slippage, setSlippage] = useState('0.50');
  const [route, setRoute] = useState<{ legs: SwapLeg[], feeLegs: SwapLeg[], received: string | null, bridge: Bridge | null, capped: boolean, quota: SendQuota | null } | null>(null);
  const [requoting, setRequoting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const routeRun = useRef(0);
  const [preview, setPreview] = useState<SwapPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const previewRun = useRef(0);
  const [assetQuota, setAssetQuota] = useState<{ quota: SendQuota | null, error: string | null, loading: boolean }>({ quota: null, error: null, loading: false });
  const quotaRun = useRef(0);
  const original = useMemo(() => {
    if (context == null)
      return null;

    const last = context.tokenPath.length > 0 ? context.tokenPath[context.tokenPath.length - 1] : null;
    return { outAssetId: last?.asset ?? '', slippage: last?.slippage ?? '0.50' };
  }, [context]);
  const outAssetId = useMemo(() => outAsset?.id ?? '', [outAsset]);
  const reclaim = useMemo(() => outAsset != null && context != null && outAsset.id == context.asset, [outAsset, context]);
  const modified = useMemo(() => context != null && original != null && outAsset != null && (reclaim || outAsset.id != original.outAssetId || !new BigNumber(slippage || '0').div(100).eq(new BigNumber(original.slippage ?? '0'))), [context, original, outAsset, reclaim, slippage]);
  const outLabel = useMemo(() => outAsset != null ? (outAsset.token || outAsset.chain || '?') : symbolOf(assetIdOf(booking.asset)), [outAsset, booking.asset]);
  const active = useMemo(() => {
    if (context == null)
      return null;

    if (modified && route != null)
      return { tokenPath: route.legs, feePath: route.feeLegs, bridgeHash: route.bridge?.hash ?? context.bridgeHash, received: route.received };

    const last = context.tokenPath.length > 0 ? context.tokenPath[context.tokenPath.length - 1] : null;
    return { tokenPath: context.tokenPath, feePath: context.feePath, bridgeHash: context.bridgeHash, received: last != null ? (last.expected ?? last.amount) : booking.amount };
  }, [context, route, modified, booking.amount]);
  useEffectAsync(async () => {
    const run = ++quotaRun.current;
    if (outAssetId.length < 1 || modified) {
      setAssetQuota({ quota: null, error: null, loading: false });
      return;
    }

    setAssetQuota({ quota: null, error: null, loading: true });
    const resolved = await fetchSendQuota(outAssetId, active?.received ?? booking.amount);
    if (run == quotaRun.current)
      setAssetQuota({ ...resolved, loading: false });
  }, [outAssetId, modified, active, booking.amount]);
  const sendQuota = useMemo(() => modified && route != null ? route.quota : assetQuota.quota, [modified, route, assetQuota]);
  const quotaPending = useMemo(() => !modified && (assetQuota.loading || assetQuota.error != null), [modified, assetQuota]);
  const message = useMemo((): Uint8Array | null => {
    if (context == null || sequencer == null || booking.depositHash == null || active == null)
      return null;

    try {
      const message = new Stream();
      message.writeInteger(new Uint256(booking.depositHash));
      message.writeInteger(new Uint256(active.bridgeHash));
      message.writeInteger(new AssetId(context.asset).toUint256());
      message.writeDecimal(new BigNumber(booking.amount), true);
      writeAddress(message, context.contract);
      writeAddress(message, sequencer);
      message.writeString(routing);
      message.writeBinaryString(sendQuota != null ? ByteUtil.hexStringToUint8Array(sendQuota.signature) : new Uint8Array(65));
      message.writeInteger(new Uint256(sendQuota?.blockNumber.toString() ?? '0'));
      message.writeDecimal(sendQuota != null ? new BigNumber(sendQuota.feeRate) : new BigNumber(NaN), true);
      const orders = active.tokenPath.concat(active.feePath);
      message.writeInteger(orders.length);
      for (const order of orders) {
        message.writeString(order.symbol);
        message.writeInteger(new Uint256(order.asset));
        message.writeDecimal(new BigNumber(order.price));
        message.writeDecimal(new BigNumber(order.amount));
        message.writeDecimal(new BigNumber(order.slippage));
        message.writeBoolean(order.buying);
      }
      return message.data;
    } catch {
      return null;
    }
  }, [booking, context, sequencer, routing, sendQuota, active]);
  const addressError = useMemo(() => routingError(outAsset?.chain, routing), [outAsset, routing]);
  const noRoute = useMemo(() => routeError != null || (modified && route == null) || route?.capped === true, [routeError, modified, route]);
  const needAddress = useMemo(() => routing.trim().length < 1, [routing]);
  const feeLeg = useMemo(() => active != null && active.feePath.length > 0 ? active.feePath[active.feePath.length - 1] : null, [active]);
  const feeAmount = useMemo(() => sendQuota != null ? new BigNumber(sendQuota.feeRate) : route?.bridge?.feeRate ?? null, [sendQuota, route]);
  const feeFirst = useMemo(() => active != null && active.feePath.length > 0 ? active.feePath[0] : null, [active]);
  const feeBudget = useMemo(() => feeFirst != null ? (feeFirst.buying ? new BigNumber(feeFirst.amount).times(feeFirst.price).times(new BigNumber(feeFirst.slippage || '0').plus(1)) : new BigNumber(feeFirst.amount).div(new BigNumber(feeFirst.price).times(new BigNumber(1).minus(feeFirst.slippage || '0')))) : null, [feeFirst]);
  const simOut = useMemo(() => preview?.successful === true && preview.outAmount != null ? new BigNumber(preview.outAmount) : null, [preview]);
  const bridgeFeeShown = useMemo(() => feeAmount != null ? feeAmount : feeLeg == null && simOut != null && active != null ? new BigNumber(active.received ?? 0).minus(simOut) : null, [feeAmount, feeLeg, simOut, active]);
  const feeCost = useMemo(() => feeBudget != null ? feeBudget : (feeAmount ?? bridgeFeeShown), [feeBudget, feeAmount, bridgeFeeShown]);
  const worstNet = useMemo((): BigNumber | null => {
    if (active == null)
      return null;

    const path = active.tokenPath;
    let worstGross = new BigNumber(path.length > 0 ? path[path.length - 1].amount : booking.amount);
    for (let i = 0; i < path.length; i++) {
      const legSlip = new BigNumber(path[i].slippage || '0');
      worstGross = path[i].buying ? worstGross.div(new BigNumber(1).plus(legSlip)) : worstGross.times(new BigNumber(1).minus(legSlip));
    }
    return worstGross.minus(feeCost ?? 0);
  }, [active, booking.amount, feeCost]);
  const expectedNet = useMemo((): BigNumber | null => {
    if (simOut != null)
      return simOut;
    if (active != null)
      return netAfterFee(active.received, active.feePath, feeAmount);
    return null;
  }, [simOut, active, feeAmount]);
  const grossReceived = useMemo(() => expectedNet != null ? expectedNet.plus(feeCost ?? 0) : null, [expectedNet, feeCost]);
  const rate = useMemo(() => grossReceived != null ? grossReceived.div(new BigNumber(booking.amount)) : null, [grossReceived, booking.amount]);
  const feeNative = useMemo(() => feeAmount != null ? new BigNumber(feeAmount) : feeLeg != null ? new BigNumber(feeLeg.amount) : null, [feeAmount, feeLeg]);
  const feeNativeSymbol = useMemo(() => symbolOf(outAsset != null ? baseOfAsset(outAsset.id) : null), [outAsset]);
  const feeUsd = useMemo(() => feeCost != null ? new BigNumber(feeCost) : feeNative != null && feeLeg != null ? feeNative.times(feeLeg.price) : null, [feeCost, feeNative, feeLeg]);
  const feeTooBig = useMemo(() => worstNet != null && !worstNet.gt(0), [worstNet]);
  const blocked = useMemo(() => requoting || noRoute || addressError != null || feeTooBig || quotaPending, [requoting, noRoute, addressError, feeTooBig, quotaPending]);

  const payloadKey = useMemo(() => active == null || context == null || booking.depositHash == null ? null : JSON.stringify([booking.depositHash, active.bridgeHash, context.asset, booking.amount, context.contract, sequencer, routing, active.tokenPath, active.feePath, sendQuota]), [booking.depositHash, booking.amount, active, context, sequencer, routing, sendQuota]);
  const [simulatedKey, setSimulatedKey] = useState<string | null>(null);
  const canConfirm = useMemo(() => context != null && !submitting && !blocked && !needAddress && message != null && !previewing && preview?.successful === true && simulatedKey === payloadKey && payloadKey != null && posted == null, [context, submitting, blocked, needAddress, message, previewing, preview, simulatedKey, payloadKey, posted]);
  const autoConfirm = canConfirm && error == null && sendQuota != null;
  const noQuotaNotice = useMemo(() => !blocked && sendQuota == null && posted == null && preview?.successful === true, [blocked, sendQuota, posted, preview]);
  const [hovered, setHovered] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(AUTO_CONFIRM_SECONDS);
  const shownError = useMemo((): string | null => {
    if (error != null)
      return error;
    if (preview?.successful === false)
      return preview.error ?? 'the spend transaction failed to simulate';
    if (routeError != null)
      return routeError;
    if (assetQuota.error != null)
      return `send fee quote unavailable: ${assetQuota.error}`;
    if (route?.capped === true)
      return 'Only part of the amount can be routed within slippage and available liquidity; lower the amount or raise max slippage to re-route';
    if (addressError != null)
      return addressError;
    if (feeTooBig)
      return 'the fees consume the entire payout — nothing would come back';
    return null;
  }, [error, preview, routeError, assetQuota, route, addressError, feeTooBig]);
  const confirmLabel = (): string => {
    if (context == null)
      return 'No control keys';
    if (posted)
      return 'Confirming…';
    if (submitting)
      return 'Sending…';
    if (previewing)
      return 'Simulating…';
    if (quotaPending)
      return 'Fetching fee quote…';
    if (preview?.successful === false)
      return 'Simulation failed';
    if (requoting)
      return 'Re-routing…';
    if (needAddress)
      return 'Enter destination';
    if (addressError != null)
      return 'Invalid destination';
    if (route?.capped === true)
      return 'Slippage too tight';
    if (noRoute)
      return 'No route';
    if (feeTooBig)
      return 'Fee exceeds payout';
    if (autoConfirm && !hovered && secondsLeft <= AUTO_CONFIRM_SHOWN)
      return `Confirm swap in ${secondsLeft}s`;
    return 'Confirm swap';
  };
  const doneTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(doneTimer.current), []);
  const sign = useCallback(async () => {
    if (message == null || context == null || sequencer == null || active == null)
      return;

    if (routing.trim().length < 1) {
      setError('enter a destination address first');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const submission = await Exchange.swapsSpend(booking.depositHash ?? '', active.bridgeHash, routing, active.tokenPath, active.feePath, sendQuota, signMessage(message, context.seckey));
      await AmsKeyring.save({ ...context, bridgeHash: active.bridgeHash, tokenPath: active.tokenPath, feePath: active.feePath, routingAddress: routing });
      setPosted(submission.transaction ?? 'simulated');
      doneTimer.current = window.setTimeout(() => onDone(), 1200);
    } catch (exception: any) {
      setError(exception?.message != null ? String(exception.message) : 'spend rejected');
    }
    setSubmitting(false);
  }, [message, context, sequencer, active, routing, sendQuota, booking.depositHash, onDone]);
  useEffect(() => {
    if (hovered || !autoConfirm) {
      setSecondsLeft(AUTO_CONFIRM_SECONDS);
      return;
    }

    const ticker = window.setInterval(() => setSecondsLeft((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(ticker);
  }, [hovered, autoConfirm]);
  useEffect(() => {
    const onActivity = () => setSecondsLeft(AUTO_CONFIRM_SECONDS);
    window.addEventListener('keydown', onActivity);
    window.addEventListener('pointerdown', onActivity);
    window.addEventListener('touchstart', onActivity, { passive: true });
    return () => {
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('touchstart', onActivity);
    };
  }, []);
  useEffect(() => {
    if (secondsLeft != 0 || hovered || !autoConfirm)
      return;
    sign();
  }, [secondsLeft, hovered, autoConfirm, sign]);
  useEffect(() => {
    if (context == null || initialized.current)
      return;

    initialized.current = true;
    setSlippage(new BigNumber(original?.slippage ?? '0.005').times(100).toFixed(2));
    if (original != null && original.outAssetId.length > 0) {
      try {
        setOutAsset(new AssetId(original.outAssetId));
      } catch { }
    }
  }, [context, original]);
  useEffect(() => {
    if (context != null && context.routingAddress.length > 0)
      setRouting(context.routingAddress);
  }, [context]);
  useEffectAsync(async () => {
    const run = ++routeRun.current;
    if (context == null || !modified || outAssetId.length < 1) {
      setRoute(null);
      setRouteError(null);
      setRequoting(false);
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 400));
    if (run != routeRun.current)
      return;

    setRequoting(true);
    setRouteError(null);
    try {
      if (!new BigNumber(slippage || '0').gt(0)) {
        if (run == routeRun.current) {
          setRoute(null);
          setRouteError('slippage must be a positive percentage');
          setRequoting(false);
        }
        return;
      }
      if (new BigNumber(slippage).gt(50)) {
        if (run == routeRun.current) {
          setRoute(null);
          setRouteError('max slippage is 50% - higher trades far below market');
          setRequoting(false);
        }
        return;
      }

      if (outAssetId == context.asset) {
        const selected = await Exchange.swapsQuote({ assetOut: outAsset!.id, amount: booking.amount });
        if (run == routeRun.current)
          setRoute({ legs: [], feeLegs: [], received: booking.amount, bridge: bridgeFrom(selected, outAsset!), capped: false, quota: quotaFrom(selected?.sendQuota) });
      } else {
        const quoted = await quoteSwapRoute(context.asset, outAsset!, booking.amount, slippage);
        if (quoted.legs.length < 1) {
          if (run == routeRun.current) {
            setRoute(null);
            setRouteError('no market route to the chosen receive asset');
            setRequoting(false);
          }
          return;
        }

        const feeLegs = await quoteFeeLeg(outAsset!.id, quoted.bridge, quoted.received, slippage, quoted.quota != null ? new BigNumber(quoted.quota.feeRate) : null) ?? [];
        const base = baseOfAsset(outAsset!.id);
        if (base != null && base != outAsset!.id && feeLegs.length < 1) {
          if (run == routeRun.current) {
            setRoute(null);
            setRouteError('no market route to pay the bridge fee for this output');
            setRequoting(false);
          }
          return;
        }

        if (run == routeRun.current)
          setRoute({ legs: quoted.legs, feeLegs, received: quoted.received, bridge: quoted.bridge, capped: quoted.capped, quota: quoted.quota });
      }
    } catch (exception: any) {
      if (run == routeRun.current)
        setRouteError(exception?.message ?? 're-route failed');
    }
    if (run == routeRun.current)
      setRequoting(false);
  }, [context, modified, outAssetId, slippage, booking.amount]);
  useEffect(() => {
    onOut(modified ? outLabel : null);
  }, [modified, outLabel, onOut]);
  useEffectAsync(async () => {
    const run = ++previewRun.current;
    if (context == null || sequencer == null || booking.depositHash == null || active == null || message == null || routing.trim().length < 1) {
      setPreview(null);
      setSimulatedKey(null);
      setPreviewing(false);
      return;
    }

    setPreviewing(true);
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (run != previewRun.current)
      return;
    
    try {
      const result = await Exchange.swapsPreview(booking.depositHash!, active.bridgeHash, routing, active.tokenPath, active.feePath, sendQuota, signMessage(message, context.seckey));
      if (run == previewRun.current) {
        setPreview(result);
        setSimulatedKey(payloadKey);
      }
    } catch (exception: any) {
      if (run == previewRun.current) {
        setPreview({ successful: false, outAmount: null, error: String(exception?.message ?? 'preview failed') });
        setSimulatedKey(payloadKey);
      }
    }

    if (run == previewRun.current)
      setPreviewing(false);
  }, [context, sequencer, booking.depositHash, active, message, routing, payloadKey]);
  useEffect(() => {
    onError(shownError);
    return () => { onError(null); };
  }, [shownError]);

  if (booking.depositHash == null)
    return <div className="ams-inner ams-exec"><span className="dim tiny">payment still confirming…</span></div>;

  const fmt = (value: BigNumber | null | undefined): string => value != null && value.gt(0) ? toFancyMoney(null, value) : '—';
  return <div className="ams-inner ams-exec">
    <div className="ams-exec-top">
      <div className="ams-exec-amounts">
        <div className="ams-exec-main">{fmt(expectedNet)} {outLabel}{fiatValue(equity, outAssetId, expectedNet) != null ? <span className="dim"> · {fiatValue(equity, outAssetId, expectedNet)}</span> : null}</div>
        <span className="dim tiny" style={{ color: 'var(--text-3)' }}>Min receive {fmt(worstNet)} {outLabel}</span>
      </div>
      <SlippageGear slippage={slippage} setSlippage={setSlippage} error={new BigNumber(slippage || '0').gt(50) ? 'max slippage is 50% - higher trades far below market' : null} />
    </div>
    <div className="ams-exec-addr">
      <input className="ams-input mono" value={routing} placeholder={receiverPlaceholder(outAsset?.chain)} onChange={(event) => setRouting(event.target.value.trim())} />
      <AssetSelector title="Receive asset" value={outAsset} onChange={(asset) => { setOutAsset(asset); setError(null); }} offchain>
        <button className="ams-input ams-tokenbtn">{outAsset != null ? <><AssetImage asset={outAsset} size="2" iconSize="22px"></AssetImage> {outAsset.token || outAsset.chain || 'token'}</> : 'Select'}</button>
      </AssetSelector>
    </div>
    <Button className={'btn-cta btn-block ' + (preview?.successful === false ? 'btn-simfail' : 'btn-brand')} color={preview?.successful === false ? 'red' : 'jade'} disabled={!canConfirm} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onClick={sign}>
      {confirmLabel()}
    </Button>
    {noQuotaNotice ? <div className="callout warn fx-in" style={{ width: '100%', marginTop: 12 }}>
      <Icon path={mdiAlertCircleOutline} size={1}></Icon>
      <span><b>No send fee quote available.</b> The swap will pay the bridge default fee rate{bridgeFeeShown != null && !bridgeFeeShown.isNaN() && bridgeFeeShown.gt(0) ? <> of <span className="mono">~{toFancyMoney(null, bridgeFeeShown)} {feeNativeSymbol}</span>{feeUsd != null && !feeUsd.isNaN() ? <> (USD {toFancyMoney(null, feeUsd)})</> : null}</> : null} instead of a discounted quote and will <b>not</b> confirm automatically. Confirm manually to proceed anyway.</span>
    </div> : null}
    {rate != null && !reclaim ? <div className="ams-fee-line fx-in">1 {symbolOf(assetIdOf(booking.asset))} ≈ {toFancyMoney(null, rate)} {outLabel}{feeNative != null && !feeNative.isNaN() && feeNative.gt(0) ? <span className="dim tiny"> · {toFancyMoney(null, feeNative)} {feeNativeSymbol} gas fee{feeUsd != null && !feeUsd.isNaN() ? ` (USD ${toFancyMoney(null, feeUsd)})` : ''}</span> : null}</div> : null}
  </div>;
}
function Respend({ booking, context, sequencer, onDone, onError }: {
  booking: Booking, context: SigningContext | null, sequencer: string | null,
  onDone: () => Promise<void> | void, onError: (error: string | null) => void
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [routing, setRouting] = useState(context?.routingAddress ?? '');
  const doneTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(doneTimer.current), []);
  const [sendQuota, setSendQuota] = useState<SendQuota | null>(null);
  useEffectAsync(async () => {
    if (booking.outAsset == null)
      return;

    setSendQuota((await fetchSendQuota(String(booking.outAsset), booking.amount)).quota);
  }, [booking.outAsset]);
  const outChain = useMemo((): string | null => {
    try {
      return new AssetId(String(booking.outAsset)).chain ?? null;
    } catch {
      return null;
    }
  }, [booking.outAsset]);
  const addressError = useMemo(() => routingError(outChain, routing), [outChain, routing]);
  const shownError = error ?? booking.relayError ?? addressError;
  useEffect(() => {
    onError(shownError);
    return () => { onError(null); };
  }, [shownError]);
  const retry = useCallback(async () => {
    if (context == null || sequencer == null || booking.broadcastHash == null || booking.outAsset == null)
      return;

    setSubmitting(true);
    setError(null);
    try {
      const message = new Stream();
      message.writeInteger(new Uint256(booking.depositHash ?? ''));
      message.writeInteger(new Uint256(booking.broadcastHash));
      message.writeInteger(new Uint256(context.bridgeHash));
      message.writeInteger(new AssetId(assetIdOf(booking.outAsset)).toUint256());
      const precision = Number(Exchange.amsContract()?.parameters?.depositPrecision ?? 6) || 6;
      message.writeDecimal(new BigNumber(String(booking.outAmount ?? '0')).decimalPlaces(precision, BigNumber.ROUND_DOWN), true);
      writeAddress(message, context.contract);
      writeAddress(message, sequencer);
      message.writeString(routing);
      message.writeBinaryString(sendQuota != null ? ByteUtil.hexStringToUint8Array(sendQuota.signature) : new Uint8Array(65));
      message.writeInteger(new Uint256(sendQuota?.blockNumber.toString() ?? '0'));
      message.writeDecimal(sendQuota != null ? new BigNumber(sendQuota.feeRate) : new BigNumber(NaN), true);
      await Exchange.swapsRespend(booking.depositHash ?? '', booking.broadcastHash, context.bridgeHash, routing, sendQuota, signMessage(message.data, context.seckey));
      doneTimer.current = window.setTimeout(() => onDone(), 1200);
    } catch (exception: any) {
      setError(exception?.message != null ? String(exception.message) : 'respend rejected');
    }
    setSubmitting(false);
  }, [context, sequencer, booking, routing, sendQuota, onDone]);

  const retryLabel = (): string => {
    if (context == null)
      return 'Control keys required';
    if (submitting)
      return 'Signing…';
    return 'Re-sign & retry sending';
  };

  return <div className="ams-inner ams-respend">
    <div style={{ fontSize: '15px', fontWeight: '800', color: 'var(--red-11)', alignSelf: 'stretch', textAlign: 'center' }}>Transaction failed</div>
    <input className="ams-input mono" value={routing} placeholder={receiverPlaceholder(outChain)} onChange={(event) => setRouting(event.target.value.trim())} />
    <div className="dim tiny">You may correct the destination — the respend signature covers the new address.</div>
    <Button className="btn-brand btn-cta btn-block" color="jade" disabled={context == null || submitting || addressError != null || booking.broadcastHash == null} onClick={retry}>{retryLabel()}</Button>
  </div>;
}
function AmsHeader() {
  const equity = useEquity();
  const equityAssets = useMemo(() => Exchange.getEquityAssets().slice().sort((a, b) => a[1].localeCompare(b[1])), []);
  return <WalletHead address={AppData.getWalletAddress()} self={true} search="explorer" equity={{
    assets: equityAssets,
    current: equity,
    onSelect: async (symbol) => {
      if (!Exchange.setEquityAsset(AssetId.fromHandle(symbol)))
        return;

      window.dispatchEvent(new CustomEvent('ams:display-asset'));
      try {
        await Exchange.connectSocket(false);
      } finally {
        window.dispatchEvent(new CustomEvent('ams:display-asset'));
      }
    }
  }} />;
}
export default function SwapPage() {
  const params = useParams();
  const equity = useEquity();
  const target = useMemo((): { asset: string, amount: string, id: string | null } | null => {
    if (params.booking == null || params.booking.length < 1)
      return null;

    try {
      const query = Stream.decode(params.booking);
      const asset = query.readInteger(query.readType() || Viewable.Invalid);
      const amount = query.readDecimal(query.readType() || Viewable.Invalid);
      if (asset != null && amount != null) {
        let id: string | null = null;
        try {
          if (!query.isEof())
            id = query.readString(query.readType() || Viewable.Invalid);
        } catch {
          id = null;
        }
        return { asset: new AssetId(asset.toHex()).id, amount: amount.toString(), id };
      }
    } catch { }
    return null;
  }, [params.booking]);
  const ssrBooking = target != null && (AppData.ssr as { booking?: Booking | null } | null)?.booking != null ? (AppData.ssr as { booking: Booking }).booking : null;
  const seededRun = useRef<boolean>(ssrBooking != null);
  const [booking, setBooking] = useState<Booking | null>(ssrBooking);
  const [context, setContext] = useState<SigningContext | null>(null);
  const [sequencer, setSequencer] = useState<string | null>(null);
  const [tipBlock, setTipBlock] = useState<number | null>(Exchange.tip);
  const [loading, setLoading] = useState<boolean>(ssrBooking == null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [viewStep, setViewStep] = useState<number | null>(null);
  const [execOut, setExecOut] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const contract = useRef<string | null>(null);
  const loadRun = useRef(0);
  const swapId = useMemo(() => booking != null ? `AMS-${booking.id}-${bookingQuery(assetIdOf(booking.asset), booking.amount).replace(/^0x/, '')}` : '', [booking]);
  const outSymbol = useMemo((): string => {
    if (execOut != null)
      return execOut;
    if (booking?.outAsset != null)
      return symbolOf(assetIdOf(booking.outAsset));
    if (context == null)
      return '?';
    const path = context.tokenPath;
    return symbolOf(path.length > 0 ? path[path.length - 1].asset : context.asset);
  }, [execOut, booking, context]);
  const expiry = useMemo((): { blocksLeft: number | null, text: string | null } => {
    const untilBlock = Number(booking?.expiresBlock);
    const blocksLeft = Number.isFinite(untilBlock) && tipBlock != null ? untilBlock - tipBlock : null;
    if (blocksLeft == null || blocksLeft <= 0)
      return { blocksLeft, text: null };
    
    const minutes = Math.floor((blocksLeft * Chain.policy.BLOCK_TIME / 1000) / 60);
    if (minutes >= 60)
      return { blocksLeft, text: `${Math.floor(minutes / 60)}h ${minutes % 60}m` };
    return { blocksLeft, text: `${minutes}m` };
  }, [booking, tipBlock]);
  const asset = target?.asset ?? '';
  const amount = target?.amount ?? '';
  const bookingId = target?.id ?? null;
  const expiryBadge = () => {
    if (expiry.blocksLeft == null)
      return <span className="dim">—</span>;
    if (expiry.blocksLeft <= 0)
      return <span className="ams-chip ams-chip-danger">expired</span>;
    return <span className="mono">{expiry.text} left, </span>;
  };
  const refresh = useCallback(async () => {
    if (asset.length < 1 || amount.length < 1)
      return;

    const found = await Exchange.swapsBooking(asset, amount, bookingId, true);
    setBooking(found);
    if (found != null) {
      const stored = await AmsKeyring.get(bookingHandle(asset, amount));
      setContext(stored != null && contextMatches(stored, found.publicKey) ? stored : null);
    }
  }, [asset, amount, bookingId]);
  const backupKeys = useCallback(() => {
    if (context == null || booking == null)
      return;

    const payload = {
      id: swapId,
      version: 1,
      exportedAt: new Date().toISOString(),
      booking: {
        asset, amount, status: booking.status,
        depositHash: booking.depositHash,
        withdrawHash: booking.withdrawHash,
        broadcastHash: booking.broadcastHash,
        expiresBlock: booking.expiresBlock
      },
      signing: context
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${swapId}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [context, booking, asset, amount, swapId]);
  const loadBackup = useCallback(async (event: any) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file == null || booking == null)
      return;

    try {
      const payload = JSON.parse(await file.text());
      const loaded: SigningContext = payload?.signing;
      if (loaded?.seckey == null || loaded.asset == null || loaded.amount == null)
        throw new Error('not a swap backup file');

      if (bookingHandle(loaded.asset, loaded.amount) != bookingHandle(asset, booking.amount))
        throw new Error('this backup belongs to a different swap');

      if (!contextMatches(loaded, booking.publicKey))
        throw new Error('this backup key does not match the current booking on this handle');

      await AmsKeyring.save(loaded);
      setContext(loaded);
      AlertBox.open(AlertType.Info, 'Signing key restored — you control this swap again');
    } catch (exception: any) {
      AlertBox.open(AlertType.Error, String(exception?.message ?? 'could not read backup'));
    }
  }, [booking, asset]);
  useEffect(() => {
    setViewStep(null);
    if (seededRun.current)
      return;
    setLoading(true);
  }, [asset, amount]);
  useEffectAsync(async () => {
    if (asset.length < 1 || amount.length < 1)
      return;

    const useSeed = seededRun.current && ssrBooking != null;
    seededRun.current = false;
    const run = ++loadRun.current;

    try {
      await Exchange.connectSocket(false);
      if (Exchange.tip != null)
        setTipBlock(Exchange.tip);
      const info = Exchange.amsContract();
      if (run != loadRun.current)
        return;

      setSequencer(info?.parameters?.sequencer ?? null);
      if (info != null) {
        contract.current = info.account;
        Exchange.listenAccounts([info.account]);
      }

      const found = useSeed ? ssrBooking : await Exchange.swapsBooking(asset, amount, bookingId);
      if (run != loadRun.current)
        return;

      setLoading(false);
      setBooking(found);
      if (found != null) {
        const stored = await AmsKeyring.get(bookingHandle(asset, amount));
        setContext(stored != null && contextMatches(stored, found.publicKey) ? stored : null);
      }
    } catch (exception: any) {
      if (run == loadRun.current)
        setError(exception?.message != null ? String(exception.message) : 'relay unreachable');
    }
  }, [asset, amount, bookingId]);
  useEffect(() => {
    const update = (event: Event) => {
      if (asset.length < 1 || amount.length < 1)
        return;

      const data: any = (event as CustomEvent).detail;
      if (data == null || data.a == null || (String(data.a) == asset && new BigNumber(String(data.m ?? '0')).eq(amount)))
        refresh().catch((exception: any) => setError(exception?.message != null ? String(exception.message) : 'relay unreachable'));
    };
    const onChain = (event: Event) => {
      const tip = Number((event as CustomEvent).detail?.t);
      if (Number.isFinite(tip))
        setTipBlock(tip);
    };
    window.addEventListener('update:booking', update);
    window.addEventListener('update:chain', onChain);
    return () => {
      window.removeEventListener('update:booking', update);
      window.removeEventListener('update:chain', onChain);
    };
  }, [refresh, asset, amount]);
  useEffect(() => {
    if (!loading) {
      setStale(false);
      return;
    }

    const timer = setTimeout(() => setStale(true), 90_000);
    return () => clearTimeout(timer);
  }, [loading]);
  usePageTitle(target == null ? 'Malformed swap link' : booking != null ? `Swap ${symbolOf(assetIdOf(booking.asset))} → ${outSymbol}` : loading ? 'Swap Quote' : stale ? 'Booking not found' : 'Awaiting booking confirmation');

  if (target == null) {
    return <div className="ams-app"><AmsHeader />
      <div className="ams-empty fx-in">
        <div className="ams-empty-title">Malformed swap link</div>
        <div className="ams-empty-body">This swap link does not encode a valid booking (asset and amount).</div>
      </div>
    </div>;
  } else if (loading) {
    return <div className="ams-app"><AmsHeader /><div className="card dim">Loading booking…</div></div>;
  } else if (booking === null) {
    return <div className="ams-app"><AmsHeader />{stale
      ? <div className="ams-empty fx-in">
        <div className="ams-empty-title">Booking not found</div>
        <div className="ams-empty-body">No swap booking exists for {amount} {symbolOf(asset)}{error != null ? ` (${error})` : ''}.</div>
      </div>
      : <div className="card ams-waiting fx-in">
        <div className="hero-num">{amount} <span className="dim">{symbolOf(asset)}</span></div>
        {fiatValue(equity, asset, amount) != null ? <div className="tiny dim">{fiatValue(equity, asset, amount)}</div> : null}
        <div className="dim">Booking submitted — waiting for on-chain confirmation…</div>
      </div>}</div>;
  }

  const status = booking.status;
  const meta = STATUS_STEPS[status] ?? { step: 0, tone: 'muted' as const, label: status };
  const currentStep = meta.step;
  const viewing = viewStep != null ? viewStep : currentStep;
  const failed = meta.tone === 'danger';
  const expired = status === 'expired';
  const outId = booking.outAsset != null ? assetIdOf(booking.outAsset) : null;
  const outFiat = fiatValue(equity, outId, booking.outAmount);
  const extId = () => booking.proofTransactionId != null
    ? <span className="copyable" title={booking.proofTransactionId} onClick={() => { navigator.clipboard.writeText(booking.proofTransactionId ?? ''); AlertBox.open(AlertType.Info, 'Proof id copied!') }}>{UiUtil.toAddress(booking.proofTransactionId)}</span>
    : <span className="dim mono">—</span>;
  const copySwapId = () => { navigator.clipboard.writeText(swapId); AlertBox.open(AlertType.Info, 'Swap id copied!'); };
  return <div className="ams-app"><AmsHeader /><div className="ams-booking fx-in">
    <div className="card">
      <div style={{ textAlign: 'center' }}>
        <div className="ams-title"><span className="dim">Swapping</span> {toFancyMoney(null, booking.amount)} <span className="dim">{symbolOf(asset)}</span></div>
        {status != 'finalized' && status != 'expired' ? <>
          <div className="ams-expiry-pill">
            <Icon path={mdiClockOutline} size={0.62}></Icon>
            {expiryBadge()}
            <span className="dim tiny mono">block {booking.expiresBlock}</span>
          </div>
          <div className="dim tiny ams-stay">{status === 'finalizing_withdrawal' ? 'Funds were sent and will arrive shortly' : 'Stay here to keep the swap going'}</div>
        </> : null}
      </div>
      <div className={`ams-stepper ${expired ? 'ams-stepper-expired' : ''}`}>
        {STEPPER_NODES.map((node, index) => {
          const reached = !expired && meta.step >= index + 1;
          const current = !expired && meta.step === index + 1;
          const cls = ['ams-step'];
          if (currentStep >= 1) cls.push('ams-step-click');
          if (reached) cls.push(current && failed ? 'ams-step-danger' : 'ams-step-reached');
          if (current && !failed) cls.push('ams-step-current');
          if (current && failed) cls.push('ams-step-current-danger');
          if (viewing === index + 1) cls.push('ams-step-view');
          return <div key={node} className={cls.join(' ')} role={currentStep >= 1 ? 'button' : undefined}
            title={currentStep >= 1 ? `${viewing === index + 1 ? 'viewing' : 'view'} the ${node} stage` : undefined}
            onClick={currentStep >= 1 ? () => setViewStep(index + 1 === currentStep ? null : index + 1) : undefined}>
            <div className="ams-step-dot">{stepDot(reached, current, failed)}</div>
            <div className="ams-step-label">{node}</div>
            {index < 2 ? <div className={`ams-step-line ${meta.step > index + 1 && !expired ? 'ams-step-line-on' : ''}`} /> : null}
          </div>;
        })}
      </div>
      {viewing == 1 ? (currentStep > 1
        ? <div className="ams-hero fx-in">
          <span className="tx-ico in" style={{ width: 52, height: 52, margin: '0 auto 12px' }}><Icon path={mdiCheck} size={1.5}></Icon></span>
          <div className="hero-num" style={{ fontSize: 32, color: 'var(--up)', whiteSpace: 'nowrap' }}>+{toFancyMoney(null, booking.amount)} <span style={{ fontSize: '0.5em', color: 'var(--text-2)' }}>{symbolOf(asset)}</span></div>
          <div className="tiny dim" style={{ marginTop: 6 }}>payment received{fiatValue(equity, asset, booking.amount) != null ? ` · ${fiatValue(equity, asset, booking.amount)}` : ''}</div>
          <div className="ams-hero-hash">{hashRef(booking.depositHash)}</div>
        </div>
        : <DepositCard booking={booking} contract={contract.current ?? ''} status={status} />) : null}
      {viewing == 2 && currentStep < 2 ? <div className="ams-hero ams-stage ams-stage-wait fx-in">
        <span className="ams-stage-ico"><Icon path={mdiLockOutline} size={1.4}></Icon></span>
        <div className="ams-stage-title">Authorize execution</div>
        <div className="ams-stage-rows"><div className="dim tiny">unlocks when your payment confirms</div></div>
      </div> : null}
      {status == 'awaiting_execution' && viewing == 2 ? <Authorize booking={booking} context={context} sequencer={sequencer} onDone={refresh} onOut={setExecOut} onError={setAuthError} /> : null}
      {viewing == 2 && currentStep > 2 ? <div className="ams-hero fx-in">
        <span className="tx-ico in" style={{ width: 52, height: 52, margin: '0 auto 12px' }}><Icon path={mdiCheckDecagram} size={1.5}></Icon></span>
        <div className="hero-num" style={{ fontSize: 32, color: 'var(--up)', whiteSpace: 'nowrap' }}>{booking.outAmount != null ? `+${toFancyMoney(null, booking.outAmount)}` : '—'} <span style={{ fontSize: '0.5em', color: 'var(--text-2)' }}>{outSymbol}</span></div>
        <div className="tiny dim" style={{ marginTop: 6 }}>swap executed{outFiat != null ? ` · ${outFiat}` : ''}</div>
        <div className="ams-hero-hash">{hashRef(booking.withdrawHash)}</div>
      </div> : null}
      {viewing == 3 ? (currentStep < 3
        ? <div className="ams-hero ams-stage ams-stage-wait fx-in">
          <span className="ams-stage-ico"><Icon path={mdiClockOutline} size={1.4}></Icon></span>
          <div className="ams-stage-title">Finalization</div>
          <div className="ams-stage-rows"><div className="dim tiny">runs automatically after your authorization</div></div>
        </div>
        : status == 'failing_withdrawal' ? <Respend booking={booking} context={context} sequencer={sequencer} onDone={refresh} onError={setAuthError} />
          : status == 'finalized'
            ? <div className="ams-hero ams-stage ams-stage-done fx-in">
              <span className="ams-stage-ico"><Icon path={mdiCheckDecagram} size={1.4}></Icon></span>
              <div className="ams-stage-title">Swap complete</div>
              <div className="tiny dim" title={booking.routingAddress ?? undefined} style={{ marginTop: 2 }}>sent {booking.outAmount != null ? toFancyMoney(null, booking.outAmount) : '—'} {outSymbol}{outFiat != null ? ` (${outFiat})` : ''}{booking.routingAddress != null ? ` to ${booking.routingAddress.slice(0, 7)}…${booking.routingAddress.slice(-4)}` : ''}</div>
              <div className="ams-hero-hash">{extId()}{booking.attestateHash != null ? <a className="dl-open" href={'/transaction/' + booking.attestateHash} target="_blank" rel="noreferrer"><Icon path={mdiOpenInNew} size={0.6}></Icon></a> : null}</div>
            </div>
            : status == 'awaiting_withdrawal' ? <div className="ams-hero ams-stage ams-stage-live fx-in">
              <span className="ams-stage-ico"><Icon path={mdiProgressDownload} size={1.4}></Icon></span>
              <div className="ams-stage-title">Transaction in flight</div>
              <div className="tiny dim" style={{ marginTop: 2 }}>Swap executed, {booking.outAmount != null ? toFancyMoney(null, booking.outAmount) : '—'} {outSymbol}{outFiat != null ? ` (${outFiat}) payout` : ' payout'} queued.</div>
              <div className="ams-hero-hash">{hashRef(booking.withdrawHash)}</div>
            </div>
              : <div className="ams-hero ams-stage ams-stage-live fx-in">
                <span className="ams-stage-ico"><Icon path={mdiCloudUpload} size={1.4}></Icon></span>
                <div className="ams-stage-title">Funds on their way</div>
                <div className="tiny dim" style={{ marginTop: 2 }}>Waiting for the destination network to confirm.</div>
                <div className="ams-hero-hash">{extId()}{booking.broadcastHash != null ? <a className="dl-open" href={'/transaction/' + booking.broadcastHash} target="_blank" rel="noreferrer"><Icon path={mdiOpenInNew} size={0.6}></Icon></a> : null}</div>
              </div>) : null}
      {status == 'expired' ? <div className="ams-hero ams-stage ams-stage-bad fx-in">
        <span className="ams-stage-ico"><Icon path={mdiAlertCircleOutline} size={1.4}></Icon></span>
        <div className="ams-stage-title">Booking expired</div>
        <div className="ams-stage-rows">
          <div className="dim tiny">recovery via operator repay only — open a support ticket and share:</div>
          <div className="ams-swapid copyable" title="Copy swap id" onClick={copySwapId}>{swapId} <Icon path={mdiContentCopy} size={0.62}></Icon></div>
        </div>
      </div> : null}
      {status == 'lost' ? <div className="ams-hero ams-stage ams-stage-bad fx-in">
        <span className="ams-stage-ico"><Icon path={mdiAlertCircleOutline} size={1.4}></Icon></span>
        <div className="ams-stage-title">Lost on-chain</div>
        <div className="ams-stage-rows">
          <div className="dim tiny">settlement failure — open a support ticket and share:</div>
          <div className="ams-swapid copyable" title="Copy swap id" onClick={copySwapId}>{swapId} <Icon path={mdiContentCopy} size={0.62}></Icon></div>
        </div>
      </div> : null}
    </div>
    {authError != null ? <div className="callout err fx-in" style={{ marginTop: 14 }}>
      <Icon path={mdiAlertCircleOutline} size={1}></Icon>
      <span>{authError}</span>
    </div> : null}
    <div className="ams-keyfoot">
      {context != null
        ? <button className="ams-keybtn" onClick={backupKeys}><span className="warn">Avoid the risk.</span> Save control keys</button>
        : <label className="ams-keybtn">
          <input type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={loadBackup} />
          Load control keys
        </label>}
      <a className="ams-support" href="https://discord.gg/tangentcash" target="_blank" rel="noreferrer"><img src="/social/discord.svg" width={13} height={13} />Community &amp; Support</a>
      <Link className="ams-back" to="/markets?view=router">New swap</Link>
    </div>
  </div></div>;
}

export const ssr: SsrPage = {
  async load(params) {
    Exchange.quiet = true;
    let target: { asset: string, amount: string, id: string | null } | null = null;
    const bookingParam = params.booking;
    if (bookingParam != null && bookingParam.length > 0) {
      try {
        const booking = Stream.decode(bookingParam);
        const asset = booking.readInteger(booking.readType() || Viewable.Invalid);
        const amount = booking.readDecimal(booking.readType() || Viewable.Invalid);
        if (asset != null && amount != null) {
          let id: string | null = null;
          try {
            if (!booking.isEof())
              id = booking.readString(booking.readType() || Viewable.Invalid);
          } catch {
            id = null;
          }
          target = { asset: new AssetId(asset.toHex()).id, amount: amount.toString(), id };
        }
      } catch { }
    }
    if (target != null) {
      const booking = await Exchange.swapsBooking(target.asset, target.amount, target.id).catch(() => null);
      Exchange.quiet = false;
      return { booking: booking ?? null, exchange: Exchange.snapshot() };
    }

    Exchange.quiet = false;
    return { booking: null, exchange: Exchange.snapshot() };
  },
  meta(_params, data) {
    const rawBooking = (data as { booking?: { asset?: string, outAsset?: string | null } } | null)?.booking;
    const title = rawBooking != null && typeof rawBooking.asset == 'string' && rawBooking.asset.length > 0
      ? `Swap ${symbolOf(assetIdOf(rawBooking.asset))} → ${rawBooking.outAsset != null && typeof rawBooking.outAsset == 'string' ? symbolOf(assetIdOf(rawBooking.outAsset)) : '?'}`
      : 'Swap Quote';
    return useSsrPageMeta({ title, description: 'A cross-chain swap quote on the Tangent decentralized exchange.', canonical: null, robots: 'noindex,nofollow' });
  }
};
