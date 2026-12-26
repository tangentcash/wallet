import { mdiAlertCircleOutline, mdiCheckBold, mdiClose, mdiCodeJson, mdiFormatRotate90, mdiMinus, mdiPlus, mdiProfessionalHexagon, mdiShovel } from "@mdi/js";
import { Box, Button, DropdownMenu, Flex, Heading, IconButton, Progress, Select, Spinner, Text, TextField, Tooltip } from "@radix-ui/themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEffectAsync } from "../core/react";
import { useNavigate, useSearchParams } from "react-router";
import { AlertBox, AlertType } from "../components/alert";
import { AssetId, ByteUtil, Chain, Signing, Uint256, Hashsig, Pubkeyhash, Pubkey, Seckey, Pow256 } from "tangentsdk/algorithm";
import { SummaryState, EventResolver, RPC, TransactionOutput } from "tangentsdk/rpc";
import { Assetlist } from "tangentsdk/assetlist";
import { Whitelist } from "tangentsdk/whitelist";
import { UiUtil } from "tangentsdk/ui";
import { Ledger, Transactions } from "tangentsdk/schema";
import { TextUtil } from "tangentsdk/text";
import { AppData, usePageTitle, useSsrPageMeta, type SsrPage } from "../core/app";
import { decodeTxParam } from "../core/utils";
import { NativeBuilder, TransferRecipient, WithdrawQuote } from "../core/program";
import { AssetImage } from "../components/asset-image";
import { AssetName } from "../components/asset-name";
import { TransactionView } from "../components/transaction";
import WalletGate from "../components/gate";
import WalletHead from "../components/wallet-head";
import BigNumber from "bignumber.js";
import Icon from "../components/icon";
import { mdiBookPlus, mdiBookRemove, mdiCashPlus, mdiCashRefund, mdiSwapHorizontalVariant, mdiWater, mdiWaterOff } from "@mdi/js";

class ApproveTransaction {
  hexMessage: string = '';
  transaction: any = null;
  type: number | null = null;
  typename: string | null = null;
  instruction: Uint8Array | null = null;
}

const NOTE_ICONS: Record<string, string> = {
  'swap': mdiSwapHorizontalVariant,
  'order': mdiBookPlus,
  'order-close': mdiBookRemove,
  'pool': mdiWater,
  'pool-close': mdiWaterOff,
  'wrap': mdiCashPlus,
  'unwrap': mdiCashRefund,
  'water': mdiWater,
  'water-off': mdiWaterOff
};
const BALANCES_FRESH_MS = 5000;
const balancesPending = new Map<string, Promise<any[]>>();
let balancesCache: { key: string, time: number, data: any[] } | null = null;
let balancesGeneration = 0;
let powChallengeCache: { blockHash: Uint256, solution: number } | null = null;
function invalidateBalances(): void {
  ++balancesGeneration;
  balancesCache = null;
  balancesPending.clear();
}
function fetchBalances(key: string, ownerAddress: string): Promise<any[]> {
  if (balancesCache != null && balancesCache.key == key && Date.now() - balancesCache.time < BALANCES_FRESH_MS)
    return Promise.resolve(balancesCache.data);
  const pending = balancesPending.get(key);
  if (pending != null)
    return pending;
  const generation = balancesGeneration;
  const promise = RPC.fetchAll((offset, count) => RPC.getAccountBalances(ownerAddress, offset, count)).then((balances) => {
    let data: any[] = [];
    if (Array.isArray(balances)) {
      data = balances.sort((a: any, b: any) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle));
      data = data.filter((item) => item.balance?.gt(0) || item.reserve?.gt(0) || item.supply?.gt(0));
    }
    if (generation == balancesGeneration)
      balancesCache = { key, time: Date.now(), data };
    if (balancesPending.get(key) === promise)
      balancesPending.delete(key);
    return data;
  }, (exception) => {
    if (balancesPending.get(key) === promise)
      balancesPending.delete(key);
    throw exception;
  });
  balancesPending.set(key, promise);
  return promise;
}
async function toPowChallenge(ownerAddress: string, nonce: BigNumber, onProgress: (progress: number | null) => void): Promise<{ blockHash: Uint256, solution: number }> {
  if (powChallengeCache != null) {
    return powChallengeCache;
  }

  onProgress(0);
  try {
    const owner = Signing.decodeAddress(ownerAddress);
    if (!owner) {
      throw new Error('Failed to decode the tangent address');
    }

    let blockHash = new Uint256();
    const blockNumber = new BigNumber(await RPC.getBlockTipNumber() || 0).toNumber();
    if (blockNumber > 0) {
      const block = await RPC.fetch<any>('no-cache', 'getblockbynumber', [blockNumber]);
      if (!block) {
        throw new Error('Failed to fetch block ' + blockNumber);
      } else {
        blockHash = new Uint256(block.hash || 0);
      }
    }
    
    const solution = await Pow256.solve(blockHash, owner, new Uint256(nonce.toString()), async (powNonce: number) => {
      const progress = Math.max(0, Math.min(99, powNonce / 100));
      onProgress(progress);
      await new Promise((resolve) => setTimeout(resolve, 150));
      return true;
    });
    if (!solution) {
      throw new Error('Failed to solve the pow256 challenge');
    }

    powChallengeCache = { blockHash: blockHash, solution: solution };
    onProgress(100);
    setTimeout(() => onProgress(null), 500);
    return powChallengeCache;
  } catch (exception) {
    onProgress(null);
    throw exception;
  }
}
function toSimpleTransaction(input: any): Record<string, any> {
  let output: Record<string, any> = { };
  for (let key in input) {
    const value = input[key];
    if (value instanceof Hashsig || value instanceof Pubkey || value instanceof Seckey)
      output[key] = ByteUtil.uint8ArrayToHexString(value.data);
    else if (value instanceof Pubkeyhash)
      output[key] = Signing.encodeAddress(value);
    else if (value instanceof Uint8Array)
      output[key] = ByteUtil.uint8ArrayToHexString(value);
    else if (value instanceof Uint256 || BigNumber.isBigNumber(value))
      output[key] = value.toString();
    else if (typeof value == 'object' || Array.isArray(value))
      output[key] = toSimpleTransaction(value);
    else
      output[key] = value;
  }
  return output;
}
function paymentLabel(index: number, total: number): string {
  return total == 1 ? 'Payment' : `Payment ${index + 1}`;
}
function toFeeQuantity(value: any): BigNumber {
  if (BigNumber.isBigNumber(value))
    return value as BigNumber;
  if (typeof value == 'string' && value.length > 2 && value.startsWith('0x'))
    return new BigNumber(value.substring(2), 16);
  return new BigNumber(value == null || value == '' ? 0 : value);
}
function IconButton2(props: { index: number, total: number, onAdd: () => void, onRemove: () => void }) {
  return (
    <button className="pct" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={props.index == 0 ? props.onAdd : props.onRemove}>
      <Icon path={props.index == 0 ? mdiPlus : mdiMinus} size={0.6}></Icon>{ props.index == 0 ? 'Add' : 'Remove' }
    </button>
  );
}
function DropdownMenuAuto(props: { props: { programError: string | null, loadingTransaction: boolean, loadingGasPriceAndPrice: boolean, calculateTransactionGas: (percentile: number) => Promise<boolean> } }) {
  const { programError, loadingTransaction, loadingGasPriceAndPrice, calculateTransactionGas } = props.props;
  const disabled = !!programError || loadingTransaction || loadingGasPriceAndPrice;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        <Button size="3" variant="outline" color="gray" style={{ outlineColor: 'red', height: 'var(--space-7)' }} disabled={disabled} loading={loadingGasPriceAndPrice}>
          Auto
          <DropdownMenu.TriggerIcon />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content>
        <DropdownMenu.Item disabled={disabled} onClick={() => calculateTransactionGas(0.95)} shortcut="> 95%">Fastest</DropdownMenu.Item>
        <DropdownMenu.Item disabled={disabled} onClick={() => calculateTransactionGas(0.75)} shortcut="> 75%">Fast</DropdownMenu.Item>
        <DropdownMenu.Item disabled={disabled} onClick={() => calculateTransactionGas(0.50)} shortcut="> 50%">Medium</DropdownMenu.Item>
        <DropdownMenu.Item disabled={disabled} onClick={() => calculateTransactionGas(0.25)} shortcut="> 25%">Slow</DropdownMenu.Item>
        <DropdownMenu.Item disabled={disabled} onClick={() => calculateTransactionGas(0.10)} shortcut="> 10%">Slowest</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}
