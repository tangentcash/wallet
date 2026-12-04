import { mdiAlertCircleOutline, mdiArrowLeft, mdiCheckBold, mdiCodeJson, mdiMinus, mdiOpenInNew, mdiPlus, mdiProfessionalHexagon, mdiShovel, mdiTimelapse } from "@mdi/js";
import { Box, Button, Callout, Checkbox, DropdownMenu, Flex, Heading, IconButton, Progress, SegmentedControl, Select, Spinner, Switch, Text, TextField, Tooltip } from "@radix-ui/themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEffectAsync } from "../core/react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router";
import { AlertBox, AlertType } from "../components/alert";
import { AssetId, ByteUtil, Chain, Signing, Uint256, Hashsig, Pubkeyhash, Pubkey, Seckey, Pow256 } from "tangentsdk/algorithm";
import { SummaryState, EventResolver, RPC, TransactionOutput } from "tangentsdk/rpc";
import { Whitelist } from "tangentsdk/whitelist";
import { UiUtil } from "tangentsdk/ui";
import { Assetlist } from "tangentsdk/assetlist";
import { Ledger, Transactions } from "tangentsdk/schema";
import { TextUtil } from "tangentsdk/text";
import { AppData } from "../core/app";
import { AppStorage, StorageField } from "../core/storage";
import { AssetImage } from "../components/asset-image";
import { AssetName } from "../components/asset-name";
import { TransactionView } from "../components/transaction";
import Icon from "../components/icon";
import BigNumber from "bignumber.js";

export class ProgramTransfer {
  to: { address: string, value: string }[] = [];
}

export class ProgramSetup {
  assets: { asset: AssetId, policy: string }[] = []
  blockProduction: 'standby' | 'enable' | 'disable' = 'standby';
  blockProductionStake: string = '';
  bridgeParticipation: 'standby' | 'enable' | 'disable' = 'standby';
  bridgeParticipationStake: string = '';
  migrations: {
    broadcastHash: string,
    participant: string
  }[] = [];
  attestations: {
    asset: AssetId,
    stake: string | null,
    minFee: string
  }[] = [];
  attestationReservations: Set<string> = new Set<string>();
  bridges: {
    asset: AssetId,
    securityLevel: string,
    feeRate: string,
  }[] = [];
  bridgeReservations: Set<string> = new Set<string>();
}

export class ProgramRoute {
  routing: { chain: string, policy: string }[] = [];
  routingAddress: string = '';
  publicKey: string = '';
  signature: string = '';
  nonce: string = '';
  ownershipProof: boolean = false;
}

export class ProgramWithdraw {
  routing: { chain: string, policy: string }[] = [];
  address: string = '';
  value: string = '';
  fee: BigNumber | null = null;
  feeMode: 'standard' | 'custom' = 'standard';
  quote: { chain: string, signature: string, fee: BigNumber, expiryBlockNumber: BigNumber } | null = null;
}

