import { Box, Button, Dialog, Flex, SegmentedControl, Select, Spinner, Text, TextField, Tooltip } from "@radix-ui/themes";
import { mdiBankOutline, mdiChartTimelineVariant, mdiChevronDown, mdiLockOutline, mdiListBoxOutline, mdiPlus, mdiRefresh, mdiSwapVertical, mdiWalletOutline, mdiArrowRight } from "@mdi/js";
import { AssetId, ByteUtil, Chain } from "tangentsdk/algorithm";
import { UiUtil } from 'tangentsdk/ui';
import { Whitelist } from 'tangentsdk/whitelist';
import { Assetlist } from 'tangentsdk/assetlist';
import { TextUtil } from 'tangentsdk/text';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Exchange, Balance, Order, Pool, Cursor, AggregatedPair, OrderSide, RouterPath, PolyAsset, PseudoDelegatedPool, DelegatedPool, ExchangeField, toFancyMoney, toFancyAssetSymbol, toFancyMoneyChain } from "../../core/exchange";
import { useEffectAsync, useDebouncedEventTick } from "../../core/react";
import { AppData, usePageTitle, useSsrPageMeta, type SsrPage } from "../../core/app";
import { mdiMagnify } from "@mdi/js";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BookingUI } from "./swap";
import { ViewLinks } from "../../components/view-links";
import { AppStorage, StorageField } from "../../core/storage";
import { AlertBox, AlertType } from "../../components/alert";
import { AssetImage } from "../../components/asset-image";
import { AssetName } from "../../components/asset-name";
import { Builder, PerformerButton } from "./../../components/exchange/performer";
import { DelegatedPoolView, PoolView, PseudoDelegatedPoolView } from "../../components/exchange/pool";
import { assetHandleParam, parseAssetRef, assetHandleToString } from "../../core/utils";
import BigNumber from "bignumber.js";
import OrderView from "../../components/exchange/order";
import InfiniteScroll from "react-infinite-scroll-component";
import AssetSelector from "../../components/exchange/selector";
import WalletHead from "../../components/wallet-head";
import Icon from "../../components/icon";

function marketsTitle(tab: 'trade' | 'swap' | 'earn' | 'wallet', viewer: string, historic: string | null, pair: { primary: AssetId | null, secondary: AssetId | null } | null, baseAddress: string | null): string {
  if (tab == 'swap')
    return pair?.primary != null ? 'Swap ' + UiUtil.toAssetSymbol(pair.primary) + ' → ' + (pair.secondary != null ? UiUtil.toAssetSymbol(pair.secondary) : '?') : 'DEX Markets — All Trading Pairs';
  if (tab == 'earn')
    return viewer == 'pools' ? 'Liquidity pools' : 'Delegated liquidity';
  if (tab == 'wallet')
    return (historic != null ? (historic == 'orders' ? 'Order history' : historic == 'pools' ? 'Pool history' : 'Vault history') : 'Balance') + (baseAddress != null ? ' of ' + UiUtil.toAddress(baseAddress, 12) : '');
  return 'DEX Markets — All Trading Pairs';
}

type SwapState = {
  amountIn: string,
  amountOut: string,
  slippage: string
};

type MockPairEntry = {
  pair: AggregatedPair
};

type CachedBalance = Balance & {
  cached: boolean
};

let swapPathTimeoutId: number | null = null;
let toAssetSymbol = (asset: AssetId): string => asset.chain == Chain.policy.TOKEN_NAME && asset.token ? (asset.token || '') : ((asset.token || '') + (asset.chain || ''));
let processMarketPairs = (data: AggregatedPair[]) => (data || []).map((x) => ({
  pair: x,
  whitelisted: !!Whitelist.contractAddressOf(x.primaryAsset) && !!Whitelist.contractAddressOf(x.secondaryAsset),
  cached: false
}));
let toEquityAssets = (assets: Balance[], todayProfits: boolean) => {
  return (): (Balance & { type: 'std' | 'wrapped' | 'unwrapped', value: BigNumber, equity: { current: BigNumber | null, previous: BigNumber | null } })[] => {
    const list = assets.map((v: Balance) => {
      const price = Exchange.priceOf(v.asset);
      const value = v.available.plus(v.unavailable);
      const previousEquity = todayProfits ? (price.open ? new BigNumber(price.open.multipliedBy(value).toFixed(2)) : null) : (v.price ? new BigNumber(v.price.multipliedBy(value).toFixed(2)) : null);
      const currentEquity = price.close ? new BigNumber(price.close.multipliedBy(value).toFixed(2)) : null;
      return {
        asset: v.asset as AssetId,
        poly: v.poly,
        type: (v.poly ? (v.asset.token != null && v.asset.chain == new AssetId().chain ? 'wrapped' : 'unwrapped') : 'std') as 'std' | 'wrapped' | 'unwrapped',
        unavailable: v.unavailable as BigNumber,
        available: v.available as BigNumber,
        price: v.price as BigNumber,
        value: value,
        equity: { previous: previousEquity, current: currentEquity }
      };
    }).sort((a, b) => (b.equity.current || new BigNumber(0)).minus(a.equity.current || 0).toNumber());
    return list.sort((a, b) => Number(b.poly) - Number(a.poly));
  };
};
let approxEq = (a: BigNumber, b: BigNumber) => a.lte(b.multipliedBy(1.005)) && a.gte(b.multipliedBy(0.995));
type MarketView = 'pairs' | 'router' | 'atomic-router' | 'pools' | 'delegated-pools' | 'wallet';
type MarketSwapQuery = { amountIn: string, slippage: string };
let toSlippageUiValue = (value: string | null): string | null => {
  if (value == null || !/^\d*\.?\d+$/.test(value))
    return null;
  const fraction = new BigNumber(value);
  if (!fraction.isFinite() || fraction.lt(0) || fraction.gt(1))
    return null;
  return fraction.multipliedBy(100).toFixed(2) + '%';
};
let fromSlippageUiValue = (value: string | null | undefined): string | null => {
  const fraction = TextUtil.toNumericValueOrPercent(value || '').relative;
  return fraction != null && fraction.isFinite() && fraction.gte(0) && fraction.lte(1) && !fraction.eq(0.01) ? fraction.toFixed() : null;
};
let toAmountQueryValue = (value: string | null | undefined): string | null => {
  if (value == null || value.length == 0 || value.indexOf('%') != -1)
    return null;
  const amount = new BigNumber(value);
  return amount.isFinite() && amount.gt(0) ? amount.toFixed() : null;
};