function PayForm(props: {
  assets: any[],
  asset: number,
  initialAddress?: string,
  initialVault?: string,
  onCompose: (transaction: string | null) => void,
  onStateChange: (state: { error: string | null, ready: boolean }) => void
}) {
  const ownerAddress = AppData.getWalletAddress() || '';
  const [to, setTo] = useState<TransferRecipient[]>([{ address: props.initialAddress || '', value: '' }]);
  const payAsset = props.asset != -1 ? props.assets[props.asset] : null;
  const assetChain: string = payAsset?.asset?.chain ?? '';
  const isNativeAsset = payAsset != null && assetChain == Chain.policy.TOKEN_NAME;
  const [route, setRoute] = useState<{ vault: string, fee: BigNumber | null } | null>(null);
  const routeRef = useRef<{ vault: string, fee: BigNumber | null } | null>(null);
  const routeTried = useRef(false);
  const routePending = useRef<Promise<{ vault: string, fee: BigNumber | null } | null> | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [quotes, setQuotes] = useState<WithdrawQuote[]>([]);
  const [quoteIndex, setQuoteIndex] = useState<number | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const quoteBusy = useRef<boolean>(false);
  const lastQuoted = useRef<string | null>(null);
  const sendingValue = useMemo((): BigNumber => to.reduce((value, next) => {
    try {
      const numeric = new BigNumber(String(next.value).trim());
      return numeric.isFinite() && numeric.isPositive() ? value.plus(numeric) : value;
    } catch {
      return value;
    }
  }, new BigNumber(0)), [to]);
  const singleAddress = to.length == 1 ? String(to[0]?.address || '').trim() : '';
  const offChain = payAsset != null && !isNativeAsset && to.length == 1 && singleAddress.length > 0 && Signing.decodeAddress(singleAddress) == null;
  const selectedQuote = quoteIndex != null ? quotes[quoteIndex] ?? null : null;
  const baseFee = route != null && route.fee != null ? BigNumber.max(0, route.fee) : null;
  const error = useMemo((): string | null => {
    if (payAsset == null)
      return props.assets.length == 0 ? null : 'Select paying asset';

    if (offChain) {
      try {
        const numeric = new BigNumber(String(to[0].value).trim());
        if (!numeric.isFinite() || !numeric.isPositive())
          throw false;
      } catch {
        return `Type in the valid ${UiUtil.toAssetSymbol(payAsset.asset)} amount to send`;
      }

      if (route == null)
        return routeLoading || !routeTried.current ? 'Looking for a vault to send from' : 'Failed to find a vault to send from';

      if (quoteIndex != null && quotes[quoteIndex] == null)
        return 'No active custom fee quote: refresh the quotes or use the vault fee rate';

      const total = new BigNumber(String(to[0].value).trim()).plus(route.fee != null && assetChain == payAsset.asset.chain ? BigNumber.max(0, route.fee) : 0);
      if (total.gt(payAsset.balance))
        return `Sending too much ${UiUtil.toAssetSymbol(payAsset.asset)}`;

      return null;
    }

    for (let i = 0; i < to.length; i++) {
      const payment = to[i];
      const address = String(payment.address || '').trim();
      if (address == ownerAddress)
        return `${paymentLabel(i, to.length)}: paying to yourself`;

      const publicKeyHash = Signing.decodeAddress(address);
      if (!publicKeyHash || publicKeyHash.data.length != 20)
        return isNativeAsset || to.length > 1 ? `${paymentLabel(i, to.length)}: not a valid tangent address` : `${paymentLabel(i, to.length)}: type in a Tangent or ${Assetlist.toName(AssetId.fromHandle(assetChain))} address`;

      try {
        const numeric = new BigNumber(String(payment.value).trim());
        if (!numeric.isFinite() || !numeric.isPositive())
          throw false;
      } catch {
        return `${paymentLabel(i, to.length)}: not a valid value`;
      }
    }

    if (!sendingValue.gt(0))
      return 'Spending too little';
    else if (sendingValue.gt(payAsset.balance))
      return 'Spending too much';

    return null;
  }, [payAsset, props.assets, to, ownerAddress, sendingValue, offChain, route, routeLoading, quoteIndex, quotes, assetChain]);
  const update = useCallback((index: number, field: 'address' | 'value', value: string) => {
    setTo((prev) => {
      const copy = prev.map((item) => ({ ...item }));
      copy[index][field] = value;
      return copy;
    });
  }, []);
  useEffect(() => {
    routeRef.current = null;
    routeTried.current = false;
    setRoute(null);
    setQuotes([]);
    setQuoteIndex(null);
  }, [payAsset?.asset?.id]);
  const ensureRoute = useCallback(async (): Promise<{ vault: string, fee: BigNumber | null } | null> => {
    if (payAsset == null || isNativeAsset)
      return null;

    if (routeRef.current != null)
      return routeRef.current;

    if (routePending.current != null)
      return routePending.current;

    const task = (async (): Promise<{ vault: string, fee: BigNumber | null } | null> => {
      const assetId = new AssetId(payAsset.asset.id);
      let list: { instance: { bridge_hash: string, fee_rate: string | number | null }, balances: { asset: AssetId, supply?: BigNumber }[] }[] | null = null;
      try {
        list = await RPC.fetchAll((offset, count) => RPC.getBestBridgeInstancesByBalance(assetId, offset, count));
        if (!Array.isArray(list) || list.length == 0)
          list = await RPC.fetchAll((offset, count) => RPC.getBestBridgeInstancesBySecurity(assetId, offset, count));
      } catch {
        list = null;
      }

      const entries = Array.isArray(list) ? list : [];
      const supplyOf = (x: (typeof entries)[number]): BigNumber => {
        const supply = x.balances.find((y) => y.asset.id == assetId.id)?.supply;
        return supply != null ? supply : new BigNumber(0);
      };

      const feeToken = props.assets.find((x) => x.asset != null && x.asset.chain == assetId.chain);
      const eligible = entries.filter((x) => {
        if (feeToken == null || x.instance.fee_rate == null || !feeToken.balance.gt(0))
          return false;

        return supplyOf(x).gt(0) && feeToken.balance.gte(new BigNumber(x.instance.fee_rate!.toString()));
      });

      let bridge: (typeof entries)[number] | undefined = props.initialVault != null ? entries.find((x) => x.instance.bridge_hash == props.initialVault) : undefined;
      if (bridge == null) {
        for (const candidate of eligible) {
          if (bridge == null) {
            bridge = candidate;
            continue;
          }

          const feeDiff = new BigNumber(candidate.instance.fee_rate!.toString()).comparedTo(new BigNumber(bridge.instance.fee_rate!.toString())) || 0;
          if (feeDiff < 0 || (feeDiff == 0 && supplyOf(candidate).gt(supplyOf(bridge))))
            bridge = candidate;
        }

        if (bridge == null)
          bridge = entries.slice().sort((a, b) => supplyOf(b).comparedTo(supplyOf(a)) || 0)[0];
      }
      if (bridge == null) {
        routeTried.current = true;
        return null;
      }
      const found = { vault: bridge.instance.bridge_hash, fee: bridge.instance.fee_rate != null ? new BigNumber(bridge.instance.fee_rate.toString()) : null };
      routeRef.current = found;
      setRoute(found);
      return found;
    })();

    setRouteLoading(true);
    routePending.current = task;
    try {
      return await task;
    } finally {
      routePending.current = null;
      setRouteLoading(false);
    }
  }, [payAsset, isNativeAsset, props.assets, props.initialVault]);
  const refreshFeeQuote = useCallback(async (value: string) => {
    if (payAsset == null || quoteBusy.current)
      return;

    quoteBusy.current = true;
    lastQuoted.current = value;
    setQuoteLoading(true);
    try {
      if (await ensureRoute() == null)
        return;

      const result = await RPC.estimateBridgeFee(new AssetId(payAsset.asset.id), value.length > 0 ? value : undefined);
      const tip = toFeeQuantity(result?.tip || 0);
      const available = (result != null && Array.isArray(result.quotes) ? result.quotes : [])
        .map((item: any) => ({ chain: assetChain, signature: (item.signature || '') as string, fee: toFeeQuantity(item.fee), expiryBlockNumber: toFeeQuantity(item.expiryBlockNumber ?? item.expiry_block_number) }))
        .filter((item: WithdrawQuote) => item.signature.length > 0 && item.fee.isFinite() && item.fee.gt(0) && item.expiryBlockNumber.gt(tip));
      available.sort((left: WithdrawQuote, right: WithdrawQuote) => left.fee.comparedTo(right.fee) ?? 0);
      setQuotes(available);
      setQuoteIndex(available.length > 0 ? Math.floor(available.length / 2) : null);
    } catch {
      setQuotes([]);
      setQuoteIndex(null);
    } finally {
      setQuoteLoading(false);
      quoteBusy.current = false;
    }
  }, [payAsset?.asset?.id, assetChain, ensureRoute]);
  useEffect(() => {
    if (!offChain)
      return;
    void ensureRoute();
  }, [offChain, ensureRoute]);
  useEffect(() => {
    if (!offChain || error != null)
      return;

    refreshFeeQuote(String(to[0]?.value || ''));
  }, [offChain, error, refreshFeeQuote]);
  useEffect(() => {
    if (!offChain || error != null)
      return;

    if (lastQuoted.current == String(to[0]?.value || ''))
      return;

    const handle = setTimeout(() => refreshFeeQuote(String(to[0]?.value || '')), 700);
    return () => clearTimeout(handle);
  }, [to[0]?.value, offChain, error, refreshFeeQuote]);
  const setRemainingValue = useCallback((index: number) => {
    if (payAsset == null)
      return;

    setTo((prev) => {
      const copy = prev.map((item) => ({ ...item }));
      let value = payAsset.balance.minus(sendingValue);
      if (offChain && quoteIndex == null && baseFee != null && assetChain == payAsset.asset.chain)
        value = value.minus(baseFee);
      try {
        const numeric = new BigNumber(String(copy[index].value).trim());
        if (numeric.isFinite() && numeric.isPositive())
          value = value.minus(numeric);
      } catch { }
      copy[index].value = value.lt(0) ? '0' : value.toString();
      return copy;
    });
  }, [payAsset, sendingValue, offChain, quoteIndex, baseFee, assetChain]);
  useEffect(() => {
    setTo([{ address: props.initialAddress || '', value: '' }]);
  }, [props.initialAddress]);
  const compose = useCallback(async (): Promise<string | null> => {
    if (error != null || payAsset == null)
      return null;

    try {
      let transaction: string;
      if (offChain) {
        const activeRoute = route != null ? route : await ensureRoute();
        if (activeRoute == null)
          return null;

        let activeQuote: WithdrawQuote | null = null;
        if (quoteIndex != null && quotes[quoteIndex] != null) {
          const tip = toFeeQuantity(await RPC.getBlockTipNumber());
          if (!quotes[quoteIndex].expiryBlockNumber.gt(tip))
            return null;

          activeQuote = quotes[quoteIndex];
        }
        transaction = NativeBuilder.withdraw(new AssetId(payAsset.asset.id), activeRoute.vault, singleAddress, String(to[0].value).trim(), activeQuote);
      } else {
        transaction = NativeBuilder.transfer(new AssetId(payAsset.asset.id), to);
      }

      return transaction;
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
      return null;
    }
  }, [error, payAsset, to, offChain, route, ensureRoute, quoteIndex, quotes, singleAddress]);
  useEffect(() => {
    props.onStateChange({ error, ready: payAsset != null });
  }, [error, payAsset, props.onStateChange]);
  const composeTick = useRef(0);
  useEffect(() => {
    if (error != null || payAsset == null) {
      props.onCompose(null);
      return;
    }

    const tick = ++composeTick.current;
    setTimeout(() => {
      compose().then((transaction) => {
        if (composeTick.current == tick)
          props.onCompose(transaction);
      });
    }, 250);
  }, [error, payAsset, compose, props]);
  const chainName = payAsset != null ? Assetlist.toName(AssetId.fromHandle(assetChain)) : '';
  const addressTooltip = payAsset == null ? 'Destination address' : to.length == 1 && !isNativeAsset ? 'Tangent address sends on-chain, external ' + chainName + ' address sends cross-chain via vault' : 'Send to tangent address';
  return (
    <Box mt="3">
          {
          <>
            {
              to.map((item, index) =>
                <Box mt="4" key={index} className="pay-card">
                  <Tooltip content={addressTooltip}>
                    <TextField.Root className="mono flat-field" aria-label={'Receiver address' + (to.length > 1 ? ' #' + (index + 1) : '')} placeholder={'Receiver address' + (to.length > 1 ? ' #' + (index + 1) : '')} type="text" value={String(item.address)} onChange={(e) => update(index, 'address', e.target.value)} />
                  </Tooltip>
                  <div className="amount-box">
                    <div className="row">
                      <Tooltip content="Payment value received by account">
                        <TextField.Root variant="soft" placeholder="0.0" type="number" value={String(item.value)} onChange={(e) => update(index, 'value', e.target.value)} />
                      </Tooltip>
                      {
                        payAsset != null &&
                        <span className="token-select static fx-in">
                          <AssetImage asset={payAsset.asset} iconSize="24px"></AssetImage>
                          { UiUtil.toAssetSymbol(payAsset.asset) }
                        </span>
                      }
                    </div>
                    <div className="pct-row">
                      {
                        [25, 50].map((percent) =>
                          <button key={percent} className="pct" disabled={payAsset == null} onClick={() => payAsset != null && update(index, 'value', payAsset.balance.times(percent).dividedBy(100).toString())}>{ percent }%</button>
                        )
                      }
                      <button className="pct hot" disabled={payAsset == null} onClick={() => setRemainingValue(index)}>Remaining</button>
                      <IconButton2 index={index} total={to.length} onAdd={() => setTo((prev) => [...prev, { address: '', value: '' }])} onRemove={() => setTo((prev) => prev.filter((_, xi) => xi != index))} />
                    </div>
                  </div>
                </Box>
              )
            }
            {
              offChain &&
              <div className="fx-in" style={{ color: 'var(--text-2)', fontSize: '13px', marginTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <Tooltip content={selectedQuote != null ? 'Relayer-quoted network fee, valid until block #' + selectedQuote.expiryBlockNumber.toNumber() : 'Fee to be deducted from account balance'}>
                  <span style={{ flex: 'none' }}>Network fee</span>
                </Tooltip>
                <Flex gap="2" align="center">
                  { quoteLoading || routeLoading ? <Spinner size="1" style={{ color: 'var(--text-2)' }} /> : null }
                  <Select.Root size="2" value={quoteIndex == null ? 'baseline' : String(quoteIndex)} onValueChange={(next) => {
                    if (next == 'baseline') {
                      setQuoteIndex(null);
                      return;
                    }

                    const index = Number(next);
                    setQuoteIndex(Number.isInteger(index) && index >= 0 && index < quotes.length ? index : null);
                  }}>
                    <Select.Trigger variant="ghost" style={{ minWidth: 132, justifyContent: 'flex-end', color: 'var(--info)', backgroundColor: 'transparent' }} />
                    <Select.Content color="gray" position="popper" align="end">
                      <Select.Item value="baseline">Fixed · { UiUtil.toMoney(AssetId.fromHandle(assetChain), baseFee) }</Select.Item>
                      {
                        quotes.map((item, index) =>
                          <Select.Item key={item.signature} value={String(index)}>{ 'Floating · ' + UiUtil.toMoney(AssetId.fromHandle(assetChain), item.fee) }</Select.Item>
                        )
                      }
                    </Select.Content>
                  </Select.Root>
                </Flex>
              </div>
            }
          </>
        }
    </Box>
  );
}
function SetupForm(props: {
  blockchains: any[],
  onCompose: (transaction: string | null) => void,
  onStateChange: (state: { error: string | null, ready: boolean }) => void
}) {
  const [blockProduction, setBlockProduction] = useState<'keep' | 'enable' | 'disable'>('keep');
  const [blockProductionStake, setBlockProductionStake] = useState('');
  const [participation, setParticipation] = useState<'keep' | 'enable' | 'disable'>('keep');
  const [participationStake, setParticipationStake] = useState('');
  const [attestations, setAttestations] = useState<{ asset: AssetId, stake: string, unlock: boolean, minFee: string }[]>([]);
  const [bridges, setBridges] = useState<{ asset: AssetId, securityLevel: string, feeRate: string }[]>([]);
  const [migrations, setMigrations] = useState<{ broadcastHash: string, participant: string }[]>([]);
  const chains = useMemo(() => (props.blockchains || []).filter((x) => x.chain != null && x.chain != Chain.policy.TOKEN_NAME), [props.blockchains]);
  const attestationReservations = useMemo(() => new Set(attestations.map((x) => x.asset.chain || '')), [attestations]);
  const bridgeReservations = useMemo(() => new Set(bridges.map((x) => x.asset.chain || '')), [bridges]);

  const error = useMemo((): string | null => {
    if (blockProduction == 'enable') {
      const numeric = new BigNumber(blockProductionStake.trim());
      if (!numeric.isFinite() || !numeric.gte(0))
        return 'Invalid block production stake value';
    }

    if (participation == 'enable') {
      const numeric = new BigNumber(participationStake.trim());
      if (!numeric.isFinite() || !numeric.gte(0))
        return 'Invalid vault participation stake value';
    }

    for (let i = 0; i < attestations.length; i++) {
      const item = attestations[i];
      if (item.unlock)
        continue;
      const stake = new BigNumber(item.stake.trim());
      if (!stake.isFinite() || !stake.gte(0))
        return `${item.asset.chain} attestation: invalid stake value`;
      if (item.minFee.length > 0) {
        const numeric = new BigNumber(item.minFee.trim());
        if (!numeric.isFinite() || numeric.isNegative())
          return `${item.asset.chain} attestation: invalid min fee value`;
      }
    }

    for (let i = 0; i < bridges.length; i++) {
      const item = bridges[i];
      const numeric = new BigNumber(item.securityLevel.trim());
      if (!numeric.isFinite() || numeric.isNegative() || numeric.integerValue().toString() != numeric.toString() || numeric.lt(Chain.policy.PARTICIPATION_COMMITTEE[0]) || numeric.gt(Chain.policy.PARTICIPATION_COMMITTEE[1]))
        return `${item.asset.chain} vault: invalid security level`;
      const fee = new BigNumber(item.feeRate.trim());
      if (!fee.isFinite() || fee.lte(0))
        return `${item.asset.chain} vault: invalid fee rate`;
    }

    const seen = new Set<string>();
    for (let i = 0; i < migrations.length; i++) {
      const item = migrations[i];
      try {
        const hash = new Uint256(item.broadcastHash);
        if (!hash.gt(0) || seen.has(hash.toHex()))
          throw false;
        seen.add(hash.toHex());
      } catch {
        return `Migration ${i + 1}: invalid transaction hash`;
      }
    }
    return null;
  }, [blockProduction, blockProductionStake, participation, participationStake, attestations, bridges, migrations]);

  const hasChanges = blockProduction != 'keep' || participation != 'keep' || attestations.length > 0 || bridges.length > 0 || migrations.length > 0;

  const compose = useCallback((): string | null => {
    if (error != null || !hasChanges)
      return null;
    try {
      return NativeBuilder.setup(new AssetId(), {
        blockProduction: blockProduction != 'keep' ? blockProduction : undefined,
        blockProductionStake,
        bridgeParticipation: participation != 'keep' ? participation : undefined,
        bridgeParticipationStake: participationStake,
        attestations: attestations.map((item) => ({ asset: item.asset, stake: item.unlock ? null : item.stake, minFee: item.minFee })),
        bridges: bridges.map((item) => ({ asset: item.asset, securityLevel: item.securityLevel, feeRate: item.feeRate })),
        migrations
      });
    } catch {
      return null;
    }
  }, [error, hasChanges, blockProduction, blockProductionStake, participation, participationStake, attestations, bridges, migrations]);

  useEffect(() => {
    props.onCompose(compose());
  }, [compose, props]);

  useEffect(() => {
    props.onStateChange({ error, ready: hasChanges });
  }, [error, hasChanges, props.onStateChange]);

  return (
    <Box>
      <Box mt="3">
        <Box>
          <Select.Root size="3" value={blockProduction} onValueChange={(value) => setBlockProduction(value as any)}>
            <Select.Trigger variant="surface" style={{ width: '100%' }}></Select.Trigger>
            <Select.Content color="gray">
              <Select.Item value="keep" textValue="Keep current state">Keep current block production state</Select.Item>
              <Select.Item value="enable"><Text style={{ color: 'var(--lime-11)' }}>ENABLE</Text> block production</Select.Item>
              <Select.Item value="disable"><Text color="red">DISABLE</Text> block production</Select.Item>
            </Select.Content>
          </Select.Root>
          {
            blockProduction == 'enable' &&
            <Tooltip content="Locking value to activate block production staking">
              <TextField.Root mt="3" variant="surface" size="3" placeholder={'Block production stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={blockProductionStake} onChange={(e) => setBlockProductionStake(e.target.value)} />
            </Tooltip>
          }
        </Box>
        <Box mt="3">
          <Select.Root size="3" value={participation} onValueChange={(value) => setParticipation(value as any)}>
            <Select.Trigger variant="surface" style={{ width: '100%' }}></Select.Trigger>
            <Select.Content color="gray">
              <Select.Item value="keep" textValue="Keep current state">Keep current vault participation state</Select.Item>
              <Select.Item value="enable"><Text style={{ color: 'var(--accent-11)' }}>ENABLE</Text> vault participation</Select.Item>
              <Select.Item value="disable"><Text color="red">DISABLE</Text> vault participation</Select.Item>
            </Select.Content>
          </Select.Root>
          {
            participation == 'enable' &&
            <Tooltip content="Locking value to activate vault participation staking">
              <TextField.Root mt="3" variant="surface" size="3" placeholder={'Vault participation stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={participationStake} onChange={(e) => setParticipationStake(e.target.value)} />
            </Tooltip>
          }
        </Box>
        <Box mt="3">
          {
            attestations.map((item, index) =>
              <Box mt="3" key={index} className="pay-card setup-card">
                <Flex align="center" justify="between" style={{ marginBottom: 14 }}>
                  <Flex align="center" gap="2">
                    <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                    <span style={{ fontWeight: 700, fontSize: 14 }}>{ item.asset.chain } attestation</span>
                  </Flex>
                  <IconButton variant="ghost" color="gray" size="1" aria-label={`Cancel ${item.asset.chain} attestation change`} onClick={() => setAttestations((prev) => prev.filter((_, xi) => xi != index))}>
                    <Icon path={mdiClose} size={0.8}></Icon>
                  </IconButton>
                </Flex>
                <Tooltip content="Locking value to activate/increase vault attestation staking">
                  <TextField.Root variant="surface" size="3" placeholder={'Attestation stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={item.stake} disabled={item.unlock} onChange={(e) => setAttestations((prev) => prev.map((x, xi) => xi == index ? { ...x, stake: e.target.value } : x))} />
                </Tooltip>
                <Tooltip content="Minimal fee value to coordinate a vault (absolute value)">
                  <TextField.Root mt="2" variant="surface" size="3" placeholder="Absolute fee 0.0-∞" type="text" value={item.minFee} onChange={(e) => setAttestations((prev) => prev.map((x, xi) => xi == index ? { ...x, minFee: e.target.value } : x))} />
                </Tooltip>
                <Flex align="center" justify="end" mt="2">
                  <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12, fontWeight: 600, color: item.unlock ? 'var(--red-11)' : 'var(--accent-11)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={item.unlock} onChange={(e) => setAttestations((prev) => prev.map((x, xi) => xi == index ? { ...x, unlock: e.target.checked } : x))} />
                    Unlock stake
                  </label>
                </Flex>
              </Box>
            )
          }
          <Box mt="3">
            <Select.Root size="3" value="" onValueChange={(value) => {
              if (value == null || value.length == 0)
                return;
              setAttestations((prev) => [...prev, { asset: AssetId.fromHandle(value), stake: '', unlock: false, minFee: '' }]);
            }}>
              <Select.Trigger variant="surface" placeholder="Add attestation stake" style={{ width: '100%' }}></Select.Trigger>
              <Select.Content variant="soft">
                <Select.Group>
                  {
                    chains.map((item) =>
                      <Select.Item key={item.chain + '_att_select'} value={item.chain} textValue={item.chain} disabled={attestationReservations.has(item.chain)}>
                        <Flex align="center" gap="2">
                          <AssetImage asset={AssetId.fromHandle(item.chain)} size="1" iconSize="24px"></AssetImage>
                          <Text size="2">{ item.chain } attestation change</Text>
                        </Flex>
                      </Select.Item>
                    )
                  }
                </Select.Group>
              </Select.Content>
            </Select.Root>
          </Box>
        </Box>
        <Box mt="3">
          {
            bridges.map((item, index) =>
              <Box mt="3" key={index} className="pay-card setup-card">
                <Flex align="center" justify="between" style={{ marginBottom: 14 }}>
                  <Flex align="center" gap="2">
                    <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                    <span style={{ fontWeight: 700, fontSize: 14 }}>{ item.asset.chain } vault</span>
                  </Flex>
                  <IconButton variant="ghost" color="gray" size="1" aria-label={`Cancel ${item.asset.chain} vault allocation`} onClick={() => setBridges((prev) => prev.filter((_, xi) => xi != index))}>
                    <Icon path={mdiClose} size={0.8}></Icon>
                  </IconButton>
                </Flex>
                <Tooltip content={`Determines how many participants must be present to sign transactions (${Chain.policy.PARTICIPATION_COMMITTEE[0]}-${Chain.policy.PARTICIPATION_COMMITTEE[1]})`}>
                  <TextField.Root variant="surface" size="3" placeholder={`Security level (${Chain.policy.PARTICIPATION_COMMITTEE[0]}-${Chain.policy.PARTICIPATION_COMMITTEE[1]})`} type="text" value={item.securityLevel} onChange={(e) => setBridges((prev) => prev.map((x, xi) => xi == index ? { ...x, securityLevel: e.target.value } : x))} />
                </Tooltip>
                <Tooltip content="Fee charged for outgoing txns (absolute value)">
                  <TextField.Root mt="2" variant="surface" size="3" placeholder="Absolute fee 0.0-∞" type="text" value={item.feeRate} onChange={(e) => setBridges((prev) => prev.map((x, xi) => xi == index ? { ...x, feeRate: e.target.value } : x))} />
                </Tooltip>
              </Box>
            )
          }
          <Flex gap="2" align="center" mt="3">
            <Box style={{ flex: 1 }}>
              <Select.Root size="3" value="" onValueChange={(value) => {
                if (value == null || value.length == 0)
                  return;
                setBridges((prev) => [...prev, { asset: AssetId.fromHandle(value), securityLevel: '', feeRate: '' }]);
              }}>
                <Select.Trigger variant="surface" placeholder="Add vault allocation" style={{ width: '100%' }}></Select.Trigger>
                <Select.Content variant="soft">
                  <Select.Group>
                    {
                      chains.map((item) =>
                        <Select.Item key={item.chain + '_br_select'} value={item.chain} textValue={item.chain} disabled={bridgeReservations.has(item.chain)}>
                          <Flex align="center" gap="2">
                            <AssetImage asset={AssetId.fromHandle(item.chain)} size="1" iconSize="24px"></AssetImage>
                            <Text size="2">{ item.chain } vault allocation</Text>
                          </Flex>
                        </Select.Item>
                      )
                    }
                  </Select.Group>
                </Select.Content>
              </Select.Root>
            </Box>
            <IconButton variant="surface" color="gray" size="3" aria-label="Migrate vault participant" onClick={() => setMigrations((prev) => [...prev, { broadcastHash: '', participant: '' }])}><Icon path={mdiFormatRotate90} size={1}></Icon></IconButton>
          </Flex>
        </Box>
        {
          migrations.length > 0 &&
          <Box mt="3">
            {
              migrations.map((item, index) =>
                <Box mt="3" key={index} className="pay-card setup-card">
                  <Tooltip content='Transaction hash of "Send transaction" transaction that has cross-chain relay fault and was initiated by this validator'>
                    <TextField.Root variant="surface" size="3" placeholder="Failed transaction hash" type="text" value={item.broadcastHash} onChange={(e) => setMigrations((prev) => prev.map((x, xi) => xi == index ? { ...x, broadcastHash: e.target.value } : x))} />
                  </Tooltip>
                  <Flex gap="2" align="center" mt="2">
                    <Box width="100%">
                      <Tooltip content="Account address of participant that must be replaced (migrated) by new randomly chosen participant">
                        <TextField.Root variant="surface" size="3" className="mono" placeholder="Participant to replace" type="text" value={item.participant} onChange={(e) => setMigrations((prev) => prev.map((x, xi) => xi == index ? { ...x, participant: e.target.value } : x))} />
                      </Tooltip>
                    </Box>
                    <button className="pct" onClick={() => setMigrations((prev) => prev.filter((_, xi) => xi != index))}>Cancel</button>
                  </Flex>
                </Box>
              )
            }
          </Box>
        }
      </Box>
    </Box>
  );
}

export default function ApprovePage() {
  const ownerAddress = AppData.getWalletAddress() || '';
  const [query] = useSearchParams();
  const [assets, setAssets] = useState<any[]>([]);
  const [asset, setAsset] = useState(-1);
  const [nonce, setNonce] = useState<BigNumber | null>();
  const [simulation, setSimulation] = useState<{ transaction: any, receipt: any, state: SummaryState } | null>(null);
  const [proMode, setProMode] = useState(false);
  const [paidGas, setPaidGas] = useState(false);
  const [gasPrice, setGasPrice] = useState('');
  const [gasLimit, setGasLimit] = useState('');
  const [simulationError, setSimulationError] = useState('');
  const [loadingTransaction, setLoadingTransaction] = useState(false);
  const [loadingGasPriceAndPrice, setLoadingGasPriceAndPrice] = useState(false);
  const [transactionData, setTransactionData] = useState<TransactionOutput | null>(null);
  const [program, setProgram] = useState<ApproveTransaction | null>(null);
  const [powProgress, setPowProgress] = useState<number | null>(null);
  const [sent, setSent] = useState<{ transaction: any, receipt: any, state: SummaryState } | null>();
  const [composed, setComposed] = useState<string | null>(null);
  const [blockchains, setBlockchains] = useState<any[]>([]);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [composeReady, setComposeReady] = useState(false);
  const navigate = useNavigate();
  const params = useMemo(() => {
    const packed = query.get('t') ?? query.get('transaction');
    let transaction: string | null = null;
    if (packed != null && packed.length > 0) {
      if (TextUtil.isHexEncoding(packed))
        transaction = packed;
      else {
        try {
          transaction = decodeTxParam(packed);
        } catch {
          transaction = null;
        }
      }
    }
    const notes = query.getAll('n').length > 0 ? query.getAll('n') : query.getAll('note');
    const icons = query.getAll('i').length > 0 ? query.getAll('i') : query.getAll('icon');
    return {
      transaction,
      compose: query.get('compose'),
      back: query.get('b') ?? query.get('back'),
      op: query.get('o') ?? query.get('op'),
      notes: notes.map((text, index) => {
        const name = icons[index] != null && icons[index].length > 0 ? icons[index] : null;
        return { text, path: name != null ? NOTE_ICONS[name] ?? null : null };
      }).filter((x) => x.text.length > 0)
    };
  }, [query]);
  const previewTransaction = useMemo((): any | null => {
    if ((program instanceof ApproveTransaction) && program.transaction != null)
      return program.transaction;

    return simulation?.transaction || null;
  }, [program, simulation]);
  const gasAsset = useMemo((): AssetId | null => {
    if (asset == -1)
      return null;

    const transactionAsset = assets[asset];
    return AssetId.fromHandle(transactionAsset.asset.chain);
  }, [assets, asset]);
  const maxFeeValue = useMemo((): BigNumber => {
    try {
      const price = new BigNumber(gasPrice.trim());
      if (!price.gte(0))
        return new BigNumber(0);
      
      const limit = new BigNumber(gasLimit.trim());
      if (!limit.gt(0) || !limit.isInteger())
        return new BigNumber(0);

      return price.multipliedBy(limit);
    } catch {
      return new BigNumber(0);
    }
  }, [gasPrice, gasLimit]);
  const sendingValue = useMemo((): BigNumber => {
    if (program instanceof ApproveTransaction && Array.isArray(previewTransaction?.to)) {
      return previewTransaction.to.reduce((value: BigNumber, item: any) => {
        try {
          const numeric = new BigNumber(item.value);
          return numeric.isFinite() && numeric.isPositive() ? value.plus(numeric) : value;
        } catch {
          return value;
        }
      }, new BigNumber(0));
    }
    return new BigNumber(0);
  }, [program, previewTransaction]);
  const programError = useMemo((): string | null => {
    if (program == null)
      return null;

    if (asset == -1)
      return 'Select paying asset';

    if (!program.hexMessage)
      return 'Specify the transaction data: paste it or use browse button';

    if (!program.transaction)
      return 'Invalid transaction data';

    return null;
  }, [asset, program]);
  const transactionError = useMemo((): string | null => {
    if (programError)
      return programError;

    try {
      const numeric = new BigNumber(gasPrice.trim());
      if (numeric.isNaN() || !numeric.gte(0))
        throw false;

      if (paidGas && !numeric.gt(0))
        return 'Required to pay for gas: specify the gas price (pro)';
    } catch {
      return '"Review action" to set gas price/limit';
    }
    
    try {
      const numeric = new BigNumber(gasLimit.trim());
      if (numeric.isNaN() || !numeric.gt(0) || !numeric.isInteger())
        throw false;
    } catch {
      return 'Invalid gas limit';
    }

    const payAsset = assets[asset];
    if (payAsset.asset.id != (gasAsset ? gasAsset.id : null)) {
      const gasAssetBalance = (gasAsset ? assets.find((v) => v.asset.id == gasAsset.id)?.balance : null) || new BigNumber(0);
      if (maxFeeValue.gt(gasAssetBalance))
        return `Not enough balance to pay for gas: ${UiUtil.toMoney(gasAsset, maxFeeValue)} required`;
      else if (sendingValue.gt(payAsset.balance))
        return `Not enough balance to spend: ${UiUtil.toMoney(gasAsset, payAsset.balance)} required`;
      return null;
    } else {
      const totalValue = maxFeeValue.plus(sendingValue);
      if (maxFeeValue.gt(payAsset.balance))
        return `Not enough balance to pay for gas: ${UiUtil.toMoney(gasAsset, maxFeeValue)} required`;
      else if (totalValue.gt(payAsset.balance))
        return `Not enough balance to spend: ${UiUtil.toMoney(gasAsset, totalValue)} required`;
      return null;
    }
  }, [programError, paidGas, gasPrice, gasLimit, gasAsset, maxFeeValue, sendingValue, assets, asset]);
  const activeTransaction = params.transaction ?? composed;
  const inCompose = params.compose != null;
  const inComposePre = inCompose && composed == null;
  const urlTransaction = activeTransaction != null && activeTransaction.length > 0;
  const onComposeState = useCallback((state: { error: string | null, ready: boolean }) => {
    setComposeError(state.error);
    setComposeReady(state.ready);
  }, []);
  const onComposedTransaction = useCallback((transaction: string | null) => {
    setComposed(transaction);
  }, []);
  const quietProgram = (program instanceof ApproveTransaction) && !urlTransaction && !program.hexMessage;
  const gasReviewHint = transactionError == '"Review action" to set gas price/limit';
  const buildTransaction = useCallback(async (options?: { prebuilt?: TransactionOutput, gasPrice?: BigNumber, gasLimit?: BigNumber, nonce?: BigNumber, nonceFresh?: boolean }): Promise<TransactionOutput | null> => {
    if (programError != null || loadingTransaction)
      return null;
    
    let resolvedNonce = options?.nonce ?? nonce;
    let nonceFresh = options?.nonceFresh === true && resolvedNonce != null && resolvedNonce.gte(0);
    setLoadingTransaction(true);
    try {
      const buildProgram = async (method: { type: Ledger.Transaction | Ledger.Commitment | Ledger.Unknown, args: { [key: string]: any } }) => {
        const output = await AppData.buildWalletTransaction({
          asset: new AssetId(assets[asset].asset.id),
          nonce: options?.prebuilt ? options.prebuilt.body.nonce.toString() : (resolvedNonce || undefined),
          gasPrice: options?.gasPrice ? options.gasPrice : gasPrice,
          gasLimit: options?.gasLimit ? options.gasLimit : (options?.prebuilt ? options.prebuilt.body.gasLimit.toString() : gasLimit),
          method: method
        }, { nonceFresh: nonceFresh && !options?.prebuilt });
        setNonce(new BigNumber(output.body.nonce.toString()));
        setTransactionData(output);
        if (program instanceof ApproveTransaction)
          await decodeApprovableTransaction(output.data, true);
        return output;
      };
      if (program instanceof ApproveTransaction && program.typename == 'route') {
        let powNonce = resolvedNonce;
        if (!powNonce?.gte(0)) {
          const latestNonce = await RPC.getNextAccountNonce(ownerAddress);
          powNonce = typeof latestNonce == 'string' ? new BigNumber(latestNonce, 16) : (latestNonce != null ? latestNonce : new BigNumber(0));
          setNonce(powNonce);
          resolvedNonce = powNonce;
          nonceFresh = true;
        }
        let powChallenge = await toPowChallenge(ownerAddress, powNonce, setPowProgress);
        const bridgeHash = new Uint256(program.transaction?.bridge_hash || 0);
        if (!bridgeHash.gt(0))
          throw new Error('Not a valid vault instance');

        const routingAddress: string = program.transaction?.routing_address || '';
        let includeRoutingAddress = routingAddress.length > 0;
        if (includeRoutingAddress) {
          try {
            const accounts = await RPC.getWitnessAccount(ownerAddress, assets[asset].asset, routingAddress);
            includeRoutingAddress = !accounts || !accounts.length;
          } catch { }
        }
        return await buildProgram({
          type: new Transactions.Route(),
          args: {
            powChallengeExtension: true,
            powChallengeBlockHash: powChallenge.blockHash,
            powChallengeSolution: powChallenge.solution,
            bridgeHash: bridgeHash,
            routingAddress: includeRoutingAddress ? routingAddress : ''
          }
        });
      } else if (program instanceof ApproveTransaction) {
        const type = new Ledger.Unknown();
        type.getType = (): number => program.type || 0;
        return await buildProgram({
          type: type,
          args: {
            typeless: program.instruction
          }
        });
      }
      
      throw new Error('bad program type');
    } finally {
      setLoadingTransaction(false);
    }
  }, [programError, loadingTransaction, assets, asset, nonce, gasPrice, gasLimit, program, ownerAddress]);
  const calculateTransactionGas = useCallback(async (percentile: number) => {
    if (programError || loadingGasPriceAndPrice)
      return false;
    
    setLoadingGasPriceAndPrice(true);
    setSimulationError('');
    try {
    let presetGasPrice = new BigNumber(-1);
    let presetGasLimit = new BigNumber(-1);
    try {
      const gas = await RPC.getGasPrice(new AssetId(assets[asset].asset.id), percentile);
      if (!gas)
        throw false;
      
      setPaidGas(gas.paid);
      if (gas.paid && !gas.price.gt(0)) {
        gas.price = new BigNumber(Chain.policy.MIN_GAS_PRICE);
      }

      presetGasPrice = gas.price;
      presetGasPrice = presetGasPrice != null && BigNumber.isBigNumber(presetGasPrice) && presetGasPrice.gte(0) ? presetGasPrice : new BigNumber(0);
    } catch { }
    
    let resolvedNonce: BigNumber | null = null;
    try {
      let output = await buildTransaction({ gasPrice: presetGasPrice });
      if (output == null)
        return false;

      resolvedNonce = new BigNumber(output.body.nonce.toString());

      if (!presetGasPrice.gt(0) && output.data.length / 2 > Chain.policy.ZERO_GAS_PRICE_SIZE_LIMIT) {
        presetGasPrice = new BigNumber(Chain.policy.MIN_GAS_PRICE);
        output = await buildTransaction({ gasPrice: presetGasPrice, nonce: resolvedNonce, nonceFresh: true });
        if (output == null)
          return false;

        resolvedNonce = new BigNumber(output.body.nonce.toString());
      }

      let receipt = await RPC.simulateTransaction(output.data);
      presetGasLimit = receipt ? typeof receipt.relative_gas_use == 'string' ? new BigNumber(receipt.relative_gas_use, 16) : (BigNumber.isBigNumber(receipt.relative_gas_use) ? receipt.relative_gas_use : new BigNumber(-1)) : new BigNumber(-1);
      if (presetGasLimit.lt(0)) {
        AlertBox.open(AlertType.Error, 'Failed to fetch transaction gas limit');
      } else if (receipt != null && receipt.events != null) {
        let transaction: any = null;
        try {
          const preview = await RPC.decodeTransaction(output.data);
          transaction = preview.transaction || null;
        } catch (exception) {
          AlertBox.open(AlertType.Error, 'Failed to decode transaction: ' + (exception as Error).message);
        }
        setSimulation({ transaction: transaction, receipt: receipt, state: EventResolver.calculateSummaryState(receipt.events) });
      }
    } catch (exception) {
      const message = (exception as Error).message;
      const stacktrace = message.match(/\n  #\d+ at \S+:\d+:\d+ in /);
      const fullErrorMessage = (typeof stacktrace?.index == 'number' && stacktrace.index > 0 ? message.substring(0, stacktrace.index) : message);
      AlertBox.open(AlertType.Error, 'Simulation failed: ' + fullErrorMessage);
      setSimulationError(fullErrorMessage[0].toUpperCase() + fullErrorMessage.substring(1));
    }
    
    try {
      if (presetGasPrice.gte(0) && presetGasLimit.gte(0)) {
        await buildTransaction({
          gasPrice: presetGasPrice,
          gasLimit: presetGasLimit,
          nonce: resolvedNonce ?? undefined,
          nonceFresh: resolvedNonce != null
        });
      }
    } catch { }
    
    setGasPrice(presetGasPrice.gte(0) ? ByteUtil.bigNumberToString(presetGasPrice) : '');
    setGasLimit(presetGasLimit.gte(0) ? ByteUtil.bigNumberToString(presetGasLimit) : '');
    return true;
    } finally {
      setLoadingGasPriceAndPrice(false);
    }
  }, [loadingGasPriceAndPrice, programError, loadingTransaction, nonce, assets, asset, program, buildTransaction]);
  const submitTransaction = useCallback(async () => {
    let output: TransactionOutput | null = null;
    try {
      output = await buildTransaction();
    } catch (exception) {
      AlertBox.open(AlertType.Error, 'Cannot build transaction: ' + (exception as Error).message);
      return false;
    }

    if (output == null) {
      AlertBox.open(AlertType.Error, 'Cannot build transaction');
      return false;
    }

    const built = output;
    setLoadingTransaction(true);
    try {
      const hash = await RPC.submitTransaction(built.data);
      if (hash != null) {
        invalidateBalances();
        if (AppData.approveTransaction) {
          AppData.approveTransaction({ hash: new Uint256(hash), message: ByteUtil.hexStringToUint8Array(built.data), signature: built.body.signature });
        }

        setNonce(null);
        setSimulation((prev) => {
          setSent(prev ? {
            transaction: { ...prev.transaction, hash: built.hash },
            receipt: built.receipt || prev.receipt,
            state: EventResolver.calculateSummaryState((built.receipt || prev.receipt)?.events)
          } : null);
          return null;
        });
        setSimulationError('');
        setGasPrice('');
        setGasLimit('');
        setTransactionData(null);
      } else {
        AlertBox.open(AlertType.Error, 'Failed to send transaction!');
      }  
    } catch (exception) {
      const message = (exception as Error).message;
      AlertBox.open(AlertType.Error, 'Failed to send transaction: ' + message);

      const clue = message.toLowerCase();
      if (clue.indexOf('anti-spam')) {
        setProMode(true);
      } else if (clue.indexOf('expired')) {
        powChallengeCache = null;
      }
    }
    setLoadingTransaction(false);
    return true;
  }, [loadingTransaction, transactionError, loadingTransaction, nonce, assets, asset, program, buildTransaction]);
  const parseTransactionData = useCallback(async (data: string): Promise<{ result: ApproveTransaction, asset: AssetId | null }> => {
    const result = new ApproveTransaction();
    result.hexMessage = data;
    const body = AppData.decodeTransaction(data);
    const preview = await RPC.decodeTransaction(data);
    if (!preview || !preview.transaction)
      throw new Error('Failed to decode transaction');

    result.transaction = preview.transaction;
    result.type = body.type;
    result.typename = body.typename;
    result.instruction = body.instruction;
    return { result, asset: body.asset };
  }, []);
  const decodeApprovableTransaction = useCallback(async (data: string, applyOnlyIfSuccessful: boolean, silent?: boolean): Promise<void> => {
    const result = new ApproveTransaction();
    result.hexMessage = data;
    try {
      const parsed = await parseTransactionData(data);
      let assetIndex = assets.findIndex((item) => item.asset.id == parsed.asset?.id);
      if (assetIndex == -1) {
        setAssets([{ asset: parsed.asset, balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0) }, ...assets]);
        assetIndex = 0;
      }

      setAsset(assetIndex);
      result.transaction = parsed.result.transaction;
      result.type = parsed.result.type;
      result.typename = parsed.result.typename;
      result.instruction = parsed.result.instruction;
    } catch (exception: any) {
      if (!silent)
        AlertBox.open(AlertType.Error, exception.message);
    }
    if (!applyOnlyIfSuccessful || result.transaction != null)
      setProgram(result);
  }, [assets, parseTransactionData]);
  useEffectAsync(async () => {
    if (!AppData.isWalletReady())
      return;
    
    setSimulation(null);
    setSimulationError('');
    setNonce(null);
    setGasPrice('');
    setGasLimit('');
    setTransactionData(null);

    let parsed: { result: ApproveTransaction, asset: AssetId | null } | null = null;
    if (urlTransaction) {
      try {
        parsed = await parseTransactionData(activeTransaction!);
      } catch (exception: any) {
        const failed = new ApproveTransaction();
        failed.hexMessage = activeTransaction!;
        parsed = { result: failed, asset: null };
        AlertBox.open(AlertType.Error, exception.message);
      }
    }

    let assetData: any[] = [];
    try {
      assetData = await fetchBalances(ownerAddress + ':' + AppData.getNetwork(), ownerAddress);
    } catch { }

    const initial = { asset: new AssetId(), balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0) }
    if (assetData.findIndex((item) => item.asset.chain == initial.asset.chain) == -1) {
      assetData = [initial, ...assetData];
    }

    let assetIndex = assetData.findIndex((item) => item.asset.chain == initial.asset.chain);
    let txAsset = parsed != null ? parsed.asset : null;
    if (txAsset == null && params.compose == 'send') {
      const seed = query.get('asset');
      if (seed != null && seed.length > 0) {
        try {
          txAsset = new AssetId(seed);
        } catch {
          txAsset = null;
        }
      }
    }
    if (txAsset != null) {
      const target = txAsset;
      assetIndex = assetData.findIndex((item) => item.asset.id == target.id);
      if (assetIndex == -1) {
        assetData = [{ asset: target, balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0) }, ...assetData];
        assetIndex = 0;
      }
    }

    setAssets(assetData.map(x => ({ ...x, contractAddress: Whitelist.contractAddressOf(x.asset) })));
    setAsset(assetIndex);
    setProgram(parsed != null ? parsed.result : new ApproveTransaction());
  }, [query]);
  useEffectAsync(async () => {
    if (!inCompose || params.transaction != null)
      return;
    
    if (composed == null) {
      setProgram(new ApproveTransaction());
      return;
    }

    setSimulation(null);
    setSimulationError('');
    setGasPrice('');
    setGasLimit('');
    setTransactionData(null);

    try {
      const parsed = await parseTransactionData(composed);
      setProgram(parsed.result);
    } catch {
      const failed = new ApproveTransaction();
      failed.hexMessage = composed;
      setProgram(failed);
    }
  }, [composed]);
  useEffect(() => {
    if (params.compose != null && params.transaction == null) {
      setComposed(null);
      setComposeError(null);
      setComposeReady(false);
    }
    if (params.compose == 'setup' && blockchains.length == 0)
      RPC.getBlockchains().then((x) => setBlockchains(x || [])).catch(() => setBlockchains([]));
  }, [query]);
  useEffect(() => {
    powChallengeCache = null;
    return () => {
      if (AppData.approveTransaction) {
        AppData.approveTransaction(null);
      }
    }
  }, []);
  usePageTitle(asset != -1 && assets[asset] != null ? 'Approve ' + UiUtil.toAssetSymbol(assets[asset].asset) + ' action' : 'Confirm Transaction');

  if (!AppData.isWalletReady() || query.has('add') || query.has('import')) {
    return <WalletGate />;
  } else if (sent != null) {
    return (
      <Box>
        <Box mt="2" mb="6">
          <Flex mb="4" gap="3" direction="column" justify="center" align="center">
            <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--lime-solid)', color: 'var(--ink)', display: 'grid', placeItems: 'center' }}>
              <Icon path={mdiCheckBold} size={2}></Icon>
            </div>
            <Heading size="6">Transaction sent!</Heading>
          </Flex>
          <TransactionView variant="row" ownerAddress={ownerAddress} transaction={sent.transaction} receipt={sent.receipt || undefined} state={sent.state || undefined} preview="Transaction accepted"></TransactionView>
          {
            Array.isArray(sent.transaction.transactions) && sent.transaction.transactions.map((subtransaction: any, index: number) =>
              <Box style={{ marginTop: 14 }} key={subtransaction.action.hash + index.toString()}>
                <TransactionView variant="row" ownerAddress={ownerAddress} transaction={subtransaction.action} preview={'Internal transaction #' + (index + 1).toString()}></TransactionView>
              </Box>
            )
          }
        </Box>
        <Button className="btn-brand btn-block" size="4" onClick={() => navigate(params.back ? params.back : '/')}>Back to work</Button>
      </Box>
    );
  }

  return (
    <Box>
      <WalletHead address={ownerAddress} self={true} search="explorer" hideExplorer>
        <Tooltip content="Advanced mode">
          <button className="icon-btn on-page" aria-label="Advanced mode" style={proMode ? { background: 'var(--lime-dim)', color: 'var(--lime)' } : undefined} onClick={() => setProMode(!proMode)}>
            <Icon path={mdiProfessionalHexagon} size={0.9}></Icon>
          </button>
        </Tooltip>
      </WalletHead>
      <Box className="rt-Card" style={{ padding: 20, borderRadius: 'var(--r-lg)' }}>
        <Select.Root size="3" value={asset.toString()} onValueChange={(value) => setAsset(parseInt(value))}>
          <Select.Trigger variant="surface" placeholder="Paying with asset" style={{ width: '100%' }} className={asset >= 0 || !assets.length ? undefined : 'shadow-rainbow-animation'}>
          </Select.Trigger>
          <Select.Content variant="soft">
            <Select.Group>
              <Select.Item value="-1" disabled={true}>Paying with asset</Select.Item>
              {
                assets.map((item, index) =>
                  <Select.Item key={item.asset.id + '_select'} value={index.toString()}>
                    <Flex align="center" gap="2">
                      <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                      <Flex gap="2" align="center">
                        <Text size="4">{ UiUtil.toMoney(null, item.balance) }</Text>
                        <AssetName asset={item.asset} size="4" badgeSize={0.8} badgeOffset={4} symbol={true}></AssetName>
                      </Flex>
                    </Flex>
                  </Select.Item>
                )
              }
            </Select.Group>
          </Select.Content>
        </Select.Root>
        {
          proMode && asset != -1 && typeof assets[asset].contractAddress == 'string' &&
          <Box width="100%" mt="3">
            <Tooltip content="Contract address of a token that was matched against public whitelist">
              <TextField.Root size="3" type="text" color="red" value={'Token: ' + UiUtil.toAddress(assets[asset].contractAddress, 12)} readOnly={true} />
            </Tooltip>
          </Box>
        }
        {
          inCompose &&
          (
            params.compose == 'setup' ?
            <SetupForm blockchains={blockchains} onCompose={onComposedTransaction} onStateChange={onComposeState} /> :
            <PayForm assets={assets} asset={asset} initialAddress={query.get('address') != null && query.get('address')!.length > 0 ? query.get('address')! : undefined} initialVault={query.get('vault') != null && query.get('vault')!.length > 0 ? query.get('vault')! : undefined} onCompose={onComposedTransaction} onStateChange={onComposeState} />
          )
        }
        {
          params.notes.length > 0 &&
          <Box className="tx-notes" mt="3">
            {
              params.op != null && params.op.length > 0 &&
              <div className="tx-note-op">{params.op}</div>
            }
            {params.notes.map((note, index) =>
              <div className="tx-note" key={index}>
                {
                  note.path != null &&
                  <span className="tx-note-ico"><Icon path={note.path} size={0.9}></Icon></span>
                }
                <span className="tx-note-text">{note.text}</span>
              </div>)
            }
          </Box>
        }
        {
          asset != -1 && params.compose == null && !urlTransaction && (program instanceof ApproveTransaction) &&
          <Flex justify="between" mt="3" gap="1">
            <Box width="100%">
              <form action="" onSubmit={(e) => {
                e.preventDefault();
                if (program instanceof ApproveTransaction && program.hexMessage.length > 0)
                  decodeApprovableTransaction(program.hexMessage, true);
              }}>
                <Tooltip content="Paste prebuilt transaction data or load it from a file">
                  <TextField.Root size="3" placeholder="Raw transaction data" type="text" value={program.hexMessage} onChange={(e) => {
                    const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                    copy.hexMessage = e.target.value;
                    copy.transaction = null;
                    copy.type = null;
                    copy.typename = null;
                    copy.instruction = null;
                    setProgram(copy);
                  }} onBlur={() => {
                    if (program instanceof ApproveTransaction && program.transaction == null && program.hexMessage.length > 0 && TextUtil.isHexEncoding(program.hexMessage))
                      decodeApprovableTransaction(program.hexMessage, true, true);
                  }} />
                </Tooltip>
              </form>
            </Box>
            <Button size="3" variant="surface" style={{ height: 'var(--space-7)' }} onClick={async () => {
              try {
                const result = await AppData.openFile('');
                if (result != null) {
                  const data = ByteUtil.uint8ArrayToByteString(result);
                  await decodeApprovableTransaction(TextUtil.isHexEncoding(data) ? data : ByteUtil.uint8ArrayToHexString(result), false);
                }
              } catch { }
            }}>Browse</Button>
          </Flex>
        }
        {
          asset != -1 && !proMode && gasLimit.length > 0 && gasPrice.length > 0 &&
          <div className="dl fx-in" style={{ padding: '0 6px', marginTop: 6 }}>
            <div className="dl-row"><span className="dl-k">Gas limit</span><span className="dl-v num">{ new BigNumber(gasLimit).toNumber().toLocaleString() } units</span></div>
            <div className="dl-row"><span className="dl-k">Fee paid</span><span className="dl-v num">{ UiUtil.toMoney(gasAsset, maxFeeValue) }</span></div>
          </div>
        }
        {
          proMode &&
          <Box style={{ marginTop: 12 }}>
            <Flex px="1" align="center" justify="between" gap="2" mb="2">
              <Heading size="4">Advanced mode</Heading>
              <IconButton variant="soft" color="indigo" size="2" onClick={() => {
                navigator.clipboard.writeText(JSON.stringify(toSimpleTransaction(transactionData), null, 4));
                AlertBox.open(AlertType.Info, 'Transaction JSON data copied!')
              }}>
                <Icon path={mdiCodeJson} size={1}></Icon>
              </IconButton>
            </Flex>
            <Tooltip content="Setting a custom nonce is helpful when transaction is stuck in pending state, setting the same nonce may replace it">
              <TextField.Root mt="3" mb="3" size="3" placeholder="Custom account nonce" type="number" disabled={loadingGasPriceAndPrice} value={nonce?.toString() || ''} onChange={(e) => {
                const value = TextUtil.toValue(nonce?.toString() || '', e.target.value);
                try {
                  const numeric = new BigNumber(value);
                  if (!numeric.gte(0))
                    throw false;

                  setNonce(numeric.integerValue());
                } catch {
                  setNonce(null);
                }
              }} />
            </Tooltip>
            <Tooltip content="Higher gas price increases transaction priority">
              <TextField.Root mt="3" mb="3" size="3" placeholder={"Custom gas price in " + UiUtil.toAssetSymbol(gasAsset || new AssetId())} type="number" disabled={loadingGasPriceAndPrice} value={gasPrice} onChange={(e) => setGasPrice(e.target.value)} />
            </Tooltip>
            <Tooltip content="Gas limit caps max transaction cost">
              <TextField.Root mb="3" size="3" placeholder="Custom gas limit" type="number" disabled={loadingGasPriceAndPrice} value={gasLimit} onChange={(e) => setGasLimit(e.target.value)} />
            </Tooltip>
            <Flex gap="2">
              <Box width="100%">
                <Tooltip content="Max possible transaction fee">
                  <TextField.Root size="3" placeholder="Max fee value" readOnly={true} value={gasPrice.length > 0 && gasLimit.length > 0 ? 'Pay up to ' + UiUtil.toMoney(gasAsset, maxFeeValue) + ' in fees' : 'Fee to be estimated'} onClick={() => {
                    navigator.clipboard.writeText(maxFeeValue.toString());
                    AlertBox.open(AlertType.Info, 'Value copied!')
                  }}/>
                </Tooltip>
              </Box>
              <DropdownMenuAuto props={{ programError, loadingTransaction, loadingGasPriceAndPrice, calculateTransactionGas }} />
            </Flex>
            {
              sendingValue.gt(0) && gasAsset?.id == assets[asset].asset.id && maxFeeValue.dividedBy(sendingValue).multipliedBy(100).toNumber() > 40.0 &&
              <Flex className="fx-in" justify="center" pt="4">
                <Text color="yellow" size="2" weight="medium">Warning: transaction fee may cost up to {maxFeeValue.dividedBy(sendingValue).multipliedBy(100).toNumber().toFixed(2)}% of paying value</Text>
              </Flex>
            }
          </Box>
        }
      </Box>
      {
        previewTransaction != null &&
        <Box className="fx-in" style={{ marginTop: 14 }}>
          <TransactionView variant="row" ownerAddress={ownerAddress} transaction={previewTransaction} receipt={simulation?.receipt || undefined} state={simulation?.state || undefined} preview={true}></TransactionView>
          {
            Array.isArray(previewTransaction.transactions) && previewTransaction.transactions.map((subtransaction: any, index: number) =>
              <Box style={{ marginTop: 14 }} key={subtransaction.action.hash + index.toString()}>
                <TransactionView variant="row" ownerAddress={ownerAddress} transaction={subtransaction.action} preview={'Internal transaction #' + (index + 1).toString()}></TransactionView>
              </Box>
            )
          }
        </Box>
      }
      {
        powProgress != null &&
        <Box className="fx-in" pt="4" px="3">
          <Progress value={powProgress} size="3" color="jade" />
          <Flex pt="2" gap="1" justify="center" align="center">
            <Icon path={mdiShovel} size={0.6} />
            <Text style={{ whiteSpace: 'pre-wrap' }} size="1">Solving the captcha { powProgress.toFixed(1) }%</Text>
          </Flex>
        </Box>
      }
      {
        inComposePre ?
          composeError != null ?
          <div className="callout err fx-in" style={{ marginTop: 14 }}>
            <Icon path={mdiAlertCircleOutline} size={1} />
            <span>{ composeError }</span>
          </div> : null
          :
        !quietProgram && (programError || simulationError || (transactionError && !gasReviewHint)) ?
        <div className="callout err fx-in" style={{ marginTop: 14 }}>
          <Icon path={mdiAlertCircleOutline} size={1} />
          <span>{ programError || simulationError || transactionError }</span>
        </div> : null
      }
      {
        inComposePre ?
        <>
          <Flex direction="column" gap="2" mt="6">
            <Button className="btn-brand btn-block" size="4" disabled={composeError != null || !composeReady || asset == -1}>Review action</Button>
          </Flex>
          <p className="tiny" style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-3)' }}>Next: review fees and submit</p>
        </> :
        <>
          <Flex direction="column" gap="2" mt="6">
            <Button className="btn-brand btn-block" size="4" disabled={!!programError} loading={loadingGasPriceAndPrice || loadingTransaction} onClick={() => transactionError ? calculateTransactionGas(0.60) : submitTransaction()}>
              { transactionError ? (simulationError ? 'Retry action' : 'Review action') : 'Submit action' }
            </Button>
            {
              !transactionError &&
              <Button variant="ghost" color="gray" style={{ alignSelf: 'center' }} onClick={() => {
                setSimulation(null);
                setSimulationError('');
                setGasPrice('');
                setGasLimit('');
              }}>Back to review</Button>
            }
          </Flex>
          <p className="tiny" style={{ textAlign: 'center', marginTop: 12, color: gasReviewHint ? 'var(--warn)' : 'var(--text-3)' }}>{ gasReviewHint ? '"Review action" to set gas price/limit' : 'Signed locally · broadcast to the P2P network' }</p>
        </>
      }
    </Box>
  )
}
export const ssr: SsrPage = {
  meta() {
    return useSsrPageMeta({ title: 'Confirm Transaction', description: 'Transaction approval screen of the Tangent wallet.', robots: 'noindex,nofollow', canonical: null });
  }
};
