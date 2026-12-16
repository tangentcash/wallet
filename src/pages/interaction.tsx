import { mdiAlertCircleOutline, mdiCheckBold, mdiCodeJson, mdiProfessionalHexagon, mdiShovel } from "@mdi/js";
import { Box, Button, DropdownMenu, Flex, Heading, IconButton, Progress, Select, Text, TextField, Tooltip } from "@radix-ui/themes";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useEffectAsync } from "../core/react";
import { useNavigate, useSearchParams } from "react-router";
import { AlertBox, AlertType } from "../components/alert";
import { AssetId, ByteUtil, Chain, Signing, Uint256, Hashsig, Pubkeyhash, Pubkey, Seckey, Pow256 } from "tangentsdk/algorithm";
import { SummaryState, EventResolver, RPC, TransactionOutput } from "tangentsdk/rpc";
import { Whitelist } from "tangentsdk/whitelist";
import { UiUtil } from "tangentsdk/ui";
import { Ledger, Transactions } from "tangentsdk/schema";
import { TextUtil } from "tangentsdk/text";
import { AppData, useSsrPageMeta, type SsrPage } from "../core/app";
import { decodeTxParam } from "../core/utils";
import { AssetImage } from "../components/asset-image";
import { AssetName } from "../components/asset-name";
import { TransactionView } from "../components/transaction";
import WalletGate from "../components/gate";
import WalletHead from "../components/wallet-head";
import BigNumber from "bignumber.js";
import Icon from "../components/icon";
import { mdiBookPlus, mdiBookRemove, mdiCashPlus, mdiCashRefund, mdiSwapHorizontalVariant, mdiWater, mdiWaterOff } from "@mdi/js";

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

// The page remounts fully when wallet state changes (unlock triggers an app-wide re-render) and
// dev mode double-mounts effects; both would fire a duplicate getaccountbalances. Coalesce onto a
// single in-flight request and serve briefly-cached results so a remount does not refetch.
// Keyed by address + network; explicitly invalidated once this page broadcasts a transaction.
const BALANCES_FRESH_MS = 5000;
let balancesCache: { key: string, time: number, data: any[] } | null = null;
const balancesPending = new Map<string, Promise<any[]>>();
let balancesGeneration = 0;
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

export class ApproveTransaction {
  hexMessage: string = '';
  transaction: any = null;
  type: number | null = null;
  typename: string | null = null;
  instruction: Uint8Array | null = null;
}

let powChallengeCache: { blockHash: Uint256, solution: number } | null = null;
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

