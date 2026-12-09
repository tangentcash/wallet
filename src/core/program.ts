import { AssetId, Hashsig, Signing, Uint256 } from "tangentsdk/algorithm";
import { SchemaUtil, Stream } from "tangentsdk/serialization";
import { Transactions } from "tangentsdk/schema";
import BigNumber from "bignumber.js";

export type TransferRecipient = {
  address: string,
  value: string | BigNumber
};

export type WithdrawQuote = {
  chain: string,
  signature: string,
  fee: BigNumber,
  expiryBlockNumber: BigNumber
};

export type SetupChanges = {
  blockProduction?: 'enable' | 'disable',
  blockProductionStake?: string | BigNumber,
  bridgeParticipation?: 'enable' | 'disable',
  bridgeParticipationStake?: string | BigNumber,
  attestations?: { asset: AssetId, stake: string | BigNumber | null, minFee?: string | BigNumber }[],
  bridges?: { asset: AssetId, securityLevel?: string | BigNumber, feeRate?: string | BigNumber }[],
  migrations?: { broadcastHash: string, participant: string }[]
};

export class NativeBuilder {
  static template(type: any, asset: AssetId, args: Record<string, any>): string {
    const stream = new Stream();
    SchemaUtil.store(stream, {
      signature: new Hashsig(),
      asset: asset,
      nonce: new Uint256(0),
      gasPrice: new BigNumber(0),
      gasLimit: new Uint256(0),
      ...args
    }, type);
    return stream.encode();
  }
  static transfer(payAsset: AssetId, recipients: TransferRecipient[]): string {
    const parsed = recipients.map((item) => {
      const target = Signing.decodeAddress((item.address || '').trim());
      if (!target || target.data.length != 20)
        throw new Error('Not a valid tangent address: ' + item.address);

      const value = new BigNumber(String(item.value).trim());
      if (!value.isFinite() || !value.gt(0))
        throw new Error('Not a valid transfer value: ' + item.value);

      return { to: target, value: value };
    });
    if (!parsed.length)
      throw new Error('At least one recipient is required');

    if (parsed.length > 1)
      return NativeBuilder.template(new Transactions.Transfer.Many(), payAsset, { to: parsed });

    return NativeBuilder.template(new Transactions.Transfer.One(), payAsset, { to: parsed[0].to, value: parsed[0].value });
  }
  static setup(payAsset: AssetId, changes: SetupChanges): string {
    const attestations = (changes.attestations || []).map((item) => ({
      asset: item.asset,
      stake: item.stake != null ? new BigNumber(item.stake) : new BigNumber(NaN),
      hasMinFee: item.minFee != null && String(item.minFee).length > 0,
      minFee: item.minFee != null && String(item.minFee).length > 0 ? new BigNumber(item.minFee) : undefined
    })).sort((a, b) => a.asset.toUint256().compareTo(b.asset.toUint256()));
    const bridges = (changes.bridges || []).map((item) => ({
      asset: item.asset,
      securityLevel: item.securityLevel != null && String(item.securityLevel).length > 0 ? new Uint256(new BigNumber(String(item.securityLevel)).toNumber()) : undefined,
      feeRate: item.feeRate != null && String(item.feeRate).length > 0 ? new BigNumber(String(item.feeRate)) : undefined
    })).sort((a, b) => a.asset.toUint256().compareTo(b.asset.toUint256()));
    const migrations = (changes.migrations || []).map((item) => ({
      broadcastHash: new Uint256(item.broadcastHash),
      participant: Signing.decodeAddress(item.participant)
    })).sort((a, b) => a.broadcastHash.compareTo(b.broadcastHash));
    if (!changes.blockProduction && !changes.bridgeParticipation && !attestations.length && !bridges.length && !migrations.length)
      throw new Error('Setup transaction is empty');

    return NativeBuilder.template(new Transactions.Setup(), payAsset, {
      hasProduction: changes.blockProduction != null,
      productionStake: changes.blockProduction == 'enable' ? new BigNumber(String(changes.blockProductionStake)) : changes.blockProduction == 'disable' ? new BigNumber(NaN) : undefined,
      hasParticipation: changes.bridgeParticipation != null,
      participationStake: changes.bridgeParticipation == 'enable' ? new BigNumber(String(changes.bridgeParticipationStake)) : changes.bridgeParticipation == 'disable' ? new BigNumber(NaN) : undefined,
      migrations,
      attestations,
      bridges
    });
  }
  static withdraw(payAsset: AssetId, bridgeHash: string, address: string, value: string | BigNumber, quote?: WithdrawQuote | null): string {
    if ((address || '').length == 0 || Signing.decodeAddress(address) != null)
      throw new Error('Not a valid destination network address');

    const amount = new BigNumber(String(value));
    if (!amount.isFinite() || !amount.gt(0))
      throw new Error('Not a valid withdrawal value');

    const args: Record<string, any> = {
      bridgeHash: new Uint256(bridgeHash),
      address: address,
      value: amount
    };
    if (quote != null) {
      if (quote.chain != payAsset.chain)
        throw new Error('Custom fee quote is for a different asset, refresh the quote');

      args.quoteExtension = true;
      args.quoteExtensionSignature = new Hashsig(quote.signature);
      args.quoteExtensionFeeRate = quote.fee;
      args.quoteExtensionBlockNumber = new Uint256(quote.expiryBlockNumber.toString());
    }
    return NativeBuilder.template(new Transactions.Withdraw(), payAsset, args);
  }
  static route(payAsset: AssetId, bridgeHash: string, routingAddress?: string): string {
    const bridge = new Uint256(bridgeHash);
    if (!bridge.gt(0))
      throw new Error('Not a valid vault instance');

    return NativeBuilder.template(new Transactions.Route(), payAsset, {
      bridgeHash: bridge,
      routingAddress: (routingAddress || '').trim()
    });
  }
  static anticast(payAsset: AssetId, broadcastHash: string, attestateHash?: string): string {
    const broadcast = new Uint256(broadcastHash);
    if (!broadcast.gt(0))
      throw new Error('Fill out the "Send transaction" tx hash');

    const attestate = attestateHash != null && attestateHash.length > 0 ? new Uint256(attestateHash) : null;
    if (attestate != null && !attestate.gt(0))
      throw new Error('Fill out the "Cross-chain transaction" tx hash');

    return NativeBuilder.template(new Transactions.Anticast(), payAsset, {
      attestateExtension: attestate != null ? true : undefined,
      attestateHash: attestate != null ? attestate : undefined,
      broadcastHash: broadcast
    });
  }
}