export class ProgramAnticast {
    broadcastHash: string = '';
    attestateHash: string = '';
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

export default function InteractionPage() {
  const location = useLocation();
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
  const [program, setProgram] = useState<ProgramTransfer | ProgramSetup | ProgramRoute | ProgramWithdraw | ProgramAnticast | ApproveTransaction | null>(null);
  const [powProgress, setPowProgress] = useState<number | null>(null);
  const [sent, setSent] = useState<{ transaction: any, receipt: any, state: SummaryState } | null>();
  const navigate = useNavigate();
  const params = useMemo(() => ({
    type: query.get('type'),
    asset: query.get('asset'),
    vault: query.get('vault'),
    broadcast: query.get('broadcast'),
    attestate: query.get('attestate'),
    address: query.get('address'),
    fee: query.get('fee'),
    transaction: query.get('transaction'),
    back: query.get('back'),
    note: query.get('note')
  }), [query]);
  const [feeQuoteLoading, setFeeQuoteLoading] = useState(false);
  const [feeQuoteTip, setFeeQuoteTip] = useState<BigNumber | null>(null);
  const feeModeAutoTuned = useRef<number>(-1);
  const feeQuoteBusy = useRef<boolean>(false);
  const programRef = useRef(program);
  programRef.current = program;
  const lastQuoteLevel = useRef<number | null>(null);
  const quoteLevelOf = (value: string): number | null => {
    const numeric = new BigNumber((value || '').trim());
    if (!numeric.isFinite() || !numeric.gt(0))
      return null;
    return Math.max(1, Math.ceil(Math.log10(numeric.toNumber())) + 2);
  };
  const toFeeQuantity = (value: any): BigNumber => {
    if (BigNumber.isBigNumber(value))
      return value as BigNumber;
    if (typeof value == 'string' && value.length > 2 && value.startsWith('0x'))
      return new BigNumber(value.substring(2), 16);
    return new BigNumber(value == null || value == '' ? 0 : value);
  };
  const refreshFeeQuote = useCallback(async (retries: number = 0) => {
    if (asset == -1 || assets[asset] == null || feeQuoteBusy.current)
      return;
    feeQuoteBusy.current = true;
    setFeeQuoteLoading(true);
    let standardFee: BigNumber | null = null;
    try {
      const numeric = new BigNumber((params.fee || '').trim());
      standardFee = numeric.isFinite() && numeric.gt(0) ? numeric : null;
    } catch { }
    const chain = assets[asset].asset.chain as string;
    const withdrawValue = programRef.current instanceof ProgramWithdraw ? (programRef.current.value || '').trim() : '';
    lastQuoteLevel.current = quoteLevelOf(withdrawValue);
    try {
      let result: any = null;
      for (let attempt = 0; attempt <= retries; attempt++) {
        if (attempt > 0)
          await new Promise((res) => setTimeout(res, 1500));
        result = await RPC.estimateBridgeFee(AssetId.fromHandle(chain), withdrawValue.length > 0 ? withdrawValue : undefined);
        if (result != null)
          break;
      }
      const tip = toFeeQuantity(result?.tip || 0);
      const available = (result != null && Array.isArray(result.quotes) ? result.quotes : [])
        .map((item: any) => ({ signature: (item.signature || '') as string, fee: toFeeQuantity(item.fee), expiryBlockNumber: toFeeQuantity(item.expiry_block_number) }))
        .filter((item: any) => item.signature.length > 0 && item.fee.isFinite() && item.fee.gt(0) && item.expiryBlockNumber.gt(tip));
      available.sort((left: any, right: any) => left.fee.comparedTo(right.fee));
      const autoTune = feeModeAutoTuned.current != asset;
      feeModeAutoTuned.current = asset;
      setFeeQuoteTip(tip);
      setProgram((prev) => {
        if (!(prev instanceof ProgramWithdraw))
          return prev;
        const copy = Object.assign(Object.create(Object.getPrototypeOf(prev)), prev);
        const best = available.length > 0 ? Object.assign({ chain: chain }, available[0]) : null;
        copy.quote = best != null || prev.quote == null || !prev.quote.expiryBlockNumber.gt(tip) ? best : prev.quote;
        if (autoTune)
          copy.feeMode = copy.quote != null && (standardFee == null || copy.quote.fee.lt(standardFee)) ? 'custom' : 'standard';
        return copy;
      });
    } catch (exception) {
      setProgram((prev) => {
        if (!(prev instanceof ProgramWithdraw))
          return prev;
        const copy = Object.assign(Object.create(Object.getPrototypeOf(prev)), prev);
        copy.quote = null;
        return copy;
      });
    } finally {
      setFeeQuoteLoading(false);
      feeQuoteBusy.current = false;
    }
  }, [asset, assets, params.fee]);
  useEffect(() => {
    if (params.type == 'withdraw' && asset != -1 && assets[asset] != null)
      refreshFeeQuote(2);
  }, [params.type, asset, assets, refreshFeeQuote]);
  useEffect(() => {
    if (params.type != 'withdraw' || asset == -1 || assets[asset] == null)
      return;
    const handle = setTimeout(() => {
      const level = quoteLevelOf(program instanceof ProgramWithdraw ? (program.value || '') : '');
      if (level == lastQuoteLevel.current)
        return;
      refreshFeeQuote(1);
    }, 700);
    return () => clearTimeout(handle);
  }, [program, params.type, asset, assets, refreshFeeQuote]);
  const feeQuoteExpired = useMemo((): boolean => {
    if (!(program instanceof ProgramWithdraw) || program.quote == null)
      return false;
    const tip = feeQuoteTip != null && (AppData.tip == null || AppData.tip.lte(feeQuoteTip)) ? feeQuoteTip : AppData.tip;
    return tip != null && !program.quote.expiryBlockNumber.gt(tip);
  }, [program, feeQuoteTip]);
  useEffect(() => {
    if (feeQuoteExpired && program instanceof ProgramWithdraw && program.feeMode == 'custom') {
      const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
      copy.feeMode = 'standard';
      setProgram(copy);
    }
  }, [feeQuoteExpired, program]);
  const previewTransaction = useMemo((): any | null => {
    if ((program instanceof ApproveTransaction) && program.transaction != null)
      return program.transaction;

    return simulation?.transaction || null;
  }, [program, simulation])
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
  const omniTransaction = useMemo((): boolean => {
    if (asset == -1)
      return false;
    
    if (program instanceof ProgramTransfer) {
      return true;
    }
    else if (program instanceof ProgramWithdraw) {
      const blockchain = program.routing.find((item) => item.chain == assets[asset].asset.chain);
      return blockchain != null && blockchain.policy == 'utxo';
    }

    return false;
  }, [asset, program]);
  const sendingValue = useMemo((): BigNumber => {
    if (program instanceof ProgramTransfer) {
      return program.to.reduce((value, next) => {
        try {
          const numeric = new BigNumber(next.value.trim());
          return numeric.isPositive() ? value.plus(numeric) : value;
        } catch {
          return value;
        }
      }, new BigNumber(0));
    } else if (program instanceof ProgramWithdraw) {
      const fee = (asset != -1 && !assets[asset].asset.token ? (program.feeMode == 'custom' && program.quote != null && !feeQuoteExpired && program.quote.chain == assets[asset].asset.chain ? program.quote.fee : BigNumber.max(0, program.fee || new BigNumber(0))) : new BigNumber(0));
      try {
        const numeric = new BigNumber(program.value.trim());
        return numeric.isPositive() ? numeric.plus(fee) : fee;
      } catch {
        return fee;
      }
    }
    return new BigNumber(0);
  }, [assets, asset, program, feeQuoteExpired]);
  const programError = useMemo((): string | null => {
    if (asset == -1)
      return 'Select paying asset';

    if (program instanceof ProgramTransfer) {
      for (let i = 0; i < program.to.length; i++) {
        const payment = program.to[i];
        if (payment.address.trim() == ownerAddress)
          return `Payment ${i + 1}: paying to yourself`;
  
        const publicKeyHash = Signing.decodeAddress(payment.address.trim());
        if (!publicKeyHash || publicKeyHash.data.length != 20)
          return `Payment ${i + 1}: not a valid tangent address`;

        try {
          const numeric = new BigNumber(payment.value.trim());
          if (numeric.isNaN() || !numeric.isPositive())
            throw false;
        } catch {
            return `Payment ${i + 1}: not a valid value`;
        }
      }
  
      if (!sendingValue.gt(0))
        return 'Spending too little';
      else if (sendingValue.gt(assets[asset].balance))
        return 'Spending too much';

      return null;
    } else if (program instanceof ProgramSetup) {
      const migrationReservations = new Set<string>();
      for (let i = 0; i < program.migrations.length; i++) {
        const migration = program.migrations[i];
        if (!migration.broadcastHash || !migration.participant)
          return `Migration ${i + 1} invalid broadcast hash and/or participant tangent address`;

        try {
          const hash = new Uint256(migration.broadcastHash);
          if (!hash.gt(0))
            throw false;

          const id = hash.toHex();
          if (migrationReservations.has(id))
            throw false;

          migrationReservations.add(id);
        } catch {
          return `Migration ${i + 1} invalid broadcast hash`;
        }

        try {
          const participant = Signing.decodeAddress(migration.participant);
          if (!participant)
            throw false;
        } catch {
          return `Migration ${i + 1} invalid participant tangent address`;
        }
      }

      for (let i = 0; i < program.attestations.length; i++) {
        let item = program.attestations[i];
        try {
          if (typeof item.stake != 'string')
            continue;
          
          const numeric = new BigNumber(item.stake.trim());
          if (numeric.isNaN())
            return `Attestation ${i + 1} invalid stake value`;
          
          if (item.minFee.length > 0) {
            const numeric = new BigNumber(item.minFee.trim());
            if (numeric.isNaN() || numeric.isNegative())
              return `Attestation ${i + 1} invalid min fee value`;
          }
        } catch {
            return `Attestation ${i + 1} invalid stake and/or min fee value`;
        }
      }

      for (let i = 0; i < program.bridges.length; i++) {
        let item = program.bridges[i];
        try {
          let numeric = new BigNumber(item.securityLevel.trim());
          if (numeric.isNaN() || numeric.isNegative() || numeric.integerValue().toString() != numeric.toString() || numeric.lt(Chain.policy.PARTICIPATION_COMMITTEE[0]) || numeric.gt(Chain.policy.PARTICIPATION_COMMITTEE[1]))
            return `Bridge ${i + 1} invalid security level`;

          numeric = new BigNumber(item.feeRate.trim());
          if (numeric.isNaN() || numeric.lte(0))
            return `Bridge ${i + 1} invalid fee rate`;
        } catch {
            return `Bridge ${i + 1} invalid security level and/or fee rate`;
        }
      }

      if (program.blockProduction == 'enable') {
        try {
          const numeric = new BigNumber(program.blockProductionStake.trim());
          if (!numeric.gte(0))
            throw false;
        } catch {
            return `Invalid block production stake value`;
        }
      }

      if (program.bridgeParticipation == 'enable') {
        try {
          const numeric = new BigNumber(program.bridgeParticipationStake.trim());
          if (!numeric.gte(0))
            throw false;
        } catch {
            return `Invalid bridge participation stake value`;
        }
      }

      if (program.blockProduction == 'standby' && program.bridgeParticipation == 'standby' && !program.attestations.length && !program.bridges.length && !program.migrations.length)
        return 'Setup transaction is empty';

      return null;
    } else if (program instanceof ProgramRoute) {
      const routing = program.routing.find((item) => item.chain == assets[asset].asset.chain);
      if (routing?.policy == 'account' && !program.routingAddress.length)
        return `Type in the sender ${Assetlist.toName(AssetId.fromHandle(assets[asset].asset.chain))} address`;

      if (params.vault == null)
        return 'URL must include a vault hash';
  
      const hasOwnershipProof = program.ownershipProof || program.signature.length > 0 || program.publicKey.length > 0;
      if (hasOwnershipProof && !program.routingAddress)
        return 'Routing address is required';

      if (hasOwnershipProof && !program.signature.length)
        return 'Signature is required';

      if (hasOwnershipProof && !program.publicKey.length)
        return 'Public key is required';

      return null;
    } else if (program instanceof ProgramWithdraw) {
      const child = assets[asset];
      try {
        if (program.address.trim() == ownerAddress)
          throw false;

        const publicKeyHash = Signing.decodeAddress(program.address.trim());
        if (publicKeyHash != null || !program.address.length)
          throw false;
      } catch {
        return `Type in the ${Assetlist.toName(AssetId.fromHandle(child.asset.chain))} address to send to`;
      }

      try {
        const numeric = new BigNumber(program.value.trim());
        if (numeric.isNaN() || !numeric.isPositive())
          throw false;
      } catch {
        return `Type in the valid ${UiUtil.toAssetSymbol(child.asset)} amount to send`;
      }
      
      if (params.vault == null)
        return 'URL must include a vault hash';

      if (program.feeMode == 'custom') {
        if (program.quote == null)
          return 'No active custom fee quote: refresh the quotes or use the bridge fee rate';
        else if (feeQuoteExpired)
          return 'Custom fee quote has expired: refresh the quotes or use the bridge fee rate';
      }

      if (!sendingValue.gt(0))
        return `Sending too little of ${UiUtil.toAssetSymbol(child.asset)}`;
      else if (sendingValue.gt(assets[asset].balance))
        return `Sending too much ${UiUtil.toAssetSymbol(child.asset)}`;
 
      const requiredFee = program.feeMode == 'custom' && program.quote != null && !feeQuoteExpired ? program.quote.fee : BigNumber.max(0, program.fee || new BigNumber(0));
      if (child.asset.token != null && requiredFee.gt(0)) {
        const base = AssetId.fromHandle(child.asset.chain);
        const parent = assets.find(x => x.asset.chain == child.asset.chain && x.asset.token == null);
        if (!parent || parent.balance.lt(requiredFee))
          return `Not enough ${UiUtil.toAssetSymbol(base)} in your account: ${UiUtil.toMoney(base, requiredFee)} required`
      }

      return null;
    } else if (program instanceof ProgramAnticast) {
      try {
        const broadcastHash = new Uint256(program.broadcastHash);
        if (!broadcastHash.gt(0))
          throw false;
      } catch {
        return 'Fill out the "Send transaction" tx hash';
      }
      
      if (program.attestateHash.length > 0) {    
        try {
          const attestateHash = new Uint256(program.attestateHash);
          if (!attestateHash.gt(0))
            throw false;
        } catch {
        return 'Fill out the "Cross-chain transaction" tx hash';
        }
      }

      return null;
    } else if (program instanceof ApproveTransaction) {
      if (!program.hexMessage)
        return 'Specify the transaction hex: use browse button';

      if (!program.transaction)
        return 'Invalid transaction data';
      
      return null;
    }
    return 'Unknown transaction type';
  }, [asset, gasPrice, gasLimit, assets, program, feeQuoteExpired]);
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
  }, [programError, paidGas, gasPrice, gasLimit, gasAsset, maxFeeValue, sendingValue]);
  const gasReviewHint = transactionError == '"Review action" to set gas price/limit';
  const readOnlyApproval = useMemo((): boolean => {
    return program != null && program instanceof ApproveTransaction && params.transaction != null;
  }, [program]);
  const setRemainingValue = useCallback((index: number) => {
    if (program instanceof ProgramTransfer) {
      const balance = assets[asset].balance;
      let value = balance.minus(sendingValue);
      try {
        const numeric = new BigNumber(program.to[index].value.trim());
        if (!numeric.isNaN() && numeric.isPositive())
          value = value.minus(numeric);
      } catch { }
      
      const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
      copy.to[index].value = value.lt(0) ? '0' : value.toString();
      setProgram(copy);
    } else if (program instanceof ProgramWithdraw) {
      const balance = assets[asset].balance;
      let value = balance.minus(sendingValue);
      try {
        const numeric = new BigNumber(program.value);
        if (!numeric.isNaN() && numeric.isPositive())
          value = value.minus(numeric);
      } catch { }
      
      const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
      copy.value = value.lt(0) ? '0' : value.toString();
      setProgram(copy);
    }
  }, [assets, asset, program]);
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
      if (program instanceof ProgramTransfer) {
        return await buildProgram(program.to.length > 1 ? {
          type: new Transactions.Transfer.Many(),
          args: {
            to: program.to.map((payment) => ({
              to: Signing.decodeAddress(payment.address || ''),
              value: new BigNumber(payment.value)
            }))
          }
        } : {
          type: new Transactions.Transfer.One(),
          args: {
            to: Signing.decodeAddress(program.to[0].address || ''),
            value: new BigNumber(program.to[0].value)
          }
        });
      } else if (program instanceof ProgramSetup) {
        return await buildProgram({
          type: new Transactions.Setup(),
          args: {
            hasProduction: program.blockProduction != 'standby',
            productionStake: program.blockProduction != 'standby' ? (program.blockProduction == 'enable' ? new BigNumber(program.blockProductionStake) : new BigNumber(NaN)) : undefined,
            hasParticipation: program.bridgeParticipation != 'standby',
            participationStake: program.bridgeParticipation != 'standby' ? (program.bridgeParticipation == 'enable' ? new BigNumber(program.bridgeParticipationStake) : new BigNumber(NaN)) : undefined,
            migrations: program.migrations.map((item) => ({
              broadcastHash: new Uint256(item.broadcastHash),
              participant: Signing.decodeAddress(item.participant)
            })).sort((a, b) => a.broadcastHash.compareTo(b.broadcastHash)),
            attestations: program.attestations.map((item) => ({
              asset: item.asset,
              stake: item.stake != null ? new BigNumber(item.stake) : new BigNumber(NaN),
              hasMinFee: item.minFee.length > 0,
              minFee: item.minFee.length > 0 ? new BigNumber(item.minFee) : undefined
            })).sort((a, b) => a.asset.toUint256().compareTo(b.asset.toUint256())),
            bridges: program.bridges.map((item) => ({
              asset: item.asset,
              securityLevel: item.securityLevel.length > 0 ? new Uint256(new BigNumber(item.securityLevel).toNumber()) : undefined,
              feeRate: item.feeRate.length > 0 ? new BigNumber(item.feeRate) : undefined,
            })).sort((a, b) => a.asset.toUint256().compareTo(b.asset.toUint256()))
          }
        });
      } else if (program instanceof ProgramRoute) {
        let powNonce = resolvedNonce;
        if (!powNonce?.gte(0)) {
          const latestNonce = await RPC.getNextAccountNonce(ownerAddress);
          powNonce = typeof latestNonce == 'string' ? new BigNumber(latestNonce, 16) : (latestNonce != null ? latestNonce : new BigNumber(0));
          setNonce(powNonce);
          resolvedNonce = powNonce;
          nonceFresh = true;
        }
        let powChallenge = await toPowChallenge(ownerAddress, powNonce, setPowProgress);
        let includeRoutingAddress = true;
        if (program.routingAddress.length > 0) {
          try {
            const accounts = await RPC.getWitnessAccount(ownerAddress, assets[asset].asset, program.routingAddress);
            includeRoutingAddress = !accounts || !accounts.length;
          } catch { }
        }
        let args: any = {
          powChallengeExtension: true,
          powChallengeBlockHash: powChallenge.blockHash,
          powChallengeSolution: powChallenge.solution,
          bridgeHash: new Uint256(params.vault || ''),
          routingAddress: includeRoutingAddress ? program.routingAddress : ''
        };
        if (includeRoutingAddress && program.routingAddress && program.publicKey.length > 0 && program.signature.length > 0) {
          args.ownershipChallengeExtension = true;
          args.ownershipChallengePublicKey = program.publicKey;
          args.ownershipChallengeSignature = program.signature;
        }
        return await buildProgram({
          type: new Transactions.Route(),
          args: args
        });
      } else if (program instanceof ProgramWithdraw) {
        const args: any = {
          bridgeHash: new Uint256(params.vault || ''),
          address: program.address,
          value: new BigNumber(program.value)
        };
        if (program.feeMode == 'custom' && program.quote != null) {
          if (program.quote.chain != assets[asset].asset.chain)
            throw new Error('Custom fee quote is for a different asset, refresh the quote');
          const tipNumber = await RPC.getBlockTipNumber();
          if (!program.quote.expiryBlockNumber.gt(toFeeQuantity(tipNumber || 0)))
            throw new Error('Custom fee quote has expired, refresh the quote or switch to the bridge fee rate');
          args.quoteExtension = true;
          args.quoteExtensionSignature = new Hashsig(program.quote.signature);
          args.quoteExtensionFeeRate = program.quote.fee;
          args.quoteExtensionBlockNumber = new Uint256(program.quote.expiryBlockNumber.toString());
        }
        return await buildProgram({
          type: new Transactions.Withdraw(),
          args: args
        });
      } else if (program instanceof ProgramAnticast) {
        return await buildProgram({
          type: new Transactions.Anticast(),
          args: {
            attestateExtension: program.attestateHash.length > 0 ? true : undefined,
            attestateHash: program.attestateHash.length > 0 ? new Uint256(program.attestateHash) : undefined,
            broadcastHash: new Uint256(program.broadcastHash),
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
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
      setLoadingTransaction(false);
      return null;
    }
  }, [programError, loadingTransaction, assets, asset, nonce, gasPrice, gasLimit, program]);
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
  }, [loadingGasPriceAndPrice, programError, transactionError, loadingTransaction, nonce, assets, asset, program, buildTransaction]);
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
        AppData.mayResetBuilder = true;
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
  const decodeApprovableTransaction = useCallback(async (data: string, applyOnlyIfSuccessful: boolean): Promise<void> => {
    const result = new ApproveTransaction();
    result.hexMessage = data;
    try {
      const body = AppData.decodeTransaction(data);
      const preview = await RPC.decodeTransaction(data);
      if (!preview || !preview.transaction)
        throw new Error('Failed to decode transaction');
      
      let assetIndex = assets.findIndex((item) => item.asset.id == body.asset.id);
      if (assetIndex == -1) {
        setAssets([{ asset: body.asset, balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0) }, ...assets]);
        assetIndex = 0;
      }

      setAsset(assetIndex);
      result.transaction = preview.transaction;
      result.type = body.type;
      result.typename = body.typename;
      result.instruction = body.instruction;
    } catch (exception: any) {
      AlertBox.open(AlertType.Error, exception.message);
    }
    if (!applyOnlyIfSuccessful || result.transaction != null)
      setProgram(result);
  }, [assets]);
  useEffectAsync(async () => {
    if (!AppData.isWalletReady())
      return;
    
    let filter: string | null = null;
    setSimulation(null);
    setSimulationError('');
    setNonce(null);
    setGasPrice('');
    setGasLimit('');
    setTransactionData(null);
    switch (params.type) {
      case 'transfer':
      default: {
        const result = new ProgramTransfer();
        result.to = [{ address: '', value: '' }];
        setProgram(result);
       break; 
      }
      case 'approve': {
        if (params.transaction && params.transaction.length > 0)
          decodeApprovableTransaction(params.transaction, false);
        else
          setProgram(new ApproveTransaction());
        break;
      }
      case 'configure': {
        const result = new ProgramSetup();
        try { result.assets = ((await RPC.getBlockchains()) || []).map((v) => { return { asset: AssetId.fromHandle(v.chain), policy: v.token_policy as string }}); } catch { }
        setProgram(result);
        break;
      }
      case 'register': {
        const result = new ProgramRoute();
        try { result.routing = ((await RPC.getBlockchains()) || []).map((v) => { return { chain: v.chain, policy: v.routing_policy }}); } catch { }
        result.routingAddress = params.address || '';
        setProgram(result);
        break;
      }
      case 'withdraw': {
        const result = new ProgramWithdraw();
        try { result.fee = params.fee ? new BigNumber(params.fee) : null; } catch { result.fee = null; }
        try { result.routing = ((await RPC.getBlockchains()) || []).map((v) => { return { chain: v.chain, policy: v.routing_policy }}); } catch { }
        result.address = params.address || '';
        filter = params.asset ? new AssetId(params.asset).chain : null;
        setProgram(result);
        break;
      }
      case 'reconcile': {
        const result = new ProgramAnticast();
        result.broadcastHash = params.broadcast || '';
        result.attestateHash = params.attestate || '';
        setProgram(result);
        break;
      }
    }

    setSimulation(null);
    try {
      let assetData = await RPC.fetchAll((offset, count) => RPC.getAccountBalances(ownerAddress, offset, count));
      if (Array.isArray(assetData)) {
        assetData = assetData.sort((a, b) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle));
        assetData = assetData.filter((item) => item.balance?.gt(0) || item.reserve?.gt(0) || item.supply?.gt(0));
      } else {
        assetData = [];
      }
      
      if (filter != null) {
        assetData = assetData.filter(x => x.asset.chain == filter);
      }

      const initial = { asset: new AssetId(), balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0) }
      const target = params.asset != null ? { asset: new AssetId(params.asset), balance: new BigNumber(0), reserve: new BigNumber(0), supply: new BigNumber(0) } : null;
      if (assetData.findIndex((item) => item.asset.chain == initial.asset.chain) == -1 && (!filter || initial.asset.chain == filter)) {
        assetData = [initial, ...assetData];
      }
      let assetIndex = target ? assetData.findIndex((item) => item.asset.id == target.asset.id) : -1;
      if (target && assetIndex == -1) {
        assetData = [...assetData, target];
        assetIndex = assetData.length - 1;
      } else if (!target && assetIndex == -1) {
        assetIndex = assetData.findIndex((item) => item.asset.chain == initial.asset.chain);
      }

      const next = assetData.map(x => ({ ...x, contractAddress: Whitelist.contractAddressOf(x.asset) }));
      setAssets(prev => {
        const prevAsset = assetIndex < prev.length ? prev[assetIndex] : null, nextAsset = next[assetIndex];
        if (!prevAsset || prevAsset.asset?.id != nextAsset.asset?.id) {
          setAsset(assetIndex);
        }
        return next;
      });
    } catch { }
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
    AppData.setTitle((params.type == 'configure' ? 'Setup' : params.type == 'approve' ? 'Approve' : params.type == 'reconcile' ? 'Blame' : params.type == 'route' ? 'Claim address' : params.type == 'withdraw' ? 'Send via network' : 'Pay') + (asset != -1 && assets[asset] != null ? ' ' + UiUtil.toAssetSymbol(assets[asset].asset) : ''));
  }, [params.type, asset, assets]);

  if (!AppData.isWalletReady()) {
    return <Navigate replace={true} to={`/restore?to=${encodeURIComponent(location.pathname + location.search)}`} state={{ from: `${location.pathname}${location.search}` }} />;
  }

  if (sent != null) {
    return (
      <Box pt="4" mx="auto" maxWidth="640px">     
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
        <Flex justify="center" mt="2">
          <Button variant="ghost" color="gray" style={{ alignSelf: 'center' }} onClick={() => {
            setSent(null);
            if (program instanceof ProgramTransfer) {
              const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
              copy.to = [{ address: '', value: '' }];
              setProgram(copy);
            }
          }}>Approve another action</Button>
        </Flex>
      </Box>
    );
  }

  return (
    <Box pt="4" mx="auto" maxWidth="640px">
      <div className="page-head">
        <Flex align="center" gap="3" style={{ minWidth: 0 }}>
          <button className="icon-btn" aria-label="Back" onClick={() => navigate(params.back ? params.back : '/')}>
            <Icon path={mdiArrowLeft} size={1}></Icon>
          </button>
          <div style={{ minWidth: 0 }}>
            <div className="page-title">{ params.type == 'configure' ? 'Setup' : params.type == 'approve' ? 'Approve' : params.type == 'reconcile' ? 'Blame' : params.type == 'route' ? 'Claim address' : params.type == 'withdraw' ? 'Send via network' : 'Pay' }</div>
            <div className="page-sub mono" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ UiUtil.toAddress(ownerAddress, 8) } · { (String(AppStorage.get(StorageField.Network) || AppData.defaultNetwork()) || '').replace(/^\w/, (c) => c.toUpperCase()) }</div>
          </div>
        </Flex>
        <Tooltip content="Advanced mode">
          <button className="icon-btn" aria-label="Advanced mode" style={proMode ? { background: 'var(--lime-dim)', color: 'var(--lime)' } : undefined} onClick={() => setProMode(!proMode)}>
            <Icon path={mdiProfessionalHexagon} size={0.9}></Icon>
          </button>
        </Tooltip>
      </div>
      <SegmentedControl.Root value={params.type || 'transfer'} radius="full" size="3" mb="4" onValueChange={(value) => {
        if (value != (params.type || 'transfer'))
          navigate(`/interaction?type=${value}${params.back ? '&back=' + encodeURIComponent(params.back) : ''}`);
      }}>
        <SegmentedControl.Item value="transfer">Transfer</SegmentedControl.Item>
        <SegmentedControl.Item value="approve">Approve</SegmentedControl.Item>
        <SegmentedControl.Item value="configure">Setup</SegmentedControl.Item>
      </SegmentedControl.Root>
      <Box className="rt-Card" style={{ padding: 20, borderRadius: 'var(--r-lg)' }}>
        <div className="field" style={{ marginBottom: 8 }}>
          <span className="field-label">From</span>
        </div>
        <Select.Root size="3" value={asset.toString()} onValueChange={(value) => setAsset(parseInt(value))}>
          <Select.Trigger variant="surface" placeholder="Select account" style={{ width: '100%' }} className={asset >= 0 || !assets.length ? undefined : 'shadow-rainbow-animation'}>
          </Select.Trigger>
          <Select.Content variant="soft">
            <Select.Group>
              <Select.Item value="-1" disabled={true}>Select account</Select.Item>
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
          proMode && asset != -1 && params.vault != null &&
          <Box width="100%" mt="3">
            <Tooltip content="Vault that will process the transaction">
              <TextField.Root size="3" type="text" color="red" value={'Vault: ' + UiUtil.toAddress(params.vault, 16)} readOnly={true} />
            </Tooltip>
          </Box>
        }
        {
          asset != -1 && (program instanceof ApproveTransaction) &&
          <Flex justify="between" mt="3" gap="1">
            <Box width="100%">
              <Tooltip content="Original approval transaction data (hex or binary)">
                <TextField.Root size="3" placeholder="Raw transaction data" type="text" value={'Data: ' + UiUtil.toAddress(program.hexMessage, 12)} readOnly={true} />
              </Tooltip>
            </Box>
            <Button size="3" variant="surface" style={{ height: 'var(--space-7)' }} disabled={readOnlyApproval} onClick={async () => {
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
          asset != -1 && program instanceof ProgramTransfer && program.to.map((item, index) =>
            <Box mt="4" key={index} className={program.to.length > 1 ? 'rt-Card' : undefined} style={program.to.length > 1 ? {
              backgroundColor: 'var(--color-panel)',
              borderRadius: '32px',
              padding: '12px 16px'
            } : undefined}>
              <div className="field">
                <span className="field-label">{'Send to tangent' + (program.to.length > 1 ? ' #' + (index + 1) : '')}</span>
                <Flex gap="2" align="center">
                  <Box width="100%">
                    <Tooltip content="Send to tangent address">
                      <TextField.Root className="mono" size="3" placeholder={'Send to tangent' + (program.to.length > 1 ? ' #' + (index + 1) : '')} type="text" value={item.address} onChange={(e) => {
                        const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                        copy.to[index].address = e.target.value;
                        setProgram(copy);
                      }} />
                    </Tooltip>
                  </Box>
                  {
                    !programError && item.address &&
                    <Link className="icon-btn router-link" to={'/account/' + item.address} aria-label="View account">
                      <Icon path={mdiOpenInNew} size={0.9}></Icon>
                    </Link>
                  }
                </Flex>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <span className="field-label">{ 'Payment in ' + UiUtil.toAssetSymbol(assets[asset].asset) }</span>
                <div className="amount-box">
                  <div className="row">
                    <Tooltip content="Payment value received by account">
                      <TextField.Root variant="soft" placeholder="0.0" type="number" value={item.value} onChange={(e) => {
                        const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                        copy.to[index].value = e.target.value;
                        setProgram(copy);
                      }} />
                    </Tooltip>
                    <span className="token-select static">
                      <AssetImage asset={assets[asset].asset} iconSize="24px"></AssetImage>
                      { UiUtil.toAssetSymbol(assets[asset].asset) }
                    </span>
                  </div>
                  <div className="pct-row">
                    {
                      [25, 50].map((percent) =>
                        <button key={percent} className="pct" onClick={() => {
                          const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                          copy.to[index].value = assets[asset].balance.times(percent).dividedBy(100).toString();
                          setProgram(copy);
                        }}>{ percent }%</button>
                      )
                    }
                    <button className="pct hot" onClick={() => setRemainingValue(index)}>Remaining</button>
                    {
                      omniTransaction &&
                      <IconButton variant="soft" size="1" color={index != 0 ? 'red' : undefined} disabled={!omniTransaction && index == 0} style={{ width: 30, height: 30, marginLeft: 'auto' }} onClick={() => {
                        const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                        if (index == 0) {
                          copy.to.push({ address: '', derivation: null, value: '' });
                        } else {
                          copy.to.splice(index, 1);
                        }
                        setProgram(copy);
                      }}>
                        <Icon path={index == 0 ? mdiPlus : mdiMinus} size={0.7} />
                      </IconButton>
                    }
                  </div>
                </div>
              </div>
            </Box>
          )
        }
        {
          asset != -1 && program instanceof ProgramSetup &&
          <Box mt="4">
            <Select.Root size="3" value={program.blockProduction} onValueChange={(value) => {
              const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
              copy.blockProduction = value as any;
              copy.blockProductionStake = '';
              setProgram(copy);
            }}>
              <Select.Trigger variant="surface" placeholder="Select block production" style={{ width: '100%' }}>
              </Select.Trigger>
              <Select.Content color="gray">
                <Select.Item value="standby">Block production unchanged</Select.Item>
                <Select.Item value="enable">
                  <Text style={{ color: 'var(--lime-11)' }}>ENABLE</Text> block production
                </Select.Item>
                <Select.Item value="disable">
                  <Text color="red">DISABLE</Text> block production
                </Select.Item>
              </Select.Content>
            </Select.Root>
            {
              program.blockProduction == 'enable' &&
              <Box width="100%" mt="4">
                <Tooltip content="Locking value to activate block production staking">
                  <TextField.Root mb="3" size="3" placeholder={'Block production stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={program.blockProductionStake} onChange={(e) => {
                    const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                    copy.blockProductionStake = e.target.value;
                    setProgram(copy);
                  }} />
                </Tooltip>
              </Box>
            }
            <Box mt="4">
              <Select.Root size="3" value={program.bridgeParticipation} onValueChange={(value) => {
                const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                copy.bridgeParticipation = value as any;
                copy.bridgeParticipationStake = '';
                setProgram(copy);
              }}>
                <Select.Trigger variant="surface" placeholder="Select vault participation" style={{ width: '100%' }}>
                </Select.Trigger>
                <Select.Content color="gray">
                  <Select.Item value="standby">Vault participation unchanged</Select.Item>
                  <Select.Item value="enable">
                    <Text style={{ color: 'var(--accent-11)' }}>ENABLE</Text> vault participation
                  </Select.Item>
                  <Select.Item value="disable">
                    <Text color="red">DISABLE</Text> vault participation
                  </Select.Item>
                </Select.Content>
              </Select.Root>
            </Box>
            {
              program.bridgeParticipation == 'enable' &&
              <Box width="100%" mt="4">
                <Tooltip content="Locking value to activate vault participation staking">
                  <TextField.Root mb="3" size="3" placeholder={'Vault participation stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={program.bridgeParticipationStake} onChange={(e) => {
                    const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                    copy.bridgeParticipationStake = e.target.value;
                    setProgram(copy);
                  }} />
                </Tooltip>
              </Box>
            }
            {
              program.attestations.map((item, index) =>
                <Box mt="4" key={index}>
                  <Box className="rt-Card" style={{
                      backgroundColor: 'var(--color-panel)',
                      borderRadius: '32px',
                      padding: '12px 16px'
                    }}>
                    <Heading size="4" mb="2">
                      <Flex align="center" gap="3">
                        <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                        <Text>{ item.asset.chain || '' } attestation</Text>
                      </Flex>
                    </Heading>
                    <Box width="100%">
                      <Tooltip content="Locking value to activate/increase vault attestation staking">
                        <TextField.Root mb="3" size="3" placeholder={'Attestation stake in ' + UiUtil.toAssetSymbol(new AssetId())} type="number" value={item.stake || ''} disabled={item.stake == null} onChange={(e) => {
                          const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                          copy.attestations[index].stake = e.target.value;
                          setProgram(copy);
                        }} />
                      </Tooltip>
                    </Box>
                    <Box width="100%">
                      <Tooltip content="Minimal fee value to coordinate a vault (absolute value)">
                        <TextField.Root size="3" placeholder="Absolute fee 0.0-∞" type="text" value={item.minFee} onChange={(e) => {
                          const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                          copy.attestations[index].minFee = e.target.value;
                          setProgram(copy);
                        }} />
                      </Tooltip>
                    </Box>
                    <Box width="100%" mt="3">
                      <Flex align="center" justify="between">
                        <Button variant="soft" color="red" onClick={() => {
                          const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                          copy.attestationReservations.delete(item.asset.chain || '');
                          copy.attestations.splice(index, 1);
                          setProgram(copy);
                        }}>Cancel changes</Button>
                        <Tooltip content="Unlock stake">
                          <Text as="label" size="2" style={{ color: item.stake != null ? 'var(--accent-11)' : 'var(--red-11)' }}>
                            <Flex gap="2" justify="end">
                              <Checkbox size="3" checked={item.stake == null} onCheckedChange={(value) => {
                                const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                                copy.attestations[index].stake = value ? null : '';
                                setProgram(copy);
                              }} />
                              <Text>Unlock stake</Text>
                            </Flex>
                          </Text>
                        </Tooltip>
                      </Flex>
                    </Box>
                  </Box>
                </Box>
              )
            }
            {
              program.attestations.length > 0 && 
              <Box width="100%" mt="3" mb="4">
                <Box style={{ border: '1px dashed var(--gray-8)' }}></Box>
              </Box>
            }
            <Box mt="4">
              <Select.Root size="3" onValueChange={(value) => {
                const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                copy.attestations.push({
                  asset: AssetId.fromHandle(value),
                  stake: '',
                  minFee: ''
                });
                copy.attestationReservations.add(copy.attestations[copy.attestations.length - 1].asset.chain || '');
                setProgram(copy);
              }}>
                <Select.Trigger variant="surface" placeholder="Change vault attestation stake" style={{ width: '100%' }}>
                </Select.Trigger>
                <Select.Content variant="soft">
                  <Select.Group>
                    <Select.Item value="0" disabled={true}>Select attestation blockchain</Select.Item>
                    {
                      program.assets.map((item) =>
                        <Select.Item key={item.asset.chain + '_select'} value={item.asset.chain || ''} disabled={program.attestationReservations.has(item.asset.chain || '')}>
                          <Flex align="center" gap="3">
                            <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                            <Text size="4">{ item.asset.chain || '' } attestation change</Text>
                          </Flex>
                        </Select.Item>
                      )
                    }
                  </Select.Group>
                </Select.Content>
              </Select.Root>
            </Box>
            {
              program.bridges.map((item, index) =>
                <Box mt="4" key={index}>
                  <Box className="rt-Card" style={{
                      backgroundColor: 'var(--color-panel)',
                      borderRadius: '32px',
                      padding: '12px 16px'
                    }}>
                    <Heading size="4" mb="2">
                      <Flex align="center" gap="3">
                        <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                        <Text>{ item.asset.chain || '' } vault</Text>
                      </Flex>
                    </Heading>
                    <Box width="100%" mt="3">
                      <Tooltip content="Determines how many participants must be present to sign transactions">
                        <TextField.Root size="3" placeholder={`Security level (${Chain.policy.PARTICIPATION_COMMITTEE[0]}-${Chain.policy.PARTICIPATION_COMMITTEE[1]})`} type="text" value={item.securityLevel} onChange={(e) => {
                          const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                          copy.bridges[index].securityLevel = e.target.value;
                          setProgram(copy);
                        }} />
                      </Tooltip>
                    </Box>
                    <Box width="100%" mt="3">
                      <Tooltip content="Fee charged for outgoing txns (absolute value)">
                        <TextField.Root size="3" placeholder="Absolute fee 0.0-∞" type="text" value={item.feeRate} onChange={(e) => {
                          const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                          copy.bridges[index].feeRate = e.target.value;
                          setProgram(copy);
                        }} />
                      </Tooltip>
                    </Box>
                    <Box width="100%" mt="3">
                      <Button variant="soft" color="red" onClick={() => {
                        const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                        copy.bridgeReservations.delete(item.asset.chain || '');
                        copy.bridges.splice(index, 1);
                        setProgram(copy);
                      }}>Cancel bridge allocation</Button>
                    </Box>
                  </Box>
                </Box>
              )
            }
            {
              program.bridges.length > 0 && 
              <Box width="100%" mt="3" mb="4">
                <Box style={{ border: '1px dashed var(--gray-8)' }}></Box>
              </Box>
            }
            <Box mt="4">
              <Select.Root size="3" onValueChange={(value) => {
                const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                copy.bridges.push({
                  asset: AssetId.fromHandle(value),
                  securityLevel: '',
                  feeRate: ''
                });
                copy.bridgeReservations.add(copy.bridges[copy.bridges.length - 1].asset.chain || '');
                setProgram(copy);
              }}>
                <Select.Trigger variant="surface" placeholder="Allocate a vault" style={{ width: '100%' }}>
                </Select.Trigger>
                <Select.Content variant="soft">
                  <Select.Group>
                    <Select.Item value="0" disabled={true}>Select vault blockchain</Select.Item>
                    {
                      program.assets.map((item) =>
                        <Select.Item key={item.asset.chain + '_select'} value={item.asset.chain || ''} disabled={program.bridgeReservations.has(item.asset.chain || '')}>
                          <Flex align="center" gap="3">
                            <AssetImage asset={item.asset} size="1" iconSize="24px"></AssetImage>
                            <Text size="4">{ item.asset.chain || '' } vault allocation</Text>
                          </Flex>
                        </Select.Item>
                      )
                    }
                  </Select.Group>
                </Select.Content>
              </Select.Root>
            </Box>
            {
              program.migrations.map((item, index) =>
                <Box mt="4" key={index}>
                  <Box className="rt-Card" style={{
                      backgroundColor: 'var(--color-panel)',
                      borderRadius: '32px',
                      padding: '12px 16px'
                    }}>
                    <Box width="100%">
                      <Tooltip content='Transaction hash of "Send transaction" transaction that has cross-chain relay fault and was initiated by this validator'>
                        <TextField.Root mb="3" size="3" placeholder={'Failed transaction hash'} type="text" value={item.broadcastHash || ''} onChange={(e) => {
                          const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                          copy.migrations[index].broadcastHash = e.target.value;
                          setProgram(copy);
                        }} />
                      </Tooltip>
                    </Box>
                    <Flex mt="3" gap="2">
                      <Box width="100%">
                        <Tooltip content="Account address of participant that must be replaced (migrated) by new randomly chosen participant">
                          <TextField.Root size="3" placeholder={'Participant to replace' + (program.migrations.length > 1 ? ' #' + (index + 1) : '')} type="text" value={item.participant || ''} onChange={(e) => {
                            const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                            copy.migrations[index].participant = e.target.value;
                            setProgram(copy);
                          }} />
                        </Tooltip>
                      </Box>
                      <IconButton variant="soft" size="3" onClick={() => {
                        const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                        copy.migrations.splice(index, 1);
                        setProgram(copy);
                      }}>
                        <Icon path={mdiMinus} size={0.7} />
                      </IconButton>
                    </Flex>
                  </Box>
                </Box>
              )
            }
            <Box mt="4" width="100%">
              <Button variant="surface" color="gray" size="2" style={{ width: '100%', height: 'auto', justifyContent: 'start' }} onClick={() => {
                const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                copy.migrations.push({ transactionHash: '', participant: '' });
                setProgram(copy);
              }}>
                <Box px="2" py="2">
                  <Text size="3">Migrate vault participant</Text>
                </Box>
              </Button>
            </Box>
          </Box>
        }
        {
          asset != -1 && program instanceof ProgramRoute &&
          <Box mt="4" width="100%">
            <Tooltip content={'Register ' + assets[asset].asset.chain + ' wallet address that you own to ' + (program.routing.find((item) => item.chain == assets[asset].asset.chain)?.policy == 'account' ? 'send assets from or to ' : '') + 'send assets to'}>
              <TextField.Root size="3" placeholder={assets[asset].asset.chain + (program.routing.find((item) => item.chain == assets[asset].asset.chain)?.policy == 'account' ? ' sender address (yours)' : ' address (opt., yours)')} type="text" value={program.routingAddress} onChange={(e) => {
                const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                copy.routingAddress = e.target.value;
                if (!copy.routingAddress) {
                  copy.ownershipProof = false;
                  copy.publicKey = '';
                  copy.signature = '';
                }
                setProgram(copy);
              }} />
            </Tooltip>
            {
              program.routingAddress && program.ownershipProof &&
              <>
                <Box mt="4" width="100%">
                  <Tooltip content={'Sign this message with a private key that corresponds to your address above. These signature forms are accepted: message, sha256(message), sha256(sha256(message)), keccak256(message)'}>
                    <TextField.Root size="3" placeholder="Message to sign" type="text" readOnly={true} value={`${ownerAddress}:${program.routingAddress}:${assets[asset].asset.chain}:${program.nonce}`} onClick={() => {
                      navigator.clipboard.writeText(`${ownerAddress}:${program.routingAddress}:${assets[asset].asset.chain}:${program.nonce}`);
                      AlertBox.open(AlertType.Info, 'Message to sign was copied!')
                    }} />
                  </Tooltip>
                </Box>
                <Box mt="4" width="100%">
                  <Tooltip content={'Public key that corresponds to the address above'}>
                    <TextField.Root size="3" placeholder="Address public key" type="text" value={program.publicKey} onChange={(e) => {
                      const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                      copy.publicKey = e.target.value;
                      setProgram(copy);
                    }} />
                  </Tooltip>
                </Box>
                <Box mt="4" width="100%">
                  <Tooltip content={'Signature of a message signed with private key that corresponds to the public key above'}>
                    <TextField.Root size="3" placeholder="Message signature" type="text" value={program.signature} onChange={(e) => {
                      const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                      copy.signature = e.target.value;
                      setProgram(copy);
                    }} />
                  </Tooltip>
                </Box>
              </>
            }
            {
              program.routingAddress &&
              <Tooltip content="Prove that you have the control over that address to re-claim it back to your account (applicable only when address is already taken by some other account)">
                <Box mt="4" pr="1" width="100%">
                  <Text as="label" size="2" style={{ color: program.ownershipProof ? 'var(--accent-11)' : 'var(--gray-11)' }}>
                    <Flex gap="2" justify="end">
                      <Checkbox size="3" checked={program.ownershipProof} onCheckedChange={async (value) => {
                        const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                        copy.ownershipProof = value;
                        if (copy.ownershipProof) {
                          try {
                            const nonce = await RPC.getNextAccountNonce(ownerAddress);
                            copy.nonce = nonce?.toString();
                          } catch { }
                        }
                        setProgram(copy);
                      }} />
                      <Text>Claim taken address</Text>
                    </Flex>
                  </Text>
                </Box>
              </Tooltip>
            }
          </Box>
        }
        {
          asset != -1 && program instanceof ProgramWithdraw &&  
          <Box mt="4">
            <div className="field">
              <span className="field-label">{`${Assetlist.toName(AssetId.fromHandle(assets[asset].asset.chain))} address`}</span>
              <Tooltip content={`Send to ${Assetlist.toName(AssetId.fromHandle(assets[asset].asset.chain))} address`}>
                <TextField.Root className="mono" size="3" placeholder={`${Assetlist.toName(AssetId.fromHandle(assets[asset].asset.chain))} address`} type="text" value={program.address} onChange={(e) => {
                  const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                  copy.address = e.target.value;
                  setProgram(copy);
                }} />
              </Tooltip>
            </div>
            <div className="field">
              <span className="field-label">Amount</span>
              <div className="amount-box">
                <div className="row">
                  <Tooltip content="Payment value received by account">
                    <TextField.Root variant="soft" placeholder="0.0" type="number" value={program.value} onChange={(e) => {
                      const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                      copy.value = e.target.value;
                      setProgram(copy);
                    }} />
                  </Tooltip>
                  <span className="token-select static">
                    <AssetImage asset={assets[asset].asset} iconSize="24px"></AssetImage>
                    { UiUtil.toAssetSymbol(assets[asset].asset) }
                  </span>
                </div>
                <div className="pct-row">
                  <button className="pct hot" onClick={() => setRemainingValue(0)}>MAX</button>
                </div>
              </div>
            </div>
            <div style={{ color: 'var(--text-2)', fontSize: '13px', marginTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Tooltip content={program.feeMode == 'custom' && program.quote != null && !feeQuoteExpired ? 'Relayer-quoted network fee, valid until block #' + program.quote.expiryBlockNumber.toNumber() : 'Fee to be deducted from account balance'}>
                <span>{ program.feeMode == 'custom' ? 'Network fee' : 'Vault fee' }</span>
              </Tooltip>
              <Flex gap="2" align="center" style={{ cursor: 'pointer' }} onClick={(e) => {
                if ((e.target as HTMLElement).closest('[role=switch]'))
                  return;
                const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                copy.feeMode = program.feeMode == 'custom' ? 'standard' : 'custom';
                setProgram(copy);
                if (copy.feeMode == 'custom')
                  refreshFeeQuote();
              }}>
                { feeQuoteLoading ? <Spinner size="1" style={{ color: 'var(--text-2)' }} /> : null }
                <span className="mono">{ UiUtil.toMoney(AssetId.fromHandle(assets[asset].asset.chain), program.feeMode == 'custom' && program.quote != null && !feeQuoteExpired ? program.quote.fee : BigNumber.max(0, program.fee || new BigNumber(0))) }</span>
                <Tooltip content={program.quote != null ? 'Pay the quoted network fee instead of the vault fee rate' : 'No cheaper network fee quote available'}>
                  <span style={{ display: 'inline-flex' }}>
                    <Switch size="1" checked={program.feeMode == 'custom'} onCheckedChange={(checked) => {
                      const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                      copy.feeMode = checked ? 'custom' : 'standard';
                      setProgram(copy);
                      if (checked)
                        refreshFeeQuote();
                    }} />
                  </span>
                </Tooltip>
              </Flex>
            </div>
          </Box>
        }
        {
          asset != -1 && program instanceof ProgramAnticast &&
          <>
            <Box mt="4" width="100%">
              <Tooltip content='Transaction hash of "Send transaction" transaction that has relay success'>
                <TextField.Root size="3" placeholder={'"Send transaction" transaction hash'} type="text" value={program.broadcastHash || ''} onChange={(e) => {
                  const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                  copy.broadcastHash = e.target.value;
                  setProgram(copy);
                }} />
              </Tooltip>
            </Box>
            <Box mt="4" width="100%">
              <Tooltip content='Transaction hash of "Cross-chain transaction" transaction'>
                <TextField.Root size="3" placeholder={'"Cross-chain transaction" transaction hash'} type="text" value={program.attestateHash || ''} onChange={(e) => {
                  const copy = Object.assign(Object.create(Object.getPrototypeOf(program)), program);
                  copy.attestateHash = e.target.value;
                  setProgram(copy);
                }} />
              </Tooltip>
            </Box>
            <Flex justify="center" pt="4">
              <Text color="gray" size="1" weight="medium">{ program.attestateHash.length > 0 ? 'Refund excessive token reserve' : 'Refund fully due to missing off-chain tx' }</Text>
            </Flex>
          </>
        }
        {
          asset != -1 && !proMode && gasLimit.length > 0 && gasPrice.length > 0 &&
          <div className="dl" style={{ marginTop: 18 }}>
            <div className="dl-row"><span className="dl-k">Gas limit</span><span className="dl-v num">{ new BigNumber(gasLimit).toNumber().toLocaleString() } units</span></div>
            <div className="dl-row"><span className="dl-k">Fee</span><span className="dl-v num">{ UiUtil.toMoney(gasAsset, maxFeeValue) }</span></div>
          </div>
        }
        {
          proMode &&
          <Box mt="5">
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
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  <Button size="3" variant="outline" color="gray" style={{ outlineColor: 'red', height: 'var(--space-7)' }} disabled={!!programError || loadingTransaction || loadingGasPriceAndPrice} loading={loadingGasPriceAndPrice}>
                    Auto
                    <DropdownMenu.TriggerIcon />
                  </Button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Content>
                  <DropdownMenu.Item disabled={!!programError || loadingTransaction || loadingGasPriceAndPrice} onClick={() => calculateTransactionGas(0.95)} shortcut="> 95%">Fastest</DropdownMenu.Item>
                  <DropdownMenu.Item disabled={!!programError || loadingTransaction || loadingGasPriceAndPrice} onClick={() => calculateTransactionGas(0.75)} shortcut="> 75%">Fast</DropdownMenu.Item>
                  <DropdownMenu.Item disabled={!!programError || loadingTransaction || loadingGasPriceAndPrice} onClick={() => calculateTransactionGas(0.50)} shortcut="> 50%">Medium</DropdownMenu.Item>
                  <DropdownMenu.Item disabled={!!programError || loadingTransaction || loadingGasPriceAndPrice} onClick={() => calculateTransactionGas(0.25)} shortcut="> 25%">Slow</DropdownMenu.Item>
                  <DropdownMenu.Item disabled={!!programError || loadingTransaction || loadingGasPriceAndPrice} onClick={() => calculateTransactionGas(0.10)} shortcut="> 10%">Slowest</DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Root>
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
        params.note != null &&
        <Callout.Root size="1" variant="surface" mt="2" color="yellow" style={{ borderRadius: 'var(--r-lg, 16px)' }}>
          <Callout.Icon>
            <Icon path={mdiAlertCircleOutline} size={1} />
          </Callout.Icon>
          <Callout.Text style={{ whiteSpace: 'pre-wrap' }}>{ params.note }</Callout.Text>
        </Callout.Root>
      }
      {
        program instanceof ProgramRoute &&
        <>
          <Box px="0" pt="4">
            <div className="callout warn">
              <Icon path={mdiTimelapse} size={1} />
              <span>Claim is free of charge but takes a bit more time to submit</span>
            </div>
            {
              powProgress != null &&
              <Box pt="3" px="3">
                <Progress value={powProgress} size="3" color="jade" />
                <Flex pt="2" gap="1" justify="center" align="center">
                  <Icon path={mdiShovel} size={0.6} />
                  <Text style={{ whiteSpace: 'pre-wrap' }} size="1">Solving the captcha { powProgress.toFixed(1) }%</Text>
                </Flex>
              </Box>
            }
          </Box>
        </>
      }
      {
        (program instanceof ProgramTransfer ? program.to.some((item) => item.address.length > 0 || String(item.value).length > 0) : program instanceof ProgramWithdraw ? program.address.length > 0 || program.value.length > 0 : true) && (programError || simulationError || (transactionError && !gasReviewHint)) ?
        <div className="callout err" style={{ marginTop: 8 }}>
          <Icon path={mdiAlertCircleOutline} size={1} />
          <span>{ programError || simulationError || transactionError }</span>
        </div> : null
      }
      {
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
      }
      <p className="tiny" style={{ textAlign: 'center', marginTop: 12, color: gasReviewHint ? 'var(--warn)' : 'var(--text-3)' }}>{ gasReviewHint ? '"Review action" to set gas price/limit' : 'Signed locally · broadcast to the P2P network' }</p>
    </Box>
  )
}