export default function InteractionPage() {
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
  const urlTransaction = params.transaction != null && params.transaction.length > 0;
  const quietProgram = (program instanceof ApproveTransaction) && !urlTransaction && !program.hexMessage;
  const gasReviewHint = transactionError == '"Review action" to set gas price/limit';
  const buildTransaction = useCallback(async (options?: { prebuilt?: TransactionOutput, gasPrice?: BigNumber, gasLimit?: BigNumber, nonce?: BigNumber, nonceFresh?: boolean }): Promise<TransactionOutput | null> => {
    if (programError || loadingTransaction)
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
        setLoadingTransaction(false);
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
        let args: any = {
          powChallengeExtension: true,
          powChallengeBlockHash: powChallenge.blockHash,
          powChallengeSolution: powChallenge.solution,
          bridgeHash: bridgeHash,
          routingAddress: includeRoutingAddress ? routingAddress : ''
        };
        return await buildProgram({
          type: new Transactions.Route(),
          args: args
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
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
      setLoadingTransaction(false);
      return null;
    }
  }, [programError, loadingTransaction, assets, asset, nonce, gasPrice, gasLimit, program, ownerAddress]);
  const calculateTransactionGas = useCallback(async (percentile: number) => {
    if (programError || loadingGasPriceAndPrice)
      return false;
    
    let presetGasPrice = new BigNumber(-1);
    let presetGasLimit = new BigNumber(-1);
    setLoadingGasPriceAndPrice(true);
    setSimulationError('');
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
      if (!output)
        throw new Error('cannot build transaction');
      resolvedNonce = new BigNumber(output.body.nonce.toString());

      if (!presetGasPrice.gt(0) && output.data.length / 2 > Chain.policy.ZERO_GAS_PRICE_SIZE_LIMIT) {
        presetGasPrice = new BigNumber(Chain.policy.MIN_GAS_PRICE);
        output = await buildTransaction({ gasPrice: presetGasPrice, nonce: resolvedNonce, nonceFresh: true });
        if (!output)
          throw new Error('cannot build transaction');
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
    setLoadingGasPriceAndPrice(false);
    return true;
  }, [loadingGasPriceAndPrice, programError, loadingTransaction, nonce, assets, asset, program, buildTransaction]);
  const submitTransaction = useCallback(async () => {
    if (loadingTransaction)
      return false;

    const output = await buildTransaction();
    if (!output) {
      AlertBox.open(AlertType.Error, 'Cannot build transaction');
      return false;
    }

    setLoadingTransaction(true);
    try {
      const hash = await RPC.submitTransaction(output.data);
      if (hash != null) {
        invalidateBalances();
        if (AppData.approveTransaction) {
          AppData.approveTransaction({ hash: new Uint256(hash), message: ByteUtil.hexStringToUint8Array(output.data), signature: output.body.signature });
        }

        setNonce(null);
        setSimulation((prev) => {
          setSent(prev ? {
            transaction: { ...prev.transaction, hash: output.hash },
            receipt: output.receipt || prev.receipt,
            state: EventResolver.calculateSummaryState((output.receipt || prev.receipt)?.events)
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
        parsed = await parseTransactionData(params.transaction!);
      } catch (exception: any) {
        const failed = new ApproveTransaction();
        failed.hexMessage = params.transaction!;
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
    const txAsset = parsed != null ? parsed.asset : null;
    if (txAsset != null) {
      assetIndex = assetData.findIndex((item) => item.asset.id == txAsset.id);
      if (assetIndex == -1) {
        assetData = [{ asset: txAsset, balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0) }, ...assetData];
        assetIndex = 0;
      }
    }

    setAssets(assetData.map(x => ({ ...x, contractAddress: Whitelist.contractAddressOf(x.asset) })));
    setAsset(assetIndex);
    setProgram(parsed != null ? parsed.result : new ApproveTransaction());
  }, [query]);
  useEffect(() => {
    powChallengeCache = null;
    return () => {
      if (AppData.approveTransaction) {
        AppData.approveTransaction(null);
      }
    }
  }, []);
  useEffect(() => {
    AppData.setTitle('Approve' + (asset != -1 && assets[asset] != null ? ' ' + UiUtil.toAssetSymbol(assets[asset].asset) : '') + ' action');
  }, [asset, assets]);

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
              <Box mt="4" key={subtransaction.action.hash + index.toString()}>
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
        {
          params.notes.length > 0 &&
          <Box className="tx-notes" mb="3">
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
          asset != -1 && (program instanceof ApproveTransaction) && urlTransaction ?
          <Box mt="3">
            <Tooltip content="Original approval transaction data (hex or binary)">
              <TextField.Root size="3" placeholder="Raw transaction data" type="text" value={'Data: ' + UiUtil.toAddress(program.hexMessage, 12)} readOnly={true} />
            </Tooltip>
          </Box> :
          asset != -1 && (program instanceof ApproveTransaction) &&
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
          <div className="dl" style={{ padding: '0 6px', marginTop: 6 }}>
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
              <Flex justify="center" pt="4">
                <Text color="yellow" size="2" weight="medium">Warning: transaction fee may cost up to {maxFeeValue.dividedBy(sendingValue).multipliedBy(100).toNumber().toFixed(2)}% of paying value</Text>
              </Flex>
            }
          </Box>
        }
      </Box>
      {
        previewTransaction != null &&
        <Box mt="4">
          <TransactionView variant="row" ownerAddress={ownerAddress} transaction={previewTransaction} receipt={simulation?.receipt || undefined} state={simulation?.state || undefined} preview={true}></TransactionView>
          {
            Array.isArray(previewTransaction.transactions) && previewTransaction.transactions.map((subtransaction: any, index: number) =>
              <Box mt="4" key={subtransaction.action.hash + index.toString()}>
                <TransactionView variant="row" ownerAddress={ownerAddress} transaction={subtransaction.action} preview={'Internal transaction #' + (index + 1).toString()}></TransactionView>
              </Box>
            )
          }
        </Box>
      }
      {
        powProgress != null &&
        <Box pt="4" px="3">
          <Progress value={powProgress} size="3" color="jade" />
          <Flex pt="2" gap="1" justify="center" align="center">
            <Icon path={mdiShovel} size={0.6} />
            <Text style={{ whiteSpace: 'pre-wrap' }} size="1">Solving the captcha { powProgress.toFixed(1) }%</Text>
          </Flex>
        </Box>
      }
      {
        !quietProgram && (programError || simulationError || (transactionError && !gasReviewHint)) ?
        <div className="callout err" style={{ marginTop: 8 }}>
          <Icon path={mdiAlertCircleOutline} size={1} />
          <span>{ programError || simulationError || transactionError }</span>
        </div> : null
      }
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
    </Box>
  )
}

export const ssr: SsrPage = {
  meta() {
    return useSsrPageMeta({ title: 'Confirm Transaction', description: 'Transaction approval screen of the Tangent wallet.', robots: 'noindex,nofollow' });
  }
};