function loadMockPairs(): MockPairEntry[] {
  const stored = AppStorage.get(ExchangeField.PortfolioMockPairs);
  if (!Array.isArray(stored))
    return [];

  const number = (value: string | null) => value != null ? new BigNumber(value) : null;
  const result: MockPairEntry[] = [];
  const seen = new Set<string>();
  for (const entry of stored) {
    try {
      const primaryAsset = new AssetId(entry.pair.primaryAsset);
      const secondaryAsset = new AssetId(entry.pair.secondaryAsset);
      const key = primaryAsset.id + ':' + secondaryAsset.id;
      if (seen.has(key))
        continue;
      seen.add(key);
      result.push({
        pair: {
          id: new BigNumber(entry.pair.id),
          primaryAsset: primaryAsset,
          secondaryAsset: secondaryAsset,
          secondaryBase: entry.pair.secondaryBase || null,
          launchTime: entry.pair.launchTime,
          poolFeeRate: number(entry.pair.poolFeeRate),
          price: {
            orderLiquidity: number(entry.pair.price.orderLiquidity),
            poolLiquidity: number(entry.pair.price.poolLiquidity),
            totalLiquidity: number(entry.pair.price.totalLiquidity),
            orderVolume: number(entry.pair.price.orderVolume),
            poolVolume: number(entry.pair.price.poolVolume),
            totalVolume: number(entry.pair.price.totalVolume),
            open: number(entry.pair.price.open),
            low: number(entry.pair.price.low),
            high: number(entry.pair.price.high),
            close: number(entry.pair.price.close)
          }
        }
      });
    } catch { }
  }
  return result;
}
function persistMockPairs(entries: MockPairEntry[]): void {
  AppStorage.set(ExchangeField.PortfolioMockPairs, entries.map((entry) => ({
    pair: {
      id: entry.pair.id.toString(),
      primaryAsset: entry.pair.primaryAsset.id,
      secondaryAsset: entry.pair.secondaryAsset.id,
      secondaryBase: entry.pair.secondaryBase,
      launchTime: entry.pair.launchTime,
      poolFeeRate: entry.pair.poolFeeRate?.toString() || null,
      price: {
        orderLiquidity: entry.pair.price.orderLiquidity?.toString() || null,
        poolLiquidity: entry.pair.price.poolLiquidity?.toString() || null,
        totalLiquidity: entry.pair.price.totalLiquidity?.toString() || null,
        orderVolume: entry.pair.price.orderVolume?.toString() || null,
        poolVolume: entry.pair.price.poolVolume?.toString() || null,
        totalVolume: entry.pair.price.totalVolume?.toString() || null,
        open: entry.pair.price.open?.toString() || null,
        low: entry.pair.price.low?.toString() || null,
        high: entry.pair.price.high?.toString() || null,
        close: entry.pair.price.close?.toString() || null
      }
    }
  })));
}
function RepayableBalanceView(props: { item: Balance & { type: 'std' | 'wrapped' | 'unwrapped', equity: { current: BigNumber | null, previous: BigNumber | null } }, onPay?: (asset: AssetId) => void }) {
  const item = props.item;
  const wrapping = item.type == 'unwrapped';
  const baseEquity = item.equity.current || item.equity.previous || new BigNumber(0);
  const previousEquity = item.equity.previous ? item.equity.previous : baseEquity;
  const currentEquity = item.equity.current ? item.equity.current : baseEquity;
  const [loading, setLoading] = useState(false);
  const [assets, setAssets] = useState<PolyAsset[] | null>(null);
  const [asset, setAsset] = useState<PolyAsset | null>(null);
  const [amount, setAmount] = useState<string>('');
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const assetPayload = useMemo((): {
    repaymentAssetHash: string,
    paymentAssetHash: string,
    pays: string
  } | null => {
    if (!asset || asset.chain == item.asset.chain || asset.token != item.asset.token)
      return null;

    const valueQuantity = TextUtil.toNumericValueOrPercent(amount.trim());
    if (!valueQuantity.value.gt(0))
      return null;

    const value = valueQuantity.relative ? item.available.multipliedBy(valueQuantity.relative) : valueQuantity.value;
    if (!value.gt(0) || value.gt(item.available) || value.gt(asset.liquidity || new BigNumber(0)))
      return null;

    return {
      repaymentAssetHash: asset.id,
      paymentAssetHash: item.asset.id,
      pays: value.toString()
    }
  }, [asset, amount]);
  useEffectAsync(async () => {
    if (!loading && !assets) {
      setLoading(true);
      try {
        const chain = new AssetId().chain;
        const assets = await Exchange.marketAssets(item.asset, true);
        setAssets(assets.filter((v) => wrapping ? v.chain == chain : v.chain != chain));
      } catch {
        setAssets([]);
      }
      setLoading(false);
    }
  }, [assets, loading]);
  const holding = item.available.plus(item.unavailable);
  const max = BigNumber.min(item.available, asset?.liquidity || item.available);
  return (
    <>
      <button type="button" className="asset-row balance-row clickable fx-in" onClick={() => setDetails(true)}>
        <AssetImage asset={item.asset} size="3" iconSize="42px"></AssetImage>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="name-usd">
            <AssetName asset={item.asset} size="3" style={{ lineHeight: '24px' }}></AssetName>
            <div className={ 'usd' + (item.equity.current == null ? ' na' : '') } style={{ lineHeight: '24px', flex: 'none' }}>{ toFancyMoney(Exchange.equityAsset, item.equity.current) }</div>
          </div>
          <div className="amt-line mono tiny dim" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', columnGap: 4, rowGap: 0, flexWrap: 'wrap' }}>
              { item.unavailable.gt(0) && <Tooltip content={<>{ 'Currently locked: ' + toFancyMoney(item.asset, item.unavailable) }<br />{ 'Available: ' + toFancyMoney(item.asset, item.available) }</>}><span className="lock"><Icon path={mdiLockOutline} size={0.55}></Icon></span></Tooltip> }
              <span>{ toFancyMoney(null, item.available.plus(item.unavailable)) }</span>
              <span style={{ color: previousEquity.gt(currentEquity) ? 'var(--down)' : (previousEquity.eq(currentEquity) ? 'var(--text-3)' : 'var(--lime)') }}>{ UiUtil.toPercentageDelta(previousEquity, currentEquity) }</span>
            </div>
          </div>
        </div>
      </button>
      <BalanceDetailsDialog item={item} open={details} onOpenChange={setDetails} onPay={props.onPay} extra={
        <button className="settled-toggle" onClick={() => { setDetails(false); setOpen(true); }}>{ wrapping ? 'Wrap' : 'Unwrap' }</button>
      }></BalanceDetailsDialog>
      <Dialog.Root open={open} onOpenChange={(value) => { setOpen(value); if (!value) { setAmount(''); } }}>
        <Dialog.Content className="sheet-content" maxWidth="560px">
          <Dialog.Title>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <AssetImage asset={item.asset} size="3" iconSize="42px"></AssetImage>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 750, fontSize: 16 }}>{ Assetlist.toName(item.asset, false, true) }</div>
                <div className="tiny dim">{ wrapping ? 'Native asset — wrap it 1:1 into the unified token to trade on the market.' : 'Synthetic asset — redeem it 1:1 for the native token.' }</div>
              </div>
            </div>
          </Dialog.Title>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 18 }}>
            <Select.Root value={asset?.id} onValueChange={(value) => setAsset(assets?.find(x => x.id == value) || null)}>
              <Select.Trigger variant="surface" placeholder={ wrapping ? 'Wrap into' : 'Receive on' } className="token-select dot" style={{ width: '100%', justifyContent: 'space-between' }}>
              </Select.Trigger>
              <Select.Content variant="soft">
                <Select.Group>
                  {
                    assets && assets.map((option) =>
                      <Select.Item key={option.id + '_select'} value={option.id}>
                        <Flex align="center" gap="1">
                          <AssetImage asset={AssetId.fromHandle(option.chain || '')} size="1" iconSize="16px"></AssetImage>
                          <AssetName asset={option} symbol={true} badgeOffset={3} size="3"></AssetName>
                        </Flex>
                      </Select.Item>
                    )
                  }
                </Select.Group>
              </Select.Content>
            </Select.Root>
            <TextField.Root placeholder={ `≤ ${toFancyMoney(item.asset, max)} or %` } size="3" value={amount} onChange={(e) => setAmount(TextUtil.toValue(amount, e.target.value))}></TextField.Root>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="tiny dim mono">Holding { toFancyMoney(item.asset, holding) }{ asset ? ' · limit ' + toFancyMoney(item.asset, max) : '' }</span>
              <span className="lime-link" onClick={() => setAmount(max.gt(0) ? max.toFixed() : '')}>Max</span>
            </div>
          </div>
          <PerformerButton name={ (wrapping ? 'Wrap ' : 'Unwrap ') + (asset ? toFancyAssetSymbol(asset) : 'asset') } className="btn-brand" style={{ width: '100%', marginTop: 16 }} title={ wrapping ? (asset ? 'Wrap into ' + Assetlist.toName(asset) : 'Wrap into unified asset') : 'Receive on ' + Assetlist.toName(AssetId.fromHandle(asset?.chain || '')) } description={ wrapping ? 'Selected token will be locked 1:1 into the unified asset of the chosen market' : "Smart contract will re-pay you back the 1:1 value of selected token after this action" } disabled={!assetPayload} onBuild={async () => {
            if (!assetPayload)
              return null;
            return wrapping ? Builder.payUnifiedAsset({
              pays: { [assetPayload.paymentAssetHash]: assetPayload.pays },
                            primaryAssetHash: AssetId.fromHandle(item.asset.chain || '').id,
              secondaryAssetHash: assetPayload.repaymentAssetHash
            }) : Builder.repayAsset(assetPayload);
          }}></PerformerButton>
        </Dialog.Content>
      </Dialog.Root>
    </>
  )
}
function BalanceDetailsDialog(props: {
  item: Balance & { equity: { current: BigNumber | null, previous: BigNumber | null } },
  open: boolean,
  onOpenChange: (open: boolean) => any,
  extra?: ReactNode,
  onPay?: (asset: AssetId) => void
}) {
  const item = props.item;
  const navigate = useNavigate();
  const total = item.available.plus(item.unavailable);
  const previousEquity = item.equity.previous ? item.equity.previous : (item.equity.current || new BigNumber(0));
  const currentEquity = item.equity.current ? item.equity.current : (item.equity.previous || new BigNumber(0));
  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Content className="sheet-content" maxWidth="420px">
        <Flex align="center" gap="3" mb="4">
          <AssetImage asset={item.asset} size="3" iconSize="48px"></AssetImage>
          <div style={{ flex: 1, minWidth: 0 }}>
            <AssetName asset={item.asset} size="4"></AssetName>
            <div className="tiny dim">{ item.asset.token ? item.asset.chain + ' token' : (item.asset.chain == new AssetId().chain ? 'Network token' : 'Native ' + item.asset.chain + ' asset') }</div>
          </div>
          <div style={{ textAlign: 'right', flex: 'none' }}>
            <div style={{ fontWeight: 750 }}>{ toFancyMoney(Exchange.equityAsset, item.equity.current) }</div>
            <div style={{ color: previousEquity.gt(currentEquity) ? 'var(--down)' : (previousEquity.eq(currentEquity) ? 'var(--text-3)' : 'var(--lime)') }} className="tiny">{ UiUtil.toPercentageDelta(previousEquity, currentEquity) }</div>
          </div>
        </Flex>
        <div className="dl">
          <div className="dl-row"><span className="dl-k">Total balance</span><span className="dl-v num">{ toFancyMoney(null, total) }</span></div>
          <div className="dl-row"><span className="dl-k">Locked in orders and positions</span><span className="dl-v num">{ toFancyMoney(null, item.unavailable) }</span></div>
          <div className="dl-row"><span className="dl-k">Available to spend</span><span className="dl-v num">{ toFancyMoney(null, item.available) }</span></div>
          {
            props.extra != null &&
            <div className="dl-row"><span className="dl-k">Unified liquidity</span><span className="dl-v">{ props.extra }</span></div>
          }
        </div>
        <Flex gap="2" mt="5">
          <Button className="btn-brand" size="3" style={{ flex: 1 }} onClick={() => { props.onOpenChange(false); navigate('/receive?asset=' + encodeURIComponent(item.asset.id)); }}>Receive</Button>
          <Button variant="surface" size="3" style={{ flex: 1 }} onClick={() => { props.onOpenChange(false); props.onPay?.(item.asset); }}>Send</Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
function StandardBalanceView(props: { item: Balance & { equity: { current: BigNumber | null, previous: BigNumber | null } }, onPay?: (asset: AssetId) => void }) {
  const item = props.item;
  const [details, setDetails] = useState(false);
  const baseEquity = item.equity.current || item.equity.previous || new BigNumber(0);
  const previousEquity = item.equity.previous ? item.equity.previous : baseEquity;
  const currentEquity = item.equity.current ? item.equity.current : baseEquity;
  return (
    <>
      <button type="button" className="asset-row balance-row clickable fx-in" onClick={() => setDetails(true)}>
        <AssetImage asset={item.asset} size="3" iconSize="42px"></AssetImage>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="name-usd">
            <AssetName asset={item.asset} size="3" style={{ lineHeight: '24px' }}></AssetName>
            <div className={ 'usd' + (item.equity.current == null ? ' na' : '') } style={{ lineHeight: '24px', flex: 'none' }}>{ toFancyMoney(Exchange.equityAsset, item.equity.current) }</div>
          </div>
          <div className="amt-line mono tiny dim" style={{ display: 'flex', alignItems: 'center', columnGap: 4, rowGap: 0, flexWrap: 'wrap' }}>
            { item.unavailable.gt(0) && <Tooltip content={<>{ 'Currently locked: ' + toFancyMoney(item.asset, item.unavailable) }<br />{ 'Available: ' + toFancyMoney(item.asset, item.available) }</>}><span className="lock"><Icon path={mdiLockOutline} size={0.55}></Icon></span></Tooltip> }
            <span>{ toFancyMoney(null, item.available.plus(item.unavailable)) }</span>
            <span style={{ color: previousEquity.gt(currentEquity) ? 'var(--down)' : (previousEquity.eq(currentEquity) ? 'var(--text-3)' : 'var(--lime)') }}>{ UiUtil.toPercentageDelta(previousEquity, currentEquity) }</span>
          </div>
        </div>
      </button>
      <BalanceDetailsDialog item={item} open={details} onOpenChange={setDetails} onPay={props.onPay}></BalanceDetailsDialog>
    </>
  )
}
function SkeletonRows(props: { count?: number }) {
  const widths: [number, string][] = [[88, '60%'], [70, '45%'], [80, '55%'], [64, '38%']];
  return <>
    {
      Array.from({ length: props.count ?? 16 }, (_, index) => {
        const [name, line] = widths[index % widths.length];
        return <div className="pair-row" key={index}><span className="skel" style={{ width: 42, height: 42, borderRadius: '50%' }}></span><div style={{ flex: 1 }}><span className="skel" style={{ width: name, height: 14, display: 'inline-block' }}></span><span className="skel skel-line" style={{ width: line }}></span></div><span className="skel" style={{ width: 92, height: 16 }}></span></div>;
      })
    }
  </>;
}

function WalletNavigator(props: {
  address: string | null,
  readOnly: boolean,
  todayProfits: boolean,
  initialAssets?: CachedBalance[] | null,
  onTodayProfitsChange: (value: boolean) => any,
  onAssetsChange?: (value: CachedBalance[] | ((prev: CachedBalance[]) => CachedBalance[])) => any
  onBalancesSettled?: () => any
  onSync?: () => any
}) {
  const priceTick = useDebouncedEventTick('update:trade');
  const seededAssets = useRef<boolean>(props.initialAssets != null);
  const lastAddress = useRef<string | null>(null);
  const spinStart = useRef<number>(0);
  const spinTimeout = useRef<number | undefined>(undefined);
  const [assets, setAssets] = useState<CachedBalance[]>((props.initialAssets ?? []).map((x) => ({ ...x, cached: false })));
  const [loading, setLoading] = useState<boolean>(false);
  const [sync, setSync] = useState(0);
  const beginSpin = () => {
    clearTimeout(spinTimeout.current);
    spinStart.current = Date.now();
    setLoading(true);
  };
  const endSpin = () => {
    const period = 900;
    const elapsed = Date.now() - spinStart.current;
    const delay = Math.ceil(elapsed / period) * period - elapsed;
    clearTimeout(spinTimeout.current);
    spinTimeout.current = window.setTimeout(() => {
      spinTimeout.current = undefined;
      setLoading(false);
    }, delay);
  };
  const equityAssets = useMemo(toEquityAssets(assets, props.todayProfits), [assets, props.todayProfits, sync, priceTick]);
  const equity = useMemo((): { previous: BigNumber, current: BigNumber } => {
    return {
      previous: equityAssets.reduce((a, b) => a.plus(b.equity.previous || b.equity.current || new BigNumber(0)), new BigNumber(0)),
      current: equityAssets.reduce((a, b) => a.plus(b.equity.current || b.equity.previous || new BigNumber(0)), new BigNumber(0))
    }
  }, [equityAssets]);
  useEffectAsync(async () => {
    const address = props.address;
    if (seededAssets.current && props.initialAssets != null) {
      seededAssets.current = false;
      lastAddress.current = address;
      if (address != null && props.onAssetsChange)
        props.onAssetsChange(assets);
      props.onBalancesSettled?.();
      return;
    }
    if (sync > 0 && lastAddress.current == address) {
      if (props.onAssetsChange)
        props.onAssetsChange([...assets]);
      return;
    }

    const addressChanged = lastAddress.current != address;
    lastAddress.current = address;
    if (address) {
      beginSpin();
      if (addressChanged) {
        setAssets([]);
        if (props.onAssetsChange)
          props.onAssetsChange([]);
      }
      try {
        const process = (data: Balance[]) => (data || []).map((x) => ({ ...x, cached: false }));
        const result = await Exchange.accountBalances({ address, resync: sync == -1 }, (cache) => {
          if (lastAddress.current != address)
            return;
          setAssets(prev => prev.length > 0 ? prev : process(cache));
          if (props.onAssetsChange)
            props.onAssetsChange(prev => prev.length > 0 ? prev : process(cache));
        });
        if (result != null && lastAddress.current == address) {
          setAssets(process(result));
          if (props.onAssetsChange)
            props.onAssetsChange(process(result));
        }
      } catch { }
      if (lastAddress.current == address)
        endSpin();
    } else {
      setAssets([]);
      if (props.onAssetsChange)
        props.onAssetsChange([]);
    }
    if (lastAddress.current == address)
      props.onBalancesSettled?.();
    setSync(new Date().getTime());
  }, [props.address, sync]);
  useEffect(() => {
    const refetchEquity = () => setSync(0);
    window.addEventListener('exchange:ready', refetchEquity);
    clearTimeout(spinTimeout.current);
    return () => window.removeEventListener('exchange:ready', refetchEquity);
  }, []);
  
  return (
    <Box>
      <Tooltip content="Refresh">
        <button className="hero-num hero-refresh" aria-label="Refresh" disabled={loading} onClick={() => {
          setSync(-1);
          if (props.onSync)
            props.onSync();
        }}>
          {
            loading && !assets.length ?
            <span className="skel" style={{ display: 'inline-block', width: 220, height: 42, verticalAlign: 'middle' }}></span> :
            toFancyMoney(Exchange.equityAsset, equity.current)
          }
          <span className={'hero-refresh-mark' + (loading ? ' spin' : '')}><Icon path={mdiRefresh} size="1em"></Icon></span>
        </button>
      </Tooltip>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', margin: '6px 0 12px', padding: '0 2px' }}>
        <button className="page-sub hero-sub-btn" onClick={() => props.onTodayProfitsChange(!props.todayProfits)}>{ toFancyMoney(Exchange.equityAsset, equity.current.minus(equity.previous), true) } ({ UiUtil.toPercentageDelta(equity.previous, equity.current) }) { props.todayProfits ? 'today' : 'total' } · in { Exchange.equityAsset.chain || '?' }</button>
      </div>
    </Box>
  )
}
function WalletAssets(props: {
  assets: CachedBalance[],
  verifiedOnly: boolean,
  todayProfits: boolean,
  readOnly: boolean,
  onPay?: (asset: AssetId) => void
}) {
  const navigate = useNavigate();
  const priceTick = useDebouncedEventTick('update:trade');
  const visibleAssets = useMemo(() => props.verifiedOnly ? props.assets.filter((x) => {
    const contractAddress = Whitelist.contractAddressOf(x.asset);
    return !!contractAddress && !Whitelist.fake(x.asset, contractAddress);
  }) : props.assets, [props.assets, props.verifiedOnly]);
  const equityAssets = useMemo(toEquityAssets(visibleAssets, props.todayProfits), [visibleAssets, props.todayProfits, priceTick]);
  return (
    <Box mb="6">
      <div className="card-head" style={{ margin: `4px 2px 10px` }}>
        <div className="card-title">All assets</div>
        <Tooltip content="Receive from another network">
          <button className="settled-toggle" onClick={() => navigate('/receive')}>Receive</button>
        </Tooltip>
      </div>
      {
        equityAssets.map((item) =>
          <div className="asset-card fx-in" key={item.asset.id}>
            { item.type == 'std' ? <StandardBalanceView item={item} onPay={props.onPay}></StandardBalanceView> : <RepayableBalanceView item={item} onPay={props.onPay}></RepayableBalanceView> }
          </div>
        )
      }
      {
        props.verifiedOnly && props.assets.length > 0 && !visibleAssets.length &&
        <div className="card fx-in">
          <div className="empty">
            <div className="art"><Icon path={mdiBankOutline} size={1.4}></Icon></div>
            <h4>Assets hidden</h4>
            <p>Only verified assets are shown. Turn the filter off in the wallet menu to see the rest.</p>
          </div>
        </div>
      }
      {
        visibleAssets.length > 0 && !equityAssets.length &&
        <div className="card fx-in">
          <div className="empty">
            <div className="art"><Icon path={mdiBankOutline} size={1.4}></Icon></div>
            <h4>No non-zero assets</h4>
            <p>Any non-zero assets will show up here.</p>
          </div>
        </div>
      }
    </Box>
  )
}
function MarketRouter(props: {
  assets: CachedBalance[],
  pair: { primary: AssetId | null, secondary: AssetId | null }
  setPair: (p: { primary: AssetId | null, secondary: AssetId | null }) => any
  onPair?: (pair: { primary: AssetId | null, secondary: AssetId | null }) => void
  refreshKey?: number
  onAtomic?: () => any
  initialAmountIn?: string | null
  initialSlippage?: string | null
  pairFromUrl?: boolean
  onSwapChange?: (swap: MarketSwapQuery) => void
}) {
  const assets = props.assets;
  const superMobile = typeof document != 'undefined' && document.body.clientWidth <= 400;
  const [polyAssets, setPolyAssets] = useState<PolyAsset[]>([]);
  const [secondaryPoly, setSecondaryPoly] = useState<PolyAsset[] | null>(null);
  const [state, setState] = useState<SwapState>({ amountIn: '', amountOut: '', slippage: '1.00%' });
  const [bestPaths, setBestPaths] = useState<RouterPath[] | null>(null);
  const [convervative, setConservative] = useState(false);
  const [loadingPoly, setLoadingPoly] = useState<boolean>(false);
  const [loadingPath, setLoadingPath] = useState<boolean>(false);
  const wrapAction = useMemo((): { direction: 'wrap' | 'unwrap', unified: AssetId, native: AssetId, from: AssetId, to: AssetId, liquidity: BigNumber | null } | null => {
    const primary = props.pair.primary, secondary = props.pair.secondary;
    if (!primary || !secondary || primary.id == secondary.id || !primary.token || primary.token != secondary.token)
      return null;
    const unifiedChain = new AssetId().chain;
    const primaryUnified = primary.chain == unifiedChain;
    if (primaryUnified == (secondary.chain == unifiedChain))
      return null;
    const unified = primaryUnified ? primary : secondary;
    const native = primaryUnified ? secondary : primary;
    const match = polyAssets.find((v) => v.id == secondary.id || (v.chain == secondary.chain && v.token == secondary.token));
    if (!match)
      return null;
    return { direction: primaryUnified ? 'unwrap' : 'wrap', unified, native, from: primary, to: secondary, liquidity: match.liquidity ? new BigNumber(match.liquidity) : null };
  }, [props.pair.primary, props.pair.secondary, polyAssets]);
  const swapUnwrap = useMemo((): { unified: AssetId, native: AssetId, liquidity: BigNumber | null } | null => {
    const secondary = props.pair.secondary;
    if (!secondary || !secondary.token || !secondaryPoly)
      return null;
    const unifiedChain = new AssetId().chain;
    if (secondary.chain == unifiedChain)
      return null;
    const entry = secondaryPoly.find((v) => v.chain == unifiedChain && v.token == secondary.token);
    if (!entry)
      return null;
    const variant = secondaryPoly.find((v) => v.id == secondary.id);
    return { unified: new AssetId(entry.id), native: secondary, liquidity: variant?.liquidity ? new BigNumber(variant.liquidity) : null };
  }, [props.pair.secondary, secondaryPoly]);
  useEffectAsync(async () => {
    const secondary = props.pair.secondary;
    if (!secondary || !secondary.token || secondary.chain == new AssetId().chain) {
      setSecondaryPoly(null);
      return;
    }
    try {
      setSecondaryPoly(await Exchange.marketAssets(secondary, true));
    } catch {
      setSecondaryPoly(null);
    }
  }, [props.pair.secondary?.id, props.refreshKey]);
  const assetsIn = useMemo((): Balance[] => assets.filter((v) => wrapAction ? v.asset.id == props.pair.primary?.id : (v.asset.id == props.pair.primary?.id || polyAssets.findIndex((i) => i.id == v.asset.id) != -1)), [props.pair.primary, assets, polyAssets, wrapAction]);
  const payableBalances = useMemo((): Balance[] => assets.filter((v) => v.available.gt(0)), [assets]);
  const swapInfo = useMemo((): { balanceIn: BigNumber, balanceOut: BigNumber, amountIn: BigNumber, amountOut: BigNumber, priceIn: BigNumber | null, priceOut: BigNumber | null, valuationIn: BigNumber | null, valuationOut: BigNumber | null, slippage: BigNumber } => {
    const assetIn = assetsIn.reduce((a, b) => a.plus(b.available), new BigNumber(0));
    const assetOut = props.pair.secondary ? assets.find((x) => x.asset.id == props.pair.secondary?.id) : null;
    const finalAmountIn = TextUtil.toNumericValueOrPercent(state.amountIn);
    const finalAmountOut = TextUtil.toNumericValue(state.amountOut);
    const priceIn = props.pair.primary ? Exchange.priceOf(props.pair.primary).close : null;
    const priceOut = props.pair.secondary ? Exchange.priceOf(props.pair.secondary).close : null;
    const amountIn = finalAmountIn.relative?.gt(0) ? finalAmountIn.relative.multipliedBy(assetIn) : (finalAmountIn.absolute?.gt(0) ? finalAmountIn.absolute : new BigNumber(0));
    const amountOut = finalAmountOut.gt(0) ? finalAmountOut : new BigNumber(0);
    const slippage = TextUtil.toNumericValueOrPercent(state.slippage);
    return {
      balanceIn: assetIn,
      balanceOut: assetOut?.available || new BigNumber(0),
      amountIn: amountIn,
      amountOut: amountOut,
      priceIn: priceIn,
      priceOut: priceOut,
      valuationIn: priceIn?.multipliedBy(amountIn) || null,
      valuationOut: priceOut?.multipliedBy(amountOut) || null,
      slippage: BigNumber.min(1, BigNumber.max(0, slippage.relative || new BigNumber(0)))
    }
  }, [state, assets, assetsIn, props.pair]);
  const wrapPayload = useMemo((): string | null => {
    if (!wrapAction || !swapInfo.amountIn.gt(0) || swapInfo.amountIn.gt(swapInfo.balanceIn))
      return null;
    if (wrapAction.liquidity && swapInfo.amountIn.gt(wrapAction.liquidity))
      return null;
    return wrapAction.liquidity ? ByteUtil.bigNumberToString(BigNumber.min(swapInfo.amountIn, wrapAction.liquidity)) : swapInfo.amountIn.toString();
  }, [wrapAction, swapInfo.amountIn, swapInfo.balanceIn]);
  const effectiveMax = wrapAction?.liquidity && wrapAction.liquidity.lt(swapInfo.balanceIn) ? wrapAction.liquidity : swapInfo.balanceIn;
  const updateState = useCallback((change: (prev: SwapState) => SwapState) => {
    setState(prev => {
      const result = change(prev);
      AppStorage.set(ExchangeField.PortfolioRouter, {
        primary: props.pair.primary?.id || null,
        secondary: props.pair.secondary?.id || null,
        amountIn: result.amountIn,
        amountOut: result.amountOut,
        slippage: result.slippage
      })
      return result;
    });
  }, [props.pair]);
  const setAmount = useCallback((value: string) => {
    const amountIn = TextUtil.toNumericValueOrPercent(value); let amountOut = '';
    if (amountIn.relative) {
      const assetIn = props.pair.secondary ? assets.find((x) => x.asset.id == props.pair.secondary?.id) : null;
      amountIn.absolute = amountIn.relative.multipliedBy(assetIn?.available || new BigNumber(0));
    }
    if (amountIn.absolute && amountIn.absolute.gte(0) && amountIn.absolute.isFinite()) {
      const priceIn = props.pair.primary ? Exchange.priceOf(props.pair.primary).close : null;
      const priceOut = props.pair.secondary ? Exchange.priceOf(props.pair.secondary).close : null;
      if (priceIn?.gt(0) && priceOut?.gt(0)) {
        amountOut = ByteUtil.bigNumberToString(amountIn.absolute.dividedBy(priceOut.dividedBy(priceIn)));
      }
    }
    updateState(prev => ({ ...prev, amountIn: value, amountOut: amountOut }));
  }, [assets, props.pair]);
  useEffectAsync(async () => {
    if (!props.pair.primary) {
      setPolyAssets([]);
      return;
    }

    setLoadingPoly(true);
    try {
      setPolyAssets(await Exchange.marketAssets(props.pair.primary, true));
    } catch (exception) {
      AlertBox.open(AlertType.Error, 'Failed to fetch poly assets: ' + (exception as Error).message);
      setPolyAssets([]);
    }
    setLoadingPoly(false);
  }, [props.pair.primary, props.refreshKey]);
  useEffect(() => {
    props.onPair?.(props.pair);
  }, [props.pair]);
  useEffect(() => {
    if (swapPathTimeoutId != null) {
      clearTimeout(swapPathTimeoutId);
      setLoadingPath(false);
    }

    if (!wrapAction && props.pair.primary != null && props.pair.secondary != null && props.pair.secondary.id != props.pair.primary.id) {
      const balanceIn = assetsIn.reduce((a, b) => a.plus(b.available), new BigNumber(0));
      const finalAmountIn = TextUtil.toNumericValueOrPercent(state.amountIn);
      const amountIn = finalAmountIn.relative?.gt(0) ? finalAmountIn.relative.multipliedBy(balanceIn) : (finalAmountIn.absolute?.gt(0) ? finalAmountIn.absolute : new BigNumber(0));
      const slippage = BigNumber.min(1, BigNumber.max(0, TextUtil.toNumericValueOrPercent(state.slippage).relative || new BigNumber(0)))
      if (amountIn.lte(balanceIn) && amountIn.gt(0) && slippage.gte(0) && slippage.lte(1)) {
        setLoadingPath(true);
        swapPathTimeoutId = setTimeout(async () => {
          try {
            const paths = (await Exchange.marketPaths(props.pair.primary || new AssetId(), props.pair.secondary || new AssetId(), amountIn, slippage)).filter(x => x.length > 0);
            const best = paths.length > 0 ? paths[0] : [];
            setBestPaths(paths);
            if (best.length > 0) {
              updateState(prev => ({ ...prev, amountOut: ByteUtil.bigNumberToString(best[best.length - 1].output.max) }));
            }
          } catch (exception) {
            AlertBox.open(AlertType.Error, 'Failed to find best routes: ' + (exception as Error).message);
            setBestPaths([]);
          }
          setLoadingPath(false);
        }, 300) as any;
      } else {
        setBestPaths(null);
      }
    } else {
      setBestPaths(null);
    }
    
    return () => {
      if (swapPathTimeoutId != null)
        clearTimeout(swapPathTimeoutId);
    };
  }, [props.pair.secondary, props.pair.primary, state.amountIn, state.slippage, assetsIn, props.refreshKey, wrapAction]);
  useEffect(() => {
    const prev = AppStorage.get(ExchangeField.PortfolioRouter);
    if (props.initialAmountIn != null || props.initialSlippage != null) {
      setState({
        amountIn: props.initialAmountIn ?? (prev?.amountIn || ''),
        amountOut: '',
        slippage: props.initialSlippage ?? (prev?.slippage || '1.00%')
      });
    } else if (prev != null) {
      setState({
        amountIn: prev.amountIn || '',
        amountOut: prev.amountOut || '',
        slippage: prev.slippage || ''
      });
    }
    if (!props.pairFromUrl && prev != null) {
      props.setPair({
        primary: prev.primary ? new AssetId(prev.primary) : null,
        secondary: prev.secondary ? new AssetId(prev.secondary) : null,
      });
    }
  }, []);
  useEffect(() => {
    props.onSwapChange?.({ amountIn: state.amountIn, slippage: state.slippage });
  }, [state.amountIn, state.slippage]);
  useEffect(() => {
    setState(prev => {
      AppStorage.set(ExchangeField.PortfolioRouter, {
        primary: props.pair.primary?.id || null,
        secondary: props.pair.secondary?.id || null,
        amountIn: prev.amountIn,
        amountOut: prev.amountOut,
        slippage: prev.slippage
      })
      return prev;
    });
  }, [props.pair]);
  
  const slipNumeric = new BigNumber(state.slippage.replace('%', ''));
  return (
    <Box>
      <div className="card-head" style={{ margin: '4px 2px 10px' }}>
        <div className="card-title">Wallet router</div>
        {
          Exchange.amsContract() && props.onAtomic != null &&
          <button className="settled-toggle" style={{ color: 'var(--info)', background: 'none' }} onClick={props.onAtomic}>Swap without wallet</button>
        }
      </div>
      <div className="swap-box">
        <div className="swap-lab"><span>Pay · any token</span><span>Balance { toFancyMoney(props.pair.primary, swapInfo.balanceIn) }</span></div>
        <div className="swap-amt">
          <TextField.Root placeholder="0.0" type="text" value={state.amountIn} onChange={(e) => setAmount(e.target.value)} />
          <AssetSelector title="token" value={props.pair.primary} balances={payableBalances} onChange={(value) => props.setPair({ primary: value || null, secondary: props.pair.secondary })}>
            <button className={props.pair.primary ? 'token-select' : 'token-select dot'}>
              { props.pair.primary && <AssetImage asset={props.pair.primary} size="2" iconSize="26px"></AssetImage> }
              { props.pair.primary ? toFancyAssetSymbol(props.pair.primary) : 'Select' }
              <span>▾</span>
            </button>
          </AssetSelector>
        </div>
        <div className="pct-row">
          <button className={ 'pct' + (approxEq(swapInfo.amountIn, effectiveMax.multipliedBy(0.25)) ? ' hot' : '') } onClick={() => setAmount(ByteUtil.bigNumberToString(effectiveMax.multipliedBy(0.25)))}>25%</button>
          <button className={ 'pct' + (approxEq(swapInfo.amountIn, effectiveMax.multipliedBy(0.50)) ? ' hot' : '') } onClick={() => setAmount(ByteUtil.bigNumberToString(effectiveMax.multipliedBy(0.50)))}>50%</button>
          { !superMobile && <button className={ 'pct' + (approxEq(swapInfo.amountIn, effectiveMax.multipliedBy(0.75)) ? ' hot' : '') } onClick={() => setAmount(ByteUtil.bigNumberToString(effectiveMax.multipliedBy(0.75)))}>75%</button> }
          <button className={ 'pct' + (approxEq(swapInfo.amountIn, effectiveMax) ? ' hot' : '') } onClick={() => setAmount(ByteUtil.bigNumberToString(effectiveMax))}>Max</button>
        </div>
      </div>
      <div className="swap-arrow">
        <button disabled={loadingPath || loadingPoly} onClick={() => {
          updateState(prev => ({
            amountIn: prev.amountOut,
            amountOut: prev.amountIn,
            slippage: prev.slippage
          }));
          props.setPair({
            primary: props.pair.secondary,
            secondary: props.pair.primary
          });
        }} aria-label="flip"><Icon path={mdiSwapVertical} size={0.9}></Icon></button>
      </div>
      <div className="swap-box">
        <div className="swap-lab"><span>Receive · any token</span><span>{ toFancyMoney(Exchange.equityAsset, swapInfo.valuationOut) }</span></div>
        <div className="swap-amt">
          <TextField.Root placeholder="0.0" type="text" value={state.amountOut} readOnly aria-label="Estimated receive amount" />
          <AssetSelector title="token" value={props.pair.secondary} onChange={(value) => props.setPair({ primary: props.pair.primary, secondary: value || null })}>
            <button className={props.pair.secondary ? 'token-select' : 'token-select dot'}>
              { props.pair.secondary && <AssetImage asset={props.pair.secondary} size="2" iconSize="26px"></AssetImage> }
              { props.pair.secondary ? toFancyAssetSymbol(props.pair.secondary) : 'Select' }
              <span>▾</span>
            </button>
          </AssetSelector>
        </div>
        {
          bestPaths && bestPaths.length > 0 &&
          <div className={ 'tiny fx-in' + (bestPaths[0].some((leg) => leg.capped) ? ' warn' : ' dim') } style={{ marginTop: 10 }}>{ bestPaths[0].some((leg) => leg.capped) ? 'Only part of the amount is routable — this swap is all-or-none and cannot execute' : <>Routed across { bestPaths[0].length } book{ bestPaths[0].length > 1 ? 's' : '' }</> }</div>
        }
      </div>
      {
        !wrapAction && (
      <div className="field-lite field-lite-card">
        <div className="lab"><span>Max slippage</span><span style={{ color: 'var(--text-3)' }}>max value loss { state.slippage || '0%' }</span></div>
        <div className="val" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            <TextField.Root className="slip-field" placeholder="1.00" value={state.slippage.replace('%', '')} onChange={(e) => {
              const digits = e.target.value.replace(/[^0-9.]/g, '');
              updateState(prev => ({ ...prev, slippage: digits.length ? digits + '%' : '' }));
            }} />
            <span className="dim" style={{ fontWeight: 700, fontSize: 15 }}>%</span>
          </span>
          <span style={{ display: 'inline-flex', gap: 6 }}>
            <button className={ 'pct' + (slipNumeric.eq(0.1) ? ' hot' : '') } onClick={() => updateState(prev => ({ ...prev, slippage: '0.10%' }))}>0.10</button>
            <button className={ 'pct' + (slipNumeric.eq(0.5) ? ' hot' : '') } onClick={() => updateState(prev => ({ ...prev, slippage: '0.50%' }))}>0.50</button>
            <button className={ 'pct' + (slipNumeric.eq(1.0) ? ' hot' : '') } onClick={() => updateState(prev => ({ ...prev, slippage: '1.00%' }))}>1.00</button>
          </span>
        </div>
      </div>
      ) }
      {
        bestPaths?.map((path: RouterPath, pathIndex: number) => {
          const last = path[path.length - 1];
          const capped = path.some((leg) => leg.capped);
          const type = convervative ? 'min' : 'max';
          const amountIn = swapInfo.priceIn?.gt(0) && swapInfo.amountIn.gt(0) ? swapInfo.amountIn.multipliedBy(swapInfo.priceIn) : null;
          const amountOut = swapInfo.priceOut?.gt(0) && last.output[type].gt(0) ? last.output[type].multipliedBy(swapInfo.priceOut) : null;
          const repayStep = ((): BigNumber | null => {
            if (!swapUnwrap || path.length == 0)
              return null;
            const finalLeg = path[path.length - 1];
            const finalOut = finalLeg.side == OrderSide.Buy ? finalLeg.pair.primaryAsset?.hash : finalLeg.pair.secondaryAsset?.hash;
            if (!finalOut || finalOut.id != swapUnwrap.unified.id)
              return null;
            const value = swapUnwrap.liquidity && swapUnwrap.liquidity.lt(finalLeg.output.max) ? swapUnwrap.liquidity : finalLeg.output.max;
            return value.gt(0) ? value : null;
          })();
          return (
            <div key={'swap_path_' + pathIndex} className="card" style={{ marginTop: 14 }}>
              <div className="order-head">
                <span className={ 'tag' + (pathIndex == 0 ? ' day' : ' op') }>{ pathIndex == 0 ? 'Best' : (pathIndex == 1 ? '2nd' : (pathIndex == 2 ? '3rd' : ((pathIndex + 1) + 'th'))) } · { UiUtil.toCount('swap', path.length) }</span>
                <span style={{ display: 'inline-flex', gap: 6 }}>
                  <button className={ 'pct' + (!convervative ? ' hot' : '') } title="Quote from best fills" onClick={() => setConservative(false)}>Max</button>
                  <button className={ 'pct' + (convervative ? ' hot' : '') } title="Quote from worst fills" onClick={() => setConservative(true)}>Min</button>
                </span>
              </div>
              {
                capped &&
                <div className="callout err" style={{ margin: '8px 2px 0' }}>Cannot fill the full amount within slippage and available liquidity — the swap will not execute. Lower the amount or raise max slippage.</div>
              }
              <Box mt="2">
                {
                  path.map((swap, swapIndex: number) =>
                    <div className="q-row" key={'swap_path_' + pathIndex + '_' + swapIndex}>
                      <span className="k" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <AssetImage asset={swap.side == OrderSide.Buy ? swap.pair.secondaryAsset?.hash : swap.pair.primaryAsset?.hash} iconSize="18px"></AssetImage>
                        <Icon path={mdiArrowRight} size={0.55} style={{ color: 'var(--text-3)' }}></Icon>
                        <AssetImage asset={swap.side == OrderSide.Buy ? swap.pair.primaryAsset?.hash : swap.pair.secondaryAsset?.hash} iconSize="18px"></AssetImage>
                        { swap.side == OrderSide.Buy ? 'Buy' : 'Sell' }
                      </span>
                      <span className="v">{ toFancyMoneyChain(swap.side == OrderSide.Buy ? swap.pair.primaryAsset?.hash || null : swap.pair.secondaryAsset?.hash || null, swap.output[type]) }</span>
                    </div>)
                }
                {
                  repayStep != null && swapUnwrap != null &&
                  <div className="q-row">
                    <span className="k" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <AssetImage asset={swapUnwrap.unified} iconSize="18px"></AssetImage>
                      <Icon path={mdiArrowRight} size={0.55} style={{ color: 'var(--text-3)' }}></Icon>
                      <AssetImage asset={swapUnwrap.native} iconSize="18px"></AssetImage>
                      Unwrap
                    </span>
                    <span className="v">{ toFancyMoneyChain(swapUnwrap.native, repayStep) }</span>
                  </div>
                }
                <div className="q-row">
                  <span className="k">{ (amountOut || new BigNumber(0)).gte(amountIn || new BigNumber(0)) ? (convervative ? 'Min gain' : 'Gain') : (convervative ? 'Max loss' : 'Loss') }</span>
                  <span className="v" style={{ color: (amountOut || new BigNumber(0)).gte(amountIn || new BigNumber(0)) ? 'var(--lime)' : 'var(--down)' }}>{ amountIn && amountOut ? amountOut.minus(amountIn).dividedBy(amountIn).multipliedBy(100).toFixed(2) : '0.00' }%</span>
                </div>
              </Box>
              <PerformerButton disabled={ capped } name={ 'Swap ' + toFancyAssetSymbol(props.pair.primary || new AssetId()) + ' → ' + toFancyAssetSymbol(props.pair.secondary || new AssetId()) } className={ pathIndex == 0 ? 'btn-brand btn-cta' : undefined } title={ pathIndex == 0 ? 'Review swap' : 'Execute'} description={`Swap involves paying ${UiUtil.toAssetSymbol(props.pair.primary || new AssetId())} to smart contract and placing one or more market orders in a row to receive ${toFancyAssetSymbol(props.pair.secondary || new AssetId())} as a result`} variant={ pathIndex == 0 ? undefined : 'soft'} color={pathIndex == 0 ? undefined : 'gray'} style={{ width: '100%', marginTop: 2 }} onBuild={async () => {
                const pays: Record<string, string> = Exchange.toPayment(new BigNumber(swapInfo.amountIn), assetsIn);
                const results = await Builder.swap({
                  ...state,
                  tokenIn: props.pair.primary,
                  tokenOut: props.pair.secondary,
                                    path: path,
                  pays: pays,
                });
                if (repayStep != null && swapUnwrap != null)
                  results.push(await Builder.repayAsset({ repaymentAssetHash: swapUnwrap.native.id, paymentAssetHash: swapUnwrap.unified.id, pays: repayStep.toString() }, true));
                return results;
              }}></PerformerButton>
            </div>
          )
        })
      }
      {
        wrapAction &&
        <div className="card" style={{ marginTop: 14 }}>
          <div className="order-head">
            <span className="tag day">Best · 1 swap</span>
          </div>
          <Box mt="2">
            <div className="q-row">
              <span className="k" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <AssetImage asset={wrapAction.from} iconSize="18px"></AssetImage>
                <Icon path={mdiArrowRight} size={0.55} style={{ color: 'var(--text-3)' }}></Icon>
                <AssetImage asset={wrapAction.to} iconSize="18px"></AssetImage>
                { wrapAction.direction == 'unwrap' ? 'Unwrap' : 'Wrap' }
              </span>
              <span className="v">{ wrapPayload ? toFancyMoneyChain(wrapAction.to, new BigNumber(wrapPayload)) : '—' }</span>
            </div>
            <div className="q-row">
              <span className="k">Gain</span>
              <span className="v" style={{ color: 'var(--lime)' }}>0.00%</span>
            </div>
          </Box>
          <PerformerButton name={ (wrapAction.direction == 'unwrap' ? 'Unwrap ' : 'Wrap ') + toFancyAssetSymbol(wrapAction.from) + ' → ' + toFancyAssetSymbol(wrapAction.to) } className="btn-brand btn-cta" title="Review swap" description={ `Swap involves paying ${toFancyAssetSymbol(wrapAction.from)} to smart contract which re-pays you back the 1:1 value of ${toFancyAssetSymbol(wrapAction.to)} as a result` } style={{ width: '100%', marginTop: 2 }} disabled={!wrapPayload} onBuild={async () => {
            if (!wrapPayload)
              return null;
            return wrapAction.direction == 'unwrap' ? Builder.repayAsset({
              repaymentAssetHash: wrapAction.native.id,
              paymentAssetHash: wrapAction.unified.id,
              pays: wrapPayload
            }) : Builder.payUnifiedAsset({
              pays: { [wrapAction.native.id]: wrapPayload },
              primaryAssetHash: AssetId.fromHandle(wrapAction.native.chain || '').id,
              secondaryAssetHash: wrapAction.unified.id
            });
          }}></PerformerButton>
        </div>
      }
      {
        !loadingPoly && !bestPaths?.length && !wrapAction &&
        (loadingPath ?
          <Flex px="4" pt="4" justify="center"><Text size="2" align="center" className="dim">Optimizing swap routes...</Text></Flex> :
          <button className="btn-block" disabled style={{ background: 'var(--elev)', color: 'var(--text-3)', border: 0, borderRadius: 'var(--r-md)', height: 48, fontWeight: 700, fontSize: 14, cursor: 'not-allowed', opacity: 0.6 }}>{ bestPaths ? 'No routes for the swap.' : 'Swap tokens' }</button>)
      }
    </Box>
  )
}
function MarketExplorer(props: {
  assets?: CachedBalance[],
  type: 'pairs' | 'router' | 'pools' | 'delegated-pools',
  setType: (type: string) => any
  onPair?: (pair: { primary: AssetId | null, secondary: AssetId | null }) => void
  refreshKey?: number
  onAtomic?: () => any
  initialPair?: { primary: AssetId | null, secondary: AssetId | null } | null
  initialTerm?: string | null
  initialAmountIn?: string | null
  initialSlippage?: string | null
  onTermChange?: (term: string) => void
  onSwapChange?: (swap: MarketSwapQuery) => void
}) {
  const [launchablePair, setLaunchablePair] = useState<AggregatedPair | null>(null);
  const [mockPairs, setMockPairs] = useState<MockPairEntry[]>(() => { const loaded = loadMockPairs(); persistMockPairs(loaded); return loaded; });
  const [pairs, setPairs] = useState<{ pair: AggregatedPair, whitelisted: boolean, cached: boolean }[]>((AppData.ssr?.pairs as AggregatedPair[] | undefined) != null ? processMarketPairs(AppData.ssr?.pairs as AggregatedPair[]) : []);
  const [searchPair, setSearchPair] = useState<{ primary: AssetId | null, secondary: AssetId | null }>(() => props.initialPair ?? { primary: null, secondary: null });
  const [loading, setLoading] = useState(false);
  const [pools, setPools] = useState<Pool[]>((AppData.ssr?.pools as Pool[] | null | undefined) ?? []);
  const [delegatedPools, setDelegatedPools] = useState<PseudoDelegatedPool[]>((AppData.ssr?.delegatedPools as PseudoDelegatedPool[] | null | undefined) ?? []);
  const seededList = useRef<boolean>(props.type == 'pools' ? AppData.ssr?.pools != null : AppData.ssr?.delegatedPools != null);
  const [morePools, setMorePools] = useState(true);
  const [text, setText] = useState(props.initialTerm ?? '');
  useEffect(() => {
    props.onTermChange?.(text);
  }, [text]);
  const textFilter = useMemo(() => {
    const q = text.trim().toLowerCase().replace(/\s+/g, '');
    const slash = q.indexOf('/');
    const left = slash >= 0 ? q.substring(0, slash) : q;
    const right = slash >= 0 ? q.substring(slash + 1) : null;
    const matches = (asset: AssetId, s: string): boolean => {
      if (!s.length)
        return true;
      return [
        UiUtil.toAssetSymbol(asset), asset.token || '', asset.chain || '',
        Assetlist.toName(asset), Assetlist.toName(asset, false, true)
      ].some((name) => name.toLowerCase().includes(s));
    };
    return (item: { pair: AggregatedPair }): boolean => {
      if (!q.length)
        return true;
      return right == null
        ? matches(item.pair.primaryAsset, left) || matches(item.pair.secondaryAsset, left)
        : matches(item.pair.primaryAsset, left) && matches(item.pair.secondaryAsset, right);
    };
  }, [text]);
  const mockView = useMemo((): { pair: AggregatedPair, whitelisted: boolean }[] => {
        const orientations = new Set(pairs.map((item) => item.pair.primaryAsset.id + ':' + item.pair.secondaryAsset.id));
    return mockPairs.filter((entry) => !orientations.has(entry.pair.primaryAsset.id + ':' + entry.pair.secondaryAsset.id)).map((entry) => ({ pair: entry.pair, whitelisted: !!Whitelist.contractAddressOf(entry.pair.primaryAsset) && !!Whitelist.contractAddressOf(entry.pair.secondaryAsset) }));
  }, [mockPairs, pairs]);
  const pairsFilter = useMemo((): { pair: AggregatedPair, whitelisted: boolean }[] => {
    const seen = new Set<string>();
    let result = [...pairs, ...mockView].filter((item) => {
      const key = item.pair.primaryAsset.id + ':' + item.pair.secondaryAsset.id;
      if (seen.has(key))
        return false;
      seen.add(key);
      return true;
    }).filter(textFilter);
    if (launchablePair != null && !seen.has(launchablePair.primaryAsset.id + ':' + launchablePair.secondaryAsset.id)) {
      result = [{ pair: launchablePair, whitelisted: !!Whitelist.contractAddressOf(launchablePair.primaryAsset) && !!Whitelist.contractAddressOf(launchablePair.secondaryAsset) }, ...result];
    }
    return result.sort((a, b) => (b.pair.price.totalLiquidity || new BigNumber(0)).comparedTo(a.pair.price.totalLiquidity || new BigNumber(0)) || 0);
  }, [pairs, mockView, launchablePair, textFilter]);
  const updateSearchPair = useCallback((change: (prev: { primary: AssetId | null, secondary: AssetId | null }) => { primary: AssetId | null, secondary: AssetId | null }) => {
    setSearchPair(change);
  }, []);
  const launchPair = useCallback(async () => {
    if (loading)
      return;

    setLoading(true);
    try {
      if (!searchPair.primary || !searchPair.secondary)
        throw false;

      const primary = searchPair.primary, secondary = searchPair.secondary;
      try {
        const reverse = await Exchange.marketPair(secondary, primary, false);
        if (reverse != null && reverse.price.totalLiquidity != null && reverse.price.totalLiquidity.gt(0)) {
          const mock: AggregatedPair = {
            ...reverse,
            primaryAsset: reverse.secondaryAsset,
            secondaryAsset: reverse.primaryAsset,
            price: {
              ...reverse.price,
              open: reverse.price.open != null && reverse.price.open.gt(0) ? new BigNumber(1).dividedBy(reverse.price.open) : null,
              close: reverse.price.close != null && reverse.price.close.gt(0) ? new BigNumber(1).dividedBy(reverse.price.close) : null
            }
          };
          const next = [{ pair: mock }, ...mockPairs.filter((entry) => entry.pair.primaryAsset.id != primary.id || entry.pair.secondaryAsset.id != secondary.id)];
          setMockPairs(next);
          persistMockPairs(next);
          setLoading(false);
          return null;
        }
      } catch { }

      const result = await Exchange.marketPair(primary, secondary, true);
      setLaunchablePair(result);
      setLoading(false);
      return result;
    } catch (exception: unknown) {
      if (exception instanceof Error)
        AlertBox.open(AlertType.Error, 'Failed to launch a market: ' + exception.message);
      setLaunchablePair(null);
      setLoading(false);
      return null;
    }
  }, [searchPair, mockPairs, loading]);
  const findPools = useCallback(async (refresh?: boolean) => {
    setLoading(true);
    if (props.type == 'pools') {
      setDelegatedPools([]);
      try {
        const cursor = Cursor.offset(refresh ? 0 : pools.length);
        const page = Math.floor(cursor.offset / cursor.count);
        const data = await Exchange.marketPools({ page: page });
        if (!Array.isArray(data) || !data.length) {
          if (refresh)
            setPools([]);
          setMorePools(false);
          setLoading(false);
          return false;
        }

        setPools(refresh ? data : prev => prev.concat(data));
        setMorePools(data.length >= cursor.count);
        setLoading(false);
        return data.length > 0;
      } catch (exception) {
        AlertBox.open(AlertType.Error, 'Failed to fetch LPs: ' + (exception as Error).message);
        if (refresh)
          setPools([]);
        setMorePools(false);
        setLoading(false);
        return false;
      }
    } else if (props.type == 'delegated-pools') {
      let data: PseudoDelegatedPool[] = [];
      try {
        data = await Exchange.marketDelegatedPools();
      } catch (exception) {
        AlertBox.open(AlertType.Error, 'Failed to fetch LPs: ' + (exception as Error).message);
      }

      setPools([]);
      setDelegatedPools(data);
      setMorePools(false);
      setLoading(false);
      return false;
    }
  }, [props.type, pools]);
  const seededPairs = useRef<boolean>(AppData.ssr?.pairs != null);
  useEffectAsync(async () => {
    if (props.type == 'pairs') {
      if (seededPairs.current) {
        seededPairs.current = false;
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const process = processMarketPairs;
        const data = process(await Exchange.marketPairs((cache) => setPairs(prev => prev.length > 0 ? prev : process(cache))));
        setPairs(data);
      } catch { }
      setLoading(false);
    } else if (props.type == 'pools' || props.type == 'delegated-pools') {
      if (seededList.current) {
        seededList.current = false;
        setLoading(false);
        return;
      }
      await findPools(true);
    }

  }, [props.type, props.refreshKey]);
  useEffect(() => {
    const updatePairs = () => {
      setPairs(prev => {
        const copy = [...prev];
        for (let i = 0; i < copy.length; i++) {
          const symbol = copy[i];
          const target = Exchange.priceOf(symbol.pair.primaryAsset, symbol.pair.secondaryAsset);
          symbol.pair.price.open = target.open || symbol.pair.price.open;
          symbol.pair.price.close = target.close || symbol.pair.price.close;
        }
        return copy;
      });
      setMockPairs(prev => {
        if (!prev.length)
          return prev;

        return prev.map((entry) => {
          const target = Exchange.priceOf(entry.pair.primaryAsset, entry.pair.secondaryAsset);
          return { ...entry, pair: { ...entry.pair, price: { ...entry.pair.price, open: target.open || entry.pair.price.open, close: target.close || entry.pair.price.close } } };
        });
      });
    };
    window.addEventListener('update:trade', updatePairs);
    return () => window.removeEventListener('update:trade', updatePairs);
  }, []);
  useEffect(() => {
    if (!mockPairs.length)
      return;

    const orientations = new Set(pairs.map((item) => item.pair.primaryAsset.id + ':' + item.pair.secondaryAsset.id));
    const pruned = mockPairs.filter((entry) => !orientations.has(entry.pair.primaryAsset.id + ':' + entry.pair.secondaryAsset.id));
    if (pruned.length != mockPairs.length) {
      setMockPairs(pruned);
      persistMockPairs(pruned);
    }
  }, [pairs, mockPairs]);

  return (
    <Box>
      {
        (props.type == 'pools' || props.type == 'delegated-pools') &&
        <div className="card-head" style={{ margin: '4px 2px 10px' }}>
          <div className="card-title">{ props.type == 'pools' ? 'Liquidity pools' : 'Delegated liquidity' }</div>
          <button className="settled-toggle" onClick={() => props.setType(props.type == 'pools' ? 'delegated-pools' : 'pools')}>{ props.type == 'pools' ? 'Delegated liquidity' : 'Liquidity pools' }</button>
        </div>
      }
      {
        props.type == 'pairs' &&
        <>
          <div className="search on-page" style={{ height: 44, margin: '2px 0 14px' }}>
            <Icon path={mdiMagnify} size={0.85}></Icon>
            <input placeholder="Search pairs: BTC / USDC" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="pair-list">
            {
              pairsFilter.map((item) =>
                <Link className="pair-row fx-in" key={item.pair.id.toString() + ':' + item.pair.primaryAsset.id} to={`/market/${assetHandleToString(item.pair.primaryAsset)}/${assetHandleToString(item.pair.secondaryAsset)}`}>
                  <span style={{ position: 'relative', width: 45, height: 45, flex: 'none' }}>
                    <AssetImage asset={item.pair.primaryAsset} size="3" iconSize="36px"></AssetImage>
                    <AssetImage asset={item.pair.secondaryAsset} size="1" iconSize="22px" style={{ position: 'absolute', bottom: 0, right: 0, border: '2px solid var(--card)', borderRadius: '50%' }}></AssetImage>
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="asset-name" style={{ display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}>
                      {
                        item.pair.secondaryAsset.chain != Chain.policy.TOKEN_NAME && item.pair.primaryAsset.chain == Chain.policy.TOKEN_NAME ?
                        <>Inv.<AssetName asset={item.pair.secondaryAsset} size="3" weight="bold"></AssetName></> :
                        <><AssetName asset={item.pair.primaryAsset} size="3" weight="bold"></AssetName>{ item.pair.secondaryBase == null && ' in ' + (item.pair.secondaryAsset.token || item.pair.secondaryAsset.chain) }</>
                      }
                    </div>
                    <div className="asset-sub mono">{ toAssetSymbol(item.pair.primaryAsset) }x{ toAssetSymbol(item.pair.secondaryAsset) }</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 750, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{ toFancyMoney(item.pair.secondaryAsset, item.pair.price.close) }</div>
                    <div className="tiny dim num">{ toFancyMoney(item.pair.secondaryAsset, (item.pair.price.close || new BigNumber(0)).minus(item.pair.price.open || new BigNumber(0)), true) } | <span style={{ color: (item.pair.price.open || new BigNumber(0)).gt(item.pair.price.close || new BigNumber(0)) ? 'var(--down)' : ((item.pair.price.open || new BigNumber(0)).eq(item.pair.price.close || new BigNumber(0)) ? undefined : 'var(--lime)') }}>{ UiUtil.toPercentageDelta(item.pair.price.open || new BigNumber(0), item.pair.price.close || new BigNumber(0)) }</span></div>
                  </div>
                </Link>)
            }
            {
              loading && !pairsFilter.length &&
              <SkeletonRows></SkeletonRows>
            }
            {
              !loading && !pairsFilter.length &&
              <div className="card fx-in">
                <div className="empty tight">
                  <div className="art"><Icon path={mdiMagnify} size={1.4}></Icon></div>
                  <h4>No pairs match</h4>
                  <p>Try another search term, or launch a new pair below.</p>
                </div>
                <div className={'pair-launch' + (searchPair.primary && searchPair.secondary ? '' : ' no-btn')}>
                  <div style={{ font: '700 10.5px var(--sans)', letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-3)', textAlign: 'center', marginBottom: '10px' }}>New pair</div>
                  <div className="pair-launch-row">
                    <AssetSelector title="base asset" value={searchPair.primary} onChange={(value) => updateSearchPair(prev => ({ primary: value || null, secondary: prev?.secondary || null }))}>
                      <button className={searchPair.primary ? 'token-select' : 'token-select dot'}>
                        { searchPair.primary ? <>{ <AssetImage asset={searchPair.primary} size="3" iconSize="24px"></AssetImage> } { UiUtil.toAssetSymbol(searchPair.primary) }</> : 'Base' } <Icon path={mdiChevronDown} size={0.85} style={{ opacity: 0.6 }}></Icon>
                      </button>
                    </AssetSelector>
                    <span className="dim">×</span>
                    <AssetSelector title="quote asset" value={searchPair.secondary} onChange={(value) => updateSearchPair(prev => ({ primary: prev?.primary || null, secondary: value || null }))}>
                      <button className={searchPair.secondary ? 'token-select' : 'token-select dot'}>
                        { searchPair.secondary ? <>{ <AssetImage asset={searchPair.secondary} size="3" iconSize="24px"></AssetImage> } { UiUtil.toAssetSymbol(searchPair.secondary) }</> : 'Quote' } <Icon path={mdiChevronDown} size={0.85} style={{ opacity: 0.6 }}></Icon>
                      </button>
                    </AssetSelector>
                  </div>
                  {
                    searchPair.primary && searchPair.secondary &&
                    <Button className="btn-brand btn-cta btn-block" color="jade" disabled={loading} onClick={() => launchPair()}>
                      <Icon path={mdiPlus} size={0.8}></Icon> Add { searchPair.primary.token || searchPair.primary.chain }/{ searchPair.secondary.token || searchPair.secondary.chain } pair
                    </Button>
                  }
                </div>
              </div>
            }
          </div>
          <p className="tiny dim" style={{ marginTop: 14, textAlign: 'center' }}>Orders, fills and settlement happen on-chain. This view is served by the DEX indexer.</p>
        </>
      }
      {
        props.type == 'router' && props.assets != null &&
        <MarketRouter assets={props.assets} pair={searchPair} setPair={setSearchPair} onPair={props.onPair} refreshKey={props.refreshKey} onAtomic={props.onAtomic} initialAmountIn={props.initialAmountIn} initialSlippage={props.initialSlippage} pairFromUrl={props.initialPair != null} onSwapChange={props.onSwapChange}></MarketRouter>
      }
      {
        (props.type == 'pools' || props.type == 'delegated-pools') &&
        <Box>
          {
            props.type == 'pools' ?
            <Box>
              <InfiniteScroll dataLength={pools.length} hasMore={morePools} next={findPools} loader={<div></div>}>
                { pools.map((item) => <Box key={item.poolId.toString()} className="fx-in" mb="4"><PoolView item={item} readOnly={true}></PoolView></Box>) }
                {
                  !loading && !pools.length &&
                  <div className="card fx-in">
                    <div className="empty" style={{ padding: '32px 24px' }}>
                      <div className="art"><Icon path={mdiChartTimelineVariant} size={1.4}></Icon></div>
                      <h4>No pools yet</h4>
                      <p>New liquidity pools will appear here once the market has liquidity.</p>
                    </div>
                  </div>
                }
              </InfiniteScroll>
            </Box> :
            <Box>
              { delegatedPools.map((item) => <Box key={item.pairId.toString() + ':' + item.primaryAsset.id + ':' + item.secondaryAsset.id} className="fx-in" mb="4"><PseudoDelegatedPoolView item={item} assets={props.assets || []}></PseudoDelegatedPoolView></Box>) }
              {
                !loading && !delegatedPools.length &&
                <div className="card">
                  <div className="empty" style={{ padding: '32px 24px' }}>
                    <div className="art"><Icon path={mdiChartTimelineVariant} size={1.4}></Icon></div>
                    <h4>No pools yet</h4>
                      <p>New delegated liquidity will appear here once the market has liquidity.</p>
                  </div>
                </div>
              }
            </Box>
          }
          <p className="tiny dim" style={{ marginTop: 14 }}>{ props.type == 'pools' ? 'You set the range and rebalance yourself. Tap another trader\'s LP to copy its composition.' : 'Fund once — the operator manages the range for you. Tap a vault to add funds.' }</p>
        </Box>
      }
      {
        loading && !pairs.length && !pools.length && !delegatedPools.length &&
        <Flex px="4" pt="4" justify="center">
          <Spinner></Spinner>
        </Flex>
      }
    </Box>
  )
}

export default function PortfolioPage() {
  const navigate = useNavigate();
  const ownerAddress = AppData.getWalletAddress();
  const [search, setSearch] = useSearchParams();
  const accountParam = search.get('account');
  const baseAddress = accountParam || ownerAddress || null;
  const readOnly = baseAddress != ownerAddress;
  const urlQuery = useRef<{ pair: { primary: AssetId | null, secondary: AssetId | null } | null, amount: string | null, slippage: string | null, term: string | null } | null>(null);
  if (urlQuery.current == null) {
    const view = search.get('view');
    const primary = view == 'router' ? parseAssetRef(search.get('in')) : null;
    const secondary = view == 'router' ? parseAssetRef(search.get('out')) : null;
    urlQuery.current = {
      pair: primary != null || secondary != null ? { primary, secondary } : null,
      amount: view == 'router' ? toAmountQueryValue(search.get('amount')) : null,
      slippage: view == 'router' ? toSlippageUiValue(search.get('slippage')) : null,
      term: view == 'pairs' ? search.get('term') : null
    };
  }
  const [viewPull, setViewPull] = useState(0);
  const [assets, setAssets] = useState<CachedBalance[]>(((AppData.ssr?.balances as CachedBalance[] | null | undefined) ?? []).map((x) => ({ ...x, cached: false })));
  const [verifiedOnly, setVerifiedOnly] = useState<boolean>(() => AppStorage.get(StorageField.VerifiedAssetsOnly) === true);
  const [viewer, setViewer] = useState<MarketView>(() => {
    const view = search.get('view');
    if (view == 'router' || view == 'atomic-router' || view == 'pools' || view == 'delegated-pools' || view == 'pairs')
      return view;
    if (view != null && view.startsWith('wallet'))
      return 'wallet';
    return baseAddress != null ? 'wallet' : 'atomic-router';
  });
  const atomicSwap = viewer == 'atomic-router';
  const explorerType = viewer == 'router' || viewer == 'pools' || viewer == 'delegated-pools' ? viewer : 'pairs';
  const [loading, setLoading] = useState<boolean>(false);
  const [todayProfits, setTodayProfits] = useState(true);
  const [settled, setSettled] = useState(() => {
    const view = search.get('view') || '';
    return view.includes('closed') || view.includes('historic-orders') || view.includes('historic-pools') || view.includes('historic-delegated-pools');
  });
  const [historic, setHistoric] = useState<'orders' | 'pools' | 'delegated' | null>(() => {
    const view = search.get('view') || '';
    return view.includes('historic-orders') ? 'orders' : (view.includes('historic-pools') ? 'pools' : (view.includes('historic-delegated-pools') ? 'delegated' : null));
  });
  const [assetsReady, setAssetsReady] = useState<boolean>(AppData.ssr?.balances != null);
  const [swapPair, setSwapPair] = useState<{ primary: AssetId | null, secondary: AssetId | null }>(urlQuery.current.pair ?? { primary: null, secondary: null });
  const [routerSwap, setRouterSwap] = useState<MarketSwapQuery>({ amountIn: '', slippage: '' });
  const [pairTerm, setPairTerm] = useState<string>('');
  const [orders, setOrders] = useState<Order[]>((AppData.ssr?.accountOrders as Order[] | null | undefined) ?? []);
  const [pools, setPools] = useState<Pool[]>((AppData.ssr?.accountPools as Pool[] | null | undefined) ?? []);
  const [delegatedPools, setDelegatedPools] = useState<DelegatedPool[]>((AppData.ssr?.accountDelegatedPools as DelegatedPool[] | null | undefined) ?? []);
  const seededWalletLists = useRef<boolean>(AppData.ssr?.accountOrders != null && AppData.ssr?.accountPools != null && AppData.ssr?.accountDelegatedPools != null);
  const [listsBooted, setListsBooted] = useState<boolean>(baseAddress == null || seededWalletLists.current);
  const [balancesSettled, setBalancesSettled] = useState<boolean>(baseAddress == null || seededWalletLists.current);
  const [moreOrders, setMoreOrders] = useState(AppData.ssr?.accountOrders == null || AppData.ssr?.accountOrdersMore === true);
  const [morePools, setMorePools] = useState(AppData.ssr?.accountPools == null || AppData.ssr?.accountPoolsMore === true);
  const [moreDelegatedPools, setMoreDelegatedPools] = useState(AppData.ssr?.accountDelegatedPools == null || AppData.ssr?.accountDelegatedPoolsMore === true);
  const inflight = useRef(0);
  const ordersSeq = useRef(0);
  const poolsSeq = useRef(0);
  const delegatedSeq = useRef(0);
  const findOrders = useCallback(async (refresh?: boolean) => {
    if (!baseAddress) {
      setOrders([]);
      setMoreOrders(false);
      return false;
    } else if (loading && !refresh) {
      return true;
    }

    const seq = ++ordersSeq.current;
    inflight.current++;
    setLoading(true);
    try {
      if (refresh && !(historic != null || settled)) {
        const cursor = Cursor.offset(0);
        let all: Order[] = [];
        for (let page = 0; ; page++) {
          const data = await Exchange.accountOrders({ address: baseAddress, page, active: true });
          if (seq != ordersSeq.current)
            return false;
          if (!Array.isArray(data))
            break;
          all = all.concat(data);
          if (data.length < cursor.count)
            break;
        }
        setOrders(all);
        setMoreOrders(false);
        return all.length > 0;
      }
      const cursor = Cursor.offset(refresh ? 0 : orders.length);
      const data = await Exchange.accountOrders({ address: baseAddress, page: Math.floor(cursor.offset / cursor.count), active: !(historic != null || settled) });
      if (seq != ordersSeq.current)
        return false;
      if (!Array.isArray(data) || !data.length) {
        if (refresh)
          setOrders([]);
        setMoreOrders(false);
        return false;
      }

      setOrders(refresh ? data : prev => prev.concat(data));
      setMoreOrders(data.length >= cursor.count);
      return data.length > 0;
    } catch (exception) {
      if (seq != ordersSeq.current)
        return false;
      AlertBox.open(AlertType.Error, 'Failed to fetch orders: ' + (exception as Error).message);
      if (refresh)
        setOrders([]);
      setMoreOrders(false);
      return false;
    } finally {
      inflight.current--;
      if (!inflight.current)
        setLoading(false);
    }
  }, [baseAddress, orders, settled, historic, loading]);
  const findPools = useCallback(async (refresh?: boolean) => {
    if (!baseAddress) {
      setPools([]);
      setMorePools(false);
      return false;
    } else if (loading && !refresh) {
      return true;
    }

    const seq = ++poolsSeq.current;
    inflight.current++;
    setLoading(true);
    try {
      if (refresh && !(historic != null || settled)) {
        const cursor = Cursor.offset(0);
        let all: Pool[] = [];
        for (let page = 0; ; page++) {
          const data = await Exchange.accountPools({ address: baseAddress, page, active: true });
          if (seq != poolsSeq.current)
            return false;
          if (!Array.isArray(data))
            break;
          all = all.concat(data);
          if (data.length < cursor.count)
            break;
        }
        setPools(all);
        setMorePools(false);
        return all.length > 0;
      }
      const cursor = Cursor.offset(refresh ? 0 : pools.length);
      const data = await Exchange.accountPools({ address: baseAddress, page: Math.floor(cursor.offset / cursor.count), active: !(historic != null || settled) });
      if (seq != poolsSeq.current)
        return false;
      if (!Array.isArray(data) || !data.length) {
        if (refresh)
          setPools([]);
        setMorePools(false);
        return false;
      }

      setPools(refresh ? data : prev => prev.concat(data));
      setMorePools(data.length >= cursor.count);
      return data.length > 0;
    } catch (exception) {
      if (seq != poolsSeq.current)
        return false;
      AlertBox.open(AlertType.Error, 'Failed to fetch LPs: ' + (exception as Error).message);
      if (refresh)
        setPools([]);
      setMorePools(false);
      return false;
    } finally {
      inflight.current--;
      if (!inflight.current)
        setLoading(false);
    }
  }, [baseAddress, pools, settled, historic, loading]);
  const findDelegatedPools = useCallback(async (refresh?: boolean) => {
    if (!baseAddress) {
      setDelegatedPools([]);
      setMoreDelegatedPools(false);
      return false;
    } else if (loading && !refresh) {
      return true;
    }

    const seq = ++delegatedSeq.current;
    inflight.current++;
    setLoading(true);
    try {
      if (refresh && !(historic != null || settled)) {
        const cursor = Cursor.offset(0);
        let all: DelegatedPool[] = [];
        for (let page = 0; ; page++) {
          const data = await Exchange.accountDelegatedPools({ address: baseAddress, page, active: true });
          if (seq != delegatedSeq.current)
            return false;
          if (!Array.isArray(data))
            break;
          all = all.concat(data);
          if (data.length < cursor.count)
            break;
        }
        setDelegatedPools(all);
        setMoreDelegatedPools(false);
        return all.length > 0;
      }
      const cursor = Cursor.offset(refresh ? 0 : delegatedPools.length);
      const data = await Exchange.accountDelegatedPools({ address: baseAddress, page: Math.floor(cursor.offset / cursor.count), active: !(historic != null || settled) });
      if (seq != delegatedSeq.current)
        return false;
      if (!Array.isArray(data) || !data.length) {
        if (refresh)
          setDelegatedPools([]);
        setMoreDelegatedPools(false);
        return false;
      }

      setDelegatedPools(refresh ? data : prev => prev.concat(data));
      setMoreDelegatedPools(data.length >= cursor.count);
      return data.length > 0;
    } catch (exception) {
      if (seq != delegatedSeq.current)
        return false;
      AlertBox.open(AlertType.Error, 'Failed to fetch LPs: ' + (exception as Error).message);
      if (refresh)
        setDelegatedPools([]);
      setMoreDelegatedPools(false);
      return false;
    } finally {
      inflight.current--;
      if (!inflight.current)
        setLoading(false);
    }
  }, [baseAddress, delegatedPools, settled, historic, loading]);
  useEffectAsync(async () => {
    if (!readOnly && viewer != 'wallet')
      AppStorage.set(ExchangeField.PortfolioMarket, viewer);

    if (viewer == 'wallet') {
      if (seededWalletLists.current) {
        seededWalletLists.current = false;
        return;
      }
      await Promise.all([findOrders(true), findPools(true), findDelegatedPools(true)]);
      setListsBooted(true);
    }
  }, [viewer, accountParam, readOnly, settled, historic, viewPull]);
  useEffectAsync(async () => {
    await Exchange.connectSocket();
  }, []);
  useEffect(() => {
    const view = search.get('view');
    const marketView = view != null ? (['pairs', 'router', 'atomic-router', 'pools', 'delegated-pools'] as MarketView[]).find((x) => x == view) : undefined;
    if (marketView != null) {
      setHistoric(null);
      setSettled(false);
      setViewer(marketView);
    } else if (view != null && view.startsWith('wallet')) {
      const hist = view.includes('historic-orders') ? 'orders' : (view.includes('historic-pools') ? 'pools' : (view.includes('historic-delegated-pools') ? 'delegated' : null));
      setSettled(view.includes('closed') || hist != null);
      setHistoric(hist);
      setViewer('wallet');
    } else {
      setHistoric(null);
      setSettled(false);
      setViewer(baseAddress != null ? 'wallet' : 'atomic-router');
    }
  }, [search]);
  const accountParamRef = useRef(accountParam);
  useEffect(() => {
    if (accountParamRef.current == accountParam)
      return;
    accountParamRef.current = accountParam;
    setAssetsReady(false);
  }, [accountParam]);
  useEffect(() => {
    if (viewer != 'wallet')
      return;
    const ordersUpdate = () => findOrders(true);
    const poolsUpdate = () => findPools(true);
    const delegatedUpdate = () => findDelegatedPools(true);
    window.addEventListener('update:order', ordersUpdate);
    window.addEventListener('update:pool', poolsUpdate);
    window.addEventListener('update:delegated-pool', delegatedUpdate);
    return () => {
      window.removeEventListener('update:orders', ordersUpdate);
      window.removeEventListener('update:pool', poolsUpdate);
      window.removeEventListener('update:delegated-pool', delegatedUpdate);
    };
  }, [baseAddress, viewer, settled, historic]);

  const tab: 'trade' | 'swap' | 'earn' | 'wallet' = (() => {
    if (viewer == 'router' || viewer == 'atomic-router')
      return 'swap';
    if (viewer == 'pools' || viewer == 'delegated-pools')
      return 'earn';
    if (viewer == 'wallet')
      return 'wallet';
    return 'trade';
  })();
  usePageTitle(marketsTitle(tab, viewer, historic, swapPair, baseAddress));
  const setView = useCallback((view: string) => {
    setSearch((prev) => {
      const next = new URLSearchParams();
      const account = prev.get('account');
      if (account != null && account.length > 0)
        next.set('account', account);
      next.set('view', view);
      return next;
    });
  }, [setSearch]);
  const accountPrefix = accountParam != null && accountParam.length > 0 ? '/?account=' + encodeURIComponent(accountParam) + '&view=' : '?view=';
  const openTab = useCallback((next: 'trade' | 'swap' | 'earn' | 'wallet') => {
    const marketType = AppStorage.get(ExchangeField.PortfolioMarket);
    if (next == 'swap')
      setView(baseAddress != null ? 'router' : 'atomic-router');
    else if (next == 'earn')
      setView(marketType == 'pools' || marketType == 'delegated-pools' ? marketType : 'delegated-pools');
    else if (next == 'wallet')
      setView('wallet');
    else
      setView('pairs');
  }, [setView, baseAddress]);
  const patchSearch = useCallback((patch: Record<string, string | null>) => {
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      for (const key of Object.keys(patch)) {
        const value = patch[key];
        if (value == null || value.length == 0)
          next.delete(key);
        else
          next.set(key, value);
      }
      return next;
    }, { replace: true });
  }, [setSearch]);
  useEffect(() => {
    if (viewer == 'atomic-router')
      return;
    const query: Record<string, string | null> = { 'in': null, 'out': null, 'amount': null, 'slippage': null, 'address': null, 'term': null };
    if (viewer == 'router') {
      query['in'] = assetHandleParam(swapPair.primary);
      query['out'] = assetHandleParam(swapPair.secondary);
      query['amount'] = toAmountQueryValue(routerSwap.amountIn);
      query['slippage'] = fromSlippageUiValue(routerSwap.slippage);
    } else if (viewer == 'pairs') {
      query['term'] = pairTerm.trim().length > 0 ? pairTerm : null;
    }
    patchSearch(query);
  }, [viewer, swapPair, routerSwap, pairTerm, patchSearch]);
  const equityAssets = useMemo(() => Exchange.getEquityAssets().slice().sort((a, b) => a[1].localeCompare(b[1])), []);
  const [displayAsset, setDisplayAsset] = useState<string>(Exchange.equityAsset.chain || '');
  useEffectAsync(async () => {
    await Exchange.connectSocket();
    setDisplayAsset(Exchange.equityAsset.chain || '');
  }, []);
  return (
    <Box pb="2">
      <Box>
        <WalletHead address={baseAddress} self={!readOnly} search="market" onVerifiedChange={setVerifiedOnly} equity={{
          assets: equityAssets,
          current: displayAsset,
          onSelect: async (symbol) => {
            if (!Exchange.setEquityAsset(AssetId.fromHandle(symbol)))
              return;

            setDisplayAsset(symbol);
            try {
              await Exchange.connectSocket();
            } finally {
              setDisplayAsset(Exchange.equityAsset.chain || symbol);
            }
          }
        }} />
      </Box>
      {
        baseAddress != null &&
        <Box>
          <WalletNavigator address={baseAddress} readOnly={readOnly} todayProfits={todayProfits} initialAssets={(AppData.ssr?.balances as CachedBalance[] | null | undefined) ?? null} onTodayProfitsChange={setTodayProfits} onSync={() => setViewPull((prev) => prev + 1)} onAssetsChange={(value: CachedBalance[] | ((prev: CachedBalance[]) => CachedBalance[])) => { setAssets(value); setAssetsReady(true); }} onBalancesSettled={() => setBalancesSettled(true)}></WalletNavigator>
        </Box>
      }
      <Box style={{ marginTop: 2 }}>
        <SegmentedControl.Root className="on-page" value={tab} radius="full" size="3" mb="4" onValueChange={(value) => openTab(value as 'trade' | 'swap' | 'earn' | 'wallet')}>
          { baseAddress != null && <SegmentedControl.Item value="wallet"><Text size="2">Balance</Text></SegmentedControl.Item> }
          <SegmentedControl.Item value="swap"><Text size="2">Swap</Text></SegmentedControl.Item>
          <SegmentedControl.Item value="trade"><Text size="2">Trade</Text></SegmentedControl.Item>
          <SegmentedControl.Item value="earn"><Text size="2">Earn</Text></SegmentedControl.Item>
        </SegmentedControl.Root>
        <ViewLinks links={ [
          ...(baseAddress != null ? [{ href: accountPrefix + 'wallet', label: 'Balance' }] : []),
          { href: accountPrefix + 'router', label: 'Swap' },
          { href: accountPrefix + 'atomic-router', label: 'Atomic swap' },
          { href: accountPrefix + 'pairs', label: 'Trade' },
          { href: accountPrefix + 'delegated-pools', label: 'Earn' }
        ] } />
        {
          tab != 'wallet' && !atomicSwap &&
          <MarketExplorer assets={viewer == 'router' || viewer == 'delegated-pools' ? assets : undefined} type={explorerType} setType={(type) => setView(type)} refreshKey={viewPull} onPair={setSwapPair} onAtomic={() => setView('atomic-router')} initialPair={urlQuery.current.pair} initialTerm={urlQuery.current.term} initialAmountIn={urlQuery.current.amount} initialSlippage={urlQuery.current.slippage} onTermChange={setPairTerm} onSwapChange={setRouterSwap}></MarketExplorer>
        }
        {
          atomicSwap &&
          <div className="ams-app">
            <BookingUI onRouter={() => setView('router')} />
          </div>
        }
        {
          viewer == 'wallet' && baseAddress != null && !(listsBooted && balancesSettled) &&
          <Box>
            <div className="pair-list">
              <SkeletonRows></SkeletonRows>
            </div>
          </Box>
        }
        {
          viewer == 'wallet' && (baseAddress == null || (listsBooted && balancesSettled)) &&
          <Box>
            { historic == null && assets.length > 0 && <WalletAssets assets={assets} verifiedOnly={verifiedOnly} todayProfits={todayProfits} readOnly={readOnly} onPay={(asset) => navigate('/approve?compose=send&asset=' + encodeURIComponent(asset.id.toString()) + '&back=' + encodeURIComponent(accountParam != null ? '/?account=' + encodeURIComponent(accountParam) + '&view=wallet' : '/?view=wallet'))}></WalletAssets> }
            {
              historic == null && delegatedPools.length > 0 &&
              <Box mb="6">
                <div className="card-head" style={{ margin: '0 2px 10px' }}>
                  <div className="card-title">Delegated liquidity</div>
                  {
                    assets.length == 0 &&
                    <Tooltip content="Receive from another network">
                      <button className="settled-toggle" onClick={() => navigate('/receive')}>Receive</button>
                    </Tooltip>
                  }
                </div>
                <div className="wallet-list">
                  <InfiniteScroll dataLength={delegatedPools.length} hasMore={moreDelegatedPools} next={findDelegatedPools} loader={<div></div>}>
                    {
                      delegatedPools.map((item) =>
                        <Box key={item.id.toString()} className="fx-in" mb="3">
                          <DelegatedPoolView item={item} assets={assets} readOnly={readOnly}></DelegatedPoolView>
                        </Box>)
                    }
                  </InfiniteScroll>
                </div>
              </Box>
            }
            {
              historic == null && pools.length > 0 &&
              <Box mb="6">
                <div className="card-head" style={{ margin: '0 2px 10px' }}>
                  <div className="card-title">Liquidity pools</div>
                  {
                    assets.length == 0 && delegatedPools.length == 0 &&
                    <Tooltip content="Receive from another network">
                      <button className="settled-toggle" onClick={() => navigate('/receive')}>Receive</button>
                    </Tooltip>
                  }
                </div>
                <div className="wallet-list">
                  <InfiniteScroll dataLength={pools.length} hasMore={morePools} next={findPools} loader={<div></div>}>
                    {
                      pools.map((item) =>
                        <Box key={item.poolId.toString()} className="fx-in" mb="3">
                          <PoolView item={item} readOnly={readOnly}></PoolView>
                        </Box>)
                    }
                  </InfiniteScroll>
                </div>
              </Box>
            }
            {
              historic == null && orders.length > 0 &&
              <Box mb="6">
                <div className="card-head" style={{ margin: '0 2px 10px' }}>
                  <div className="card-title">Open orders</div>
                  {
                    assets.length == 0 && delegatedPools.length == 0 && pools.length == 0 &&
                    <Tooltip content="Receive from another network">
                      <button className="settled-toggle" onClick={() => navigate('/receive')}>Receive</button>
                    </Tooltip>
                  }
                </div>
                <div className="wallet-list">
                  <InfiniteScroll dataLength={orders.length} hasMore={moreOrders} next={findOrders} loader={<div></div>}>
                    {
                      orders.map((item) =>
                        <Box key={item.orderId.toString()} className="fx-in" mb="3">
                          <OrderView item={item} readOnly={readOnly}></OrderView>
                        </Box>)
                    }
                  </InfiniteScroll>
                </div>
              </Box>
            }
            {
              historic == null && assetsReady && assets.length == 0 && orders.length == 0 && pools.length == 0 && delegatedPools.length == 0 && !moreOrders && !morePools && !moreDelegatedPools &&
              <>
                <div className="card-head" style={{ margin: '4px 2px 10px' }}>
                  <div className="card-title">All assets</div>
                  <Tooltip content="Receive from another network">
                    <button className="settled-toggle" onClick={() => navigate('/receive')}>Receive</button>
                  </Tooltip>
                </div>
                <div className="card fx-in">
                  <div className="empty">
                    <div className="art"><Icon path={mdiWalletOutline} size={1.4}></Icon></div>
                    <h4>Nothing to show</h4>
                    <p>Account activity appears here.</p>
                  </div>
                </div>
              </>
            }
            {
              historic != null ?
              <Box>
                <div className="card-head" style={{ margin: '4px 2px 10px' }}>
                  <div className="card-title">{ historic == 'orders' ? 'Order history' : (historic == 'pools' ? 'Liquidity pools history' : 'Delegated liquidity history') }</div>
                  <button className="settled-toggle" onClick={() => setView('wallet')}>Hide</button>
                </div>
                {
                  historic == 'delegated' &&
                  <Box>
                    <div className="wallet-list">
                      <InfiniteScroll dataLength={delegatedPools.length} hasMore={moreDelegatedPools} next={findDelegatedPools} loader={<div></div>}>
                        {
                          delegatedPools.map((item) =>
                            <Box key={item.id.toString()} className="fx-in" mb="3">
                              <DelegatedPoolView item={item} assets={assets} readOnly={readOnly}></DelegatedPoolView>
                            </Box>)
                        }
                      </InfiniteScroll>
                    </div>
                    { !loading && !delegatedPools.length && <div className="card fx-in"><div className="empty"><div className="art"><Icon path={mdiChartTimelineVariant} size={1.4}></Icon></div><h4>No delegated liquidity history</h4><p>Withdrawn vault positions will show up here.</p></div></div> }
                  </Box>
                }
                {
                  historic == 'pools' &&
                  <Box>
                    <div className="wallet-list">
                      <InfiniteScroll dataLength={pools.length} hasMore={morePools} next={findPools} loader={<div></div>}>
                        {
                          pools.map((item) =>
                            <Box key={item.poolId.toString()} className="fx-in" mb="3">
                              <PoolView item={item} readOnly={readOnly}></PoolView>
                            </Box>)
                        }
                      </InfiniteScroll>
                    </div>
                    { !loading && !pools.length && <div className="card fx-in"><div className="empty"><div className="art"><Icon path={mdiChartTimelineVariant} size={1.4}></Icon></div><h4>No liquidity pools history</h4><p>Settled positions will show up here.</p></div></div> }
                  </Box>
                }
                {
                  historic == 'orders' &&
                  <Box>
                    <div className="wallet-list">
                      <InfiniteScroll dataLength={orders.length} hasMore={moreOrders} next={findOrders} loader={<div></div>}>
                        {
                          orders.map((item) =>
                            <Box key={item.orderId.toString()} className="fx-in" mb="3">
                              <OrderView item={item} readOnly={readOnly}></OrderView>
                            </Box>)
                        }
                      </InfiniteScroll>
                    </div>
                    { !loading && !orders.length && <div className="card fx-in"><div className="empty"><div className="art"><Icon path={mdiListBoxOutline} size={1.4}></Icon></div><h4>No historic orders</h4><p>Settled and cancelled orders will show up here.</p></div></div> }
                  </Box>
                }
              </Box> :
              <Box style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>
                <Select.Root size="2" value="" onValueChange={(next) => { if (next.length > 0) setView('wallet-historic-' + next); }}>
                  <Select.Trigger className="history-select" variant="ghost" color="sky" placeholder="View past on-chain activity" aria-label="View past on-chain activity"></Select.Trigger>
                  <Select.Content position="popper">
                    <Select.Item value="delegated-pools">Delegated liquidity</Select.Item>
                    <Select.Item value="pools">Liquidity pools</Select.Item>
                    <Select.Item value="orders">Past orders</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Box>
            }
          </Box>
        }
      </Box>
    </Box>
  );
}

export const ssr: SsrPage = {
  async load(_params, query) {
    const view = query.get('view') || '';
    const wantPairs = !view.startsWith('wallet');
    const wantPools = view == 'pools';
    const wantDelegatedPools = view == 'delegated-pools';
    const account = query.get('account') ?? AppData.props.account ?? '';
    const settledView = view.includes('closed') || view.includes('historic-orders') || view.includes('historic-pools') || view.includes('historic-delegated-pools');
    const wantWalletLists = account.length > 0 && (view.startsWith('wallet') || view == '');
    const wantSwapHistory = account.length == 0 && (view == 'atomic-router' || view == '');
    const loadAll = async <T,>(fn: (page: number) => Promise<T[] | null | undefined>): Promise<{ items: T[], more: boolean } | null> => {
      const all: T[] = [];
      for (let page = 0; page < 8; page++) {
        const data = await fn(page);
        if (!Array.isArray(data))
          return null;
        for (const item of data) all.push(item);
        if (data.length < 32)
          return { items: all, more: false };
      }
      return { items: all, more: true };
    };
    const [pairs, balances, pools, delegatedPools, ordersList, poolsList, delegatedList, swapHistory] = await Promise.all([
      wantPairs ? Exchange.marketPairs().catch(() => null) : Promise.resolve(null),
      account.length > 0
        ? Promise.race([
          Exchange.accountBalances({ address: account }).catch(() => null),
          new Promise<null>((resolve) => { const t = setTimeout(() => resolve(null), 2500); t.unref?.(); })
        ] as const)
        : Promise.resolve(null),
      wantPools ? Exchange.marketPools({ page: 0 }).catch(() => null) : Promise.resolve(null),
      wantDelegatedPools ? Exchange.marketDelegatedPools().catch(() => null) : Promise.resolve(null),
      wantWalletLists ? loadAll((page) => Exchange.accountOrders({ address: account, page, active: !settledView })).catch(() => null) : Promise.resolve(null),
      wantWalletLists ? loadAll((page) => Exchange.accountPools({ address: account, page, active: !settledView })).catch(() => null) : Promise.resolve(null),
      wantWalletLists ? loadAll((page) => Exchange.accountDelegatedPools({ address: account, page, active: !settledView })).catch(() => null) : Promise.resolve(null),
      wantSwapHistory ? Exchange.swapsHistory(0, undefined, ['finalized']).catch(() => null) : Promise.resolve(null)
    ]);
    if (wantPairs && !Array.isArray(pairs))
      return null;
    if (pairs == null && balances == null && pools == null && delegatedPools == null && ordersList == null)
      return null;
    return {
      pairs: Array.isArray(pairs) ? pairs : null,
      balances: Array.isArray(balances) ? balances : null,
      pools: Array.isArray(pools) ? pools : null,
      delegatedPools: Array.isArray(delegatedPools) ? delegatedPools : null,
      accountOrders: ordersList?.items ?? null,
      accountOrdersMore: ordersList?.more === true,
      accountPools: poolsList?.items ?? null,
      accountPoolsMore: poolsList?.more === true,
      accountDelegatedPools: delegatedList?.items ?? null,
      accountDelegatedPoolsMore: delegatedList?.more === true,
      history: Array.isArray(swapHistory) && swapHistory.length > 0 ? swapHistory : null,
      exchange: Exchange.snapshot()
    };
  },
  meta(_params, data, query) {
    const view = query.get('view') || '';
    const accountQuery = query.get('account');
    const explicitAccount = accountQuery != null && accountQuery.length > 0 ? accountQuery : null;
    const metaBaseAddress = explicitAccount ?? AppData.getWalletAddress() ?? null;
    const metaViewer = view == 'router' || view == 'atomic-router' || view == 'pools' || view == 'delegated-pools' || view == 'pairs' ? view : view.startsWith('wallet') ? 'wallet' : metaBaseAddress != null ? 'wallet' : 'atomic-router';
    const walletView = metaViewer == 'wallet';
    const metaHistoric = view.includes('historic-orders') ? 'orders' : view.includes('historic-pools') ? 'pools' : view.includes('historic-delegated-pools') ? 'delegated' : null;
    const metaTab = metaViewer == 'router' || metaViewer == 'atomic-router' ? 'swap' : metaViewer == 'pools' || metaViewer == 'delegated-pools' ? 'earn' : metaViewer == 'wallet' ? 'wallet' : 'trade';
    const metaPair = view == 'router' ? { primary: parseAssetRef(query.get('in')), secondary: parseAssetRef(query.get('out')) } : null;
    const rawPairs = data?.pairs;
    const stats: { label: string, value: string, delta?: string, labelAccent?: boolean }[] = [];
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
      title: marketsTitle(metaTab, metaViewer, metaHistoric, metaPair, metaBaseAddress),
      description: 'All trading pairs on the Tangent decentralized exchange: live prices, volume and liquidity. Trade and provide liquidity with self-custody — no account required.',
      canonical: explicitAccount != null ? '/?account=' + encodeURIComponent(explicitAccount) + (walletView && view.length > 0 && view != 'wallet' ? '&view=' + view : '') : view == 'router' || view == 'pools' || view == 'delegated-pools' || view == 'pairs' ? '/?view=' + view : '/',
      robots: walletView && explicitAccount == null ? 'noindex,nofollow' : 'index,follow',
      image: stats.length > 0 ? stats : null
    });
  }
};
