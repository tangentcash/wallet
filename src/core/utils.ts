import { AssetId } from "tangentsdk/algorithm";
import { RPC } from "tangentsdk/rpc";
import { UiUtil } from "tangentsdk/ui";
import { Exchange } from "./exchange";
import BigNumber from "bignumber.js";

export async function tipNumber(): Promise<number> {
  const value = await RPC.getBlockTipNumber();
  if (typeof value == 'string')
    return new BigNumber(value, 16).toNumber();
  if (BigNumber.isBigNumber(value))
    return (value as BigNumber).toNumber();
  return Number(value) || 0;
}

export function toChainAssetSymbol(asset: AssetId): string {
  return asset.token ? (asset.chain ? asset.chain + ' ' : '') + asset.token : (asset.chain || UiUtil.toAssetSymbol(asset));
}
export function toFancyMoneyChain(asset: AssetId | null, value: string | number | BigNumber | null): string {
  return asset?.token ? toFancyMoney(null, value) + ' ' + toChainAssetSymbol(asset) : toFancyMoney(asset, value);
}
export function secondsToDuration(baseSeconds: number, short?: boolean): string {
  if (!baseSeconds)
    return "0 seconds";

  const SEC_PER_MIN = 60.0;
  const SEC_PER_HOUR = 60.0 * SEC_PER_MIN;
  const SEC_PER_DAY = 24.0 * SEC_PER_HOUR;
  const SEC_PER_WEEK = 7.0 * SEC_PER_DAY;
  const SEC_PER_MONTH = (365.2425 / 12.0) * SEC_PER_DAY;
  const SEC_PER_YEAR = 365.2425 * SEC_PER_DAY;
  const toDuration = (value: number, duration: string): string => `${Math.round(value)}${short ? duration : (' ' + duration)}${!short && value > 1 ? "s" : ""}`;
  const seconds = Math.round(baseSeconds);
  if (seconds >= SEC_PER_YEAR)
    return toDuration(seconds / SEC_PER_YEAR, short ? "y" : "year");
  else if (seconds >= SEC_PER_MONTH)
    return toDuration(seconds / SEC_PER_MONTH, short ? "M" : "month");
  else if (seconds >= SEC_PER_WEEK)
    return toDuration(seconds / SEC_PER_WEEK, short ? "w" : "week");
  else if (seconds >= SEC_PER_DAY)
    return toDuration(seconds / SEC_PER_DAY, short ? "d" : "day");
  else if (seconds >= SEC_PER_HOUR)
    return toDuration(seconds / SEC_PER_HOUR, short ? "h" : "hour");
  else if (seconds >= SEC_PER_MIN)
    return toDuration(seconds / SEC_PER_MIN, short ? "m" : "minute");
  return toDuration(seconds, short ? "s" : "second");
}
export function toFancyPrecision(value: string | number | BigNumber | null, asset?: AssetId | null): BigNumber | null {
  let numeric: BigNumber | null = value ? new BigNumber(BigNumber.isBigNumber(value) ? value.toPrecision(12) : value) : null;
  if (numeric) {
    if (asset != null && asset.id == Exchange.equityAsset.id) {
      numeric = numeric?.multipliedBy(Exchange.equityRate);
    }
    
    const test = numeric.abs();
    if (test.gte(100))
      numeric = numeric.decimalPlaces(2);
    else if (test.gte(10))
      numeric = numeric.decimalPlaces(3);
    else if (test.gte(1))
      numeric = numeric.decimalPlaces(4);
  }
  return numeric;
}
export function toFancyValue(asset: AssetId | null, value: string | number | BigNumber | null, delta: boolean, trailing: boolean) {
  return UiUtil.toValue(asset, toFancyPrecision(value, asset), delta, trailing);
}
export function toFancyMoney(asset: AssetId | null, value: string | number | BigNumber | null, delta?: boolean) {
  return UiUtil.toMoney(asset, toFancyPrecision(value, asset), delta);
}
// Transaction payloads are high-entropy bytes: compression is pointless, but base64url transports
// them ~50% shorter than hex. Same canonical bytes, denser alphabet.
export function encodeTxParam(data: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < data.length; ++i)
    binary += String.fromCharCode(data[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeTxParam(value: string): string {
  let base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 != 0)
    base64 += '=';
  const binary = atob(base64);
  let hex = '0x';
  for (let i = 0; i < binary.length; ++i)
    hex += binary.charCodeAt(i).toString(16).padStart(2, '0');
  return hex;
}