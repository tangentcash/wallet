import { Activity, createElement, lazy, StrictMode, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import { BrowserRouter, NavigateFunction, Route, Routes, StaticRouter, matchRoutes, useLocation, UNSAFE_LocationContext, UNSAFE_RouteContext, type Location as RouterLocation, type RouteMatch } from "react-router";
import { Box, Theme } from "@radix-ui/themes";
import { AssetId, Uint256, Hashsig, Chain, Signing, Seckey, Pubkey, Pubkeyhash } from 'tangentsdk/algorithm';
import { WalletKeychain, WalletType, NetworkType, TransactionInput, TransactionOutput, RPC } from 'tangentsdk/rpc';
import { SchemaUtil, Stream, Viewable } from 'tangentsdk/serialization';
import { UiUtil } from 'tangentsdk/ui';
import { Messages } from "tangentsdk/schema";
import { AppStorage, BigStorage, SafeStorage, StorageField } from "./storage";
import { Alert, AlertBox, AlertType } from "./../components/alert";
import { Navbar } from "../components/navbar";
import Regtest from './../configs/regtest.json';
import Testnet from './../configs/testnet.json';
import Mainnet from './../configs/mainnet.json';
import BigNumber from "bignumber.js";

BigNumber.config({ DECIMAL_PLACES: 18, ROUNDING_MODE: 1 });

type AlivePage = {
  key: string,
  routeId: string,
  location: RouterLocation,
  matches: RouteMatch[] | null
};

export type MarkerData = {
  path: string,
  at: number,
  data: Record<string, unknown>
};

export class SsrMarker {
  static readonly maxAgeMs = 660000;

  static serialize(marker: MarkerData): string {
    return JSON.stringify(SsrMarker.tag(marker)).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  }
  static deserialize<T = MarkerData>(json: string): T {
    const revive = (value: unknown): unknown => {
      if (value == null || typeof value != 'object')
        return value;
      if (Array.isArray(value))
        return value.map(revive);
      if ('$b' in value && typeof value.$b == 'string')
        return new BigNumber(value.$b, 10);
      if ('$a' in value && value.$a != null && typeof value.$a == 'object' && !Array.isArray(value.$a)) {
        const asset: Record<string, unknown> = Object.create(AssetId.prototype) as Record<string, unknown>;
        for (const [key, item] of Object.entries(value.$a))
          asset[key] = revive(item);
        return asset;
      }
      if ('$u' in value && typeof value.$u == 'string')
        return new Uint8Array((value.$u.match(/.{2}/g) || []).map((h) => parseInt(h, 16)));
      if ('$d' in value && typeof value.$d == 'string')
        return new Date(value.$d);
      const result: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value))
        result[key] = revive(item);
      return result;
    };
    return revive(JSON.parse(json)) as T;
  }
  private static tag(value: unknown): unknown {
    if (value == null)
      return value;
    if (BigNumber.isBigNumber(value))
      return { $b: value.toString(10) };
    if (value instanceof AssetId)
      return { $a: SsrMarker.tag({ ...value }) };
    if (value instanceof Uint8Array)
      return { $u: Array.from(value, (b) => b.toString(16).padStart(2, '0')).join('') };
    if (value instanceof Date)
      return { $d: value.toISOString() };
    if (Array.isArray(value))
      return value.map(SsrMarker.tag);
    if (typeof value == 'object') {
      const result: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value)) {
        const tagged = SsrMarker.tag(item);
        if (tagged !== undefined)
          result[key] = tagged;
      }
      return result;
    }
    return value;
  }
}

export type SsrPageMeta = {
  title: string,
  description: string,
  canonical: string | null,
  robots: string | null,
  notFound: boolean,
  jsonLd: unknown[] | null,
  image: { label: string, value: string, delta?: string, labelAccent?: boolean }[] | null,
  titleAccent: string | null
};

export type SsrPage = {
  load?: (params: Record<string, string | undefined>, query: URLSearchParams) => Promise<Record<string, unknown> | null>,
  meta?: (params: Record<string, string | undefined>, data: Record<string, unknown> | null, query: URLSearchParams) => SsrPageMeta
};

export type ExtendedField = {
  transactionTime: number,
  tokenStandard: string | null,
  blocking: boolean
};

export const ASSET_INFORMATION: Record<string, ExtendedField> = {
  "ADA": {
    transactionTime: 22,
    tokenStandard: 'Native',
    blocking: false
  },
  "arbETH": {
    transactionTime: 1,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "AVAX": {
    transactionTime: 3,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "baseETH": {
    transactionTime: 1,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "BCH": {
    transactionTime: 60,
    tokenStandard: null,
    blocking: false
  },
  "blastETH": {
    transactionTime: 3,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "BNB": {
    transactionTime: 1,
    tokenStandard: 'BEP20',
    blocking: false
  },
  "BSV": {
    transactionTime: 12,
    tokenStandard: null,
    blocking: false
  },
  "BTC": {
    transactionTime: 60,
    tokenStandard: null,
    blocking: false
  },
  "BTG": {
    transactionTime: 60,
    tokenStandard: null,
    blocking: false
  },
  "CELO": {
    transactionTime: 2,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "DASH": {
    transactionTime: 15,
    tokenStandard: null,
    blocking: false
  },
  "DGB": {
    transactionTime: 2,
    tokenStandard: null,
    blocking: false
  },
  "DOGE": {
    transactionTime: 6,
    tokenStandard: null,
    blocking: false
  },
  "ETC": {
    transactionTime: 14,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "ETH": {
    transactionTime: 14,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "XDAI": {
    transactionTime: 6,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "LTC": {
    transactionTime: 15,
    tokenStandard: null,
    blocking: false
  },
  "lineaETH": {
    transactionTime: 3,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "POL": {
    transactionTime: 3,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "opETH": {
    transactionTime: 3,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "SOL": {
    transactionTime: 1,
    tokenStandard: 'SPL',
    blocking: false
  },
  "TRX": {
    transactionTime: 2,
    tokenStandard: 'TRC20',
    blocking: false
  },
  "XEC": {
    transactionTime: 60,
    tokenStandard: null,
    blocking: false
  },
  "XLM": {
    transactionTime: 1,
    tokenStandard: null,
    blocking: false
  },
  "XMR": {
    transactionTime: 40,
    tokenStandard: null,
    blocking: true
  },
  "XRP": {
    transactionTime: 1,
    tokenStandard: null,
    blocking: false
  },
  "ZEC": {
    transactionTime: 20,
    tokenStandard: null,
    blocking: false
  },
  "zkETH": {
    transactionTime: 3,
    tokenStandard: 'ERC20',
    blocking: false
  },
  "rbhETH": {
    transactionTime: 3,
    tokenStandard: 'ERC20',
    blocking: false
  },
}

export type DecodedTransaction = {
  typename: string,
  type: number,
  signature: Uint8Array,
  asset: AssetId,
  gasPrice: BigNumber,
  gasLimit: Uint256,
  nonce: number,
  instruction: Uint8Array
}

export type ConnectionState = {
  traffic: number;
  messages: number;
  time: Date | null;
  active: boolean;
};

export type AppState = {
  count: number,
  setState: Function | null,
  setNavigation: NavigateFunction | null
}

export type AppDefs = {
  cachePrefix: string | null
};

export type AppProps = {
  validator: string | null,
  exchange: string | null,
  account: string | null,
  appearance: 'dark' | 'light',
  disableCookies: boolean
}

export enum AppPermission {
  Unchanged,
  ReadOnly,
  ReadWrite,
  Reset
}

export class AppData {
  static syncs: ((success: boolean) => void)[] = [];
  static root: Root | null = null;
  static server: ConnectionState | null = null;
  static state: AppState = {
    count: 0,
    setState: null,
    setNavigation: null
  };
  static defs: AppDefs = {
    cachePrefix: null
  };
  static props: AppProps = {
    validator: null,
    exchange: null,
    account: null,
    appearance: 'dark',
    disableCookies: false
  };

  static mayNotify: boolean = false;
  static platform: 'desktop' | 'mobile' | 'unknown' = 'unknown';
  static wallet: WalletKeychain | null = null;
  static tip: BigNumber | null = null;
  static tauriRef: any = null;
  static ssr: Record<string, unknown> | null = null;
  static ssrPath: string | null = null;
  static approveTransaction: ((proof: { hash: Uint256, message: Uint8Array, signature: Hashsig } | null) => void) | null = null;

  static preload(data: Record<string, unknown> | null, path?: string | null): void {
    this.ssr = data;
    this.ssrPath = data != null ? path ?? null : null;
    const seed = data != null && 'tip' in data ? data.tip : undefined;
    const tip = typeof seed == 'number' || typeof seed == 'string' ? new BigNumber(seed) : BigNumber.isBigNumber(seed) ? seed : null;
    this.tip = tip != null && tip.isFinite() ? tip : null;
  }
  private static verifyAccount(top: [WalletType, string | string[]]): boolean {
    return top != null && Array.isArray(top) && top.length == 2 && typeof top[0] == 'string' && (Array.isArray(top[1]) || typeof top[1] == 'string');
  }
  private static tryWalletKeychain(type: WalletType, secret: string | string[]): WalletKeychain | null {
    let data: WalletKeychain | null = null;
    switch (type) {
      case WalletType.Mnemonic: {
        if (!Array.isArray(secret) || typeof secret == 'string')
          return null;

        data = WalletKeychain.fromMnemonic(secret);
        break;
      }
      case WalletType.SecretKey: {
        if (Array.isArray(secret) || typeof secret != 'string')
          return null;

        data = WalletKeychain.fromSecretKey(secret);
        break;
      }
      case WalletType.PublicKey: {
        if (Array.isArray(secret) || typeof secret != 'string')
          return null;

        data = WalletKeychain.fromPublicKey(secret);
        break;
      }
      case WalletType.Address: {
        if (Array.isArray(secret) || typeof secret != 'string')
          return null;

        data = WalletKeychain.fromAddress(secret);
        break;
      }
    }
    return data && data.isValid() ? data : null;
  }
  private static applyWalletKeychain(data: WalletKeychain, network: NetworkType | null, type: AppPermission): void {
    this.wallet = data;
    this.props.account = this.wallet.address;
    if (type != AppPermission.Unchanged)
      this.reconfigure(network, type);
    this.save();
  }
  private static nodeMessage(method: string, data: { args: any, result: any } | { args: any, error: unknown }, size: number): void {
    const bytes = 100 + size;
    if (AppData.server != null) {
      AppData.server.traffic += bytes;
      AppData.server.time = new Date();
      AppData.server.active = true;
      ++AppData.server.messages;
    } else {
      AppData.server = { traffic: bytes, messages: 0, time: new Date(), active: true };
    }
    
    const error = (data as any).error;
    if (error) {
      console.error('[rpc]', method, data);
      if (!AppData.isSSR())
        AlertBox.open(AlertType.Error, `${error.message || error} on ${method}`);
    } else {
      console.log('[rpc]', method, data);
    }
  }
  static save(silent: boolean = false): void {
    AppStorage.set(StorageField.App, this.props);
    this.setCookie();
    if (!silent) {
      this.setState();
    }
  }
  private static render(): void {
    const element = document.getElementById("root") as HTMLElement;
    this.root = createRoot(element);
    if (this.isDev()) {
      this.root.render(
        <StrictMode>
          <App />
        </StrictMode>
      );
    } else {
      this.root.render(<App />);
    }
  }
  private static async tauri(): Promise<any> {
    if (!this.tauriRef) {
      const { core } = await import('@tauri-apps/api');
      this.tauriRef = core;
    }
    return this.tauriRef;
  }
  private static syncSystemBars(): void {
    const native = typeof window != 'undefined' ? (window as { TangentNative?: { setSystemBars(dark: boolean): void }; }).TangentNative : undefined;
    if (native != null && typeof native.setSystemBars == 'function') {
      try {
        native.setSystemBars(this.props.appearance === 'dark');
      } catch { }
    }
  }
  static async restoreWallet(passphrase: string, network?: NetworkType): Promise<boolean> {
    const status = await SafeStorage.restore(passphrase);
    if (!status)
      return false;
    
    const accounts = (await SafeStorage.get(StorageField.Accounts)) || [];
    const top = Array.isArray(accounts) && accounts.length > 0 ? accounts[0] || null : null;
    const base = this.verifyAccount(top) ? this.tryWalletKeychain(top[0] as WalletType, top[1]) : null;
    if (!base)
      return false;

    this.applyWalletKeychain(base, network || null, AppPermission.ReadWrite);
    return true;
  }
  static async resetWallet(secret: string | string[], type: WalletType, network?: NetworkType): Promise<boolean> {
    const next = this.tryWalletKeychain(type, secret)
    if (!next)
      return false;

    const accounts = (await SafeStorage.get(StorageField.Accounts)) || [];
    const status = await SafeStorage.set(StorageField.Accounts, Array.isArray(accounts) ? [[type, secret], ...accounts] : [[type, secret]]);
    if (!status)
      return false;

    this.applyWalletKeychain(next, network || null, AppPermission.Reset);
    return !!status;
  }
  static clearWallet(): void {
    SafeStorage.clear();
    this.wallet = null;
    this.setState();
  }
  static async switchWallet(index: number): Promise<boolean> {
    const accounts = (await SafeStorage.get(StorageField.Accounts)) || [];
    if (!Array.isArray(accounts) || index >= accounts.length) {
      return false;
    }

    const next = accounts[index]; accounts.splice(index, 1);
    const target = this.verifyAccount(next) ? this.tryWalletKeychain(next[0], next[1]) : null;
    const status = await SafeStorage.set(StorageField.Accounts, target ? [next, ...accounts] : accounts);
    if (!status || !target) {
      this.save();
      return false;
    }

    this.applyWalletKeychain(target, null, AppPermission.Unchanged);
    return true;
  }
  static async destroyWallet(fully: boolean): Promise<boolean | 'wipe'> {
    const destroyEverything = (): 'wipe' => {
      SafeStorage.wipe();
      this.wallet = null;
      this.props.account = null;
      this.setState();
      this.setCookie();
      return 'wipe';
    };
    if (fully) {
      return destroyEverything();
    } else if (!SafeStorage.hasDecryptedKey()) {
      return false;
    }

    const accounts = (await SafeStorage.get(StorageField.Accounts)) || [];
    if (!Array.isArray(accounts)) {
      return false;
    } else if (accounts.length == 1) {
      return destroyEverything();
    }

    let index = 0;
    for (index = 1; index < accounts.length; index++) {
      const top = accounts[index];
      if (this.verifyAccount(top) && this.tryWalletKeychain(top[0], top[1])) {
        break;
      }
    }
    
    const top = index < accounts.length ? this.tryWalletKeychain(accounts[index][0], accounts[index][1]) : null;
    accounts.splice(0, index);
    if (!top || !accounts.length) {
      return destroyEverything();
    }

    const status = await SafeStorage.set(StorageField.Accounts, accounts);
    if (!status) {
      return false;
    }

    this.applyWalletKeychain(top, null, AppPermission.Unchanged);
    return true;
  }
  static async getWalletAddresses(): Promise<(string | null)[]> {
    const result: (string | null)[] = [];
    const accounts = (await SafeStorage.get(StorageField.Accounts)) || [];
    if (Array.isArray(accounts)) {
      for (let i = 0; i < accounts.length; i++) {
        const target = accounts[i];
        const account = this.verifyAccount(target) ? this.tryWalletKeychain(target[0], target[1]) : null;
        result.push(account?.address || null);
      }
    }
    return result;
  }
  static decodeTransaction(data: string | Uint8Array): DecodedTransaction {
    const message = typeof data == 'string' ? Stream.decode(data) : new Stream(data);
    const readType = () => {
      const t = message.readType();
      return t == null ? Viewable.Invalid : t;
    };
    const type = message.readInteger(readType());
    const signature = message.readBinaryString(readType());
    const asset = message.readInteger(readType());
    const layout = readType();
    const gasPrice = layout > Viewable.DecimalPos2 ? new BigNumber(0) : message.readDecimal(layout);
    const gasLimit = message.readInteger(layout > Viewable.DecimalPos2 ? layout : readType());
    const nonce = message.readInteger(readType());
    if (type == null || signature == null || asset == null || gasPrice == null || gasLimit == null || nonce == null)
      throw new Error('Transaction data is malformed');

    const type32 = type.toInteger();
    const typename: string | null = UiUtil.toTransactionType(type32);
    if (!typename)
      throw new Error('Transaction type ' + type.toCompactHex() + ' is not among valid ones');

    if (signature != null && signature.length != 0 && signature.length > Chain.size.HASHSIG)
      throw new Error('Transaction signature is not in valid format');

    if (nonce.gt(0) && !nonce.isSafeInteger())
      throw new Error('Transaction nonce is out of range');

    let targetSignature = signature;
    if (targetSignature.length < Chain.size.HASHSIG) {
      targetSignature = new Uint8Array(Chain.size.HASHSIG);
      targetSignature.set(signature);
      targetSignature.fill(0, signature.length);
    }

    return {
      typename: typename,
      type: type32,
      signature: targetSignature,
      asset: asset.gt(0) ? new AssetId(asset.toUint8Array()) : new AssetId(),
      gasPrice: gasPrice,
      gasLimit: gasLimit,
      nonce: nonce.toInteger(),
      instruction: message.data.slice(message.seek)
    }
  }
  static async buildWalletTransaction(props: TransactionInput, options?: { nonceFresh?: boolean }): Promise<TransactionOutput> {
    const address = this.getWalletAddress();
    if (!address)
      throw new Error('Account address is not available');

    const secretKey = this.getWalletSecretKey();
    if (!secretKey) {
      throw new Error('Account private key is not available');
    }

    let resolvedNonce: BigNumber | null = null;
    if (options?.nonceFresh && props.nonce) {
      try {
        const provided = new BigNumber(props.nonce).integerValue(BigNumber.ROUND_DOWN);
        if (provided.gte(0))
          resolvedNonce = provided;
      } catch { }
    }
    if (resolvedNonce == null) {
      const nonce = await RPC.getNextAccountNonce(address);
      const nextNonce = typeof nonce == 'string' ? new BigNumber(nonce, 16) : (nonce != null ? nonce : new BigNumber(0));
      resolvedNonce = nextNonce;
      try {
        if (!props.nonce)
          throw false;

        const provided = new BigNumber(props.nonce).integerValue(BigNumber.ROUND_DOWN);
        if (provided.gte(nextNonce))
          resolvedNonce = provided;
      } catch { }
    }
    props.nonce = resolvedNonce;
    
    try {
      if (!props.gasPrice)
        throw false;

      props.gasPrice = new BigNumber(props.gasPrice);
      if (!props.gasPrice.gte(0))
        throw false;
    } catch {
      props.gasPrice = new BigNumber(0);
    }
    
    try {
      if (!props.gasLimit)
        throw false;

      props.gasLimit = new BigNumber(props.gasLimit).integerValue(BigNumber.ROUND_DOWN);
      if (!props.gasLimit.gt(0))
        throw false;
    } catch {
      props.gasLimit = new BigNumber(1_000_000);
    }

    const transaction = {
      signature: new Hashsig(),
      asset: props.asset,
      nonce: new Uint256(props.nonce.toString()),
      gasPrice: props.gasPrice,
      gasLimit: new Uint256(props.gasLimit.toString()),
      ...props.method.args
    };
    const stream = new Stream();
    SchemaUtil.store(stream, transaction, Messages.asSigningSchema(props.method.type));

    const signature = Signing.sign(stream.hash(), secretKey);
    if (!signature)
      throw new Error('Failed to sign a transaction');

    transaction.signature = signature;
    SchemaUtil.store(stream.clear(), transaction, props.method.type);
    return { hash: stream.hash().toHex(), data: stream.encode(), body: transaction, receipt: null };
  }
  static async buildWalletTransactionWithAutoGasLimit(props: TransactionInput): Promise<TransactionOutput> {
    const hasGasLimit = props.gasLimit != null;
    const intermediate = await this.buildWalletTransaction(props);
    if (hasGasLimit)
      return intermediate;

    let receipt = null;
    try {
      receipt = await RPC.simulateTransaction(intermediate.data);
      if (!receipt)
        throw new Error('failed to fetch the receipt');

      receipt.relative_gas_use = typeof receipt.relative_gas_use == 'string' ? new BigNumber(receipt.relative_gas_use, 16) : receipt.relative_gas_use;
      if (receipt.relative_gas_use != null && BigNumber.isBigNumber(receipt.relative_gas_use) && receipt.relative_gas_use.gte(0)) {
        intermediate.body.gasLimit = new Uint256(receipt.relative_gas_use.toString());
      } else {
        throw new Error('Cannot fetch transaction gas limit');
      }
    } catch (exception) {
      throw new Error('Cannot fetch transaction gas limit: ' + (exception as Error).message);
    }
    
    props.nonce = intermediate.body.nonce.toString();
    props.gasLimit = intermediate.body.gasLimit.toString();
    const result = await this.buildWalletTransaction(props, { nonceFresh: true });
    if (result != null)
      result.receipt = receipt;
    return result;
  }
  static sync(forcefully?: boolean): Promise<boolean> {
    return new Promise<boolean>((resolve): any => {   
      if (!forcefully) {
        if (this.tip != null) {
            return resolve(true);
        } else if (this.ssr?.tip != null) {
          this.tip = typeof this.ssr.tip == 'number' || typeof this.ssr.tip == 'string' ? new BigNumber(this.ssr.tip) : BigNumber.isBigNumber(this.ssr.tip) ? this.ssr.tip : null;
          if (this.tip != null) {
            return resolve(true);
          }
        }
      }
      
      this.syncs.push(resolve);
      if (this.syncs.length == 1) {
        RPC.getBlockTipNumber().then((tipNumber: any) => {
          if (typeof tipNumber == 'string')
            this.tip = new BigNumber(tipNumber, 16);
          else if (BigNumber.isBigNumber(tipNumber))
            this.tip = tipNumber;
          else if (typeof tipNumber == 'number' && Number.isFinite(tipNumber))
            this.tip = new BigNumber(tipNumber);
          [...this.syncs].forEach((callback) => callback(true));
        }).catch(() => [...this.syncs].forEach((callback) => callback(false))).finally(() => this.syncs = []);
      }
    });
  }
  static async main(ssrNoRender?: boolean): Promise<void> {
    const props: AppProps | null = AppStorage.get(StorageField.App);
    if (this.isApp()) {
      this.tauri().then((tauri) => tauri.invoke('platform_type').then((value: string) => {
        this.platform = value as 'desktop' | 'mobile' | 'unknown';
        if (this.platform == 'mobile')
          document.documentElement.classList.add('tauri-mobile');
      }));
    }

    if (!props) {
      const systemThemeDark = typeof window != 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
      this.props.appearance = systemThemeDark ? 'dark' : 'light';
      this.save(true);
    } else {
      this.props = { ...this.props, ...props };
    }

    RPC.applyImplementation({
      onNodeMessage: this.nodeMessage,
      onCacheStore: (path: string, value: any): Promise<boolean> => BigStorage.set((this.defs.cachePrefix || 'V') + ':' + path, value),
      onCacheLoad: (path: string): Promise<any | null> => BigStorage.get((this.defs.cachePrefix || 'V') + ':' + path),
      onCacheKeys: (): Promise<string[]> => BigStorage.keys().then(x => x.filter((v) => v.startsWith((this.defs.cachePrefix || 'V'))).map((v) => v.substring((this.defs.cachePrefix || 'V').length + 1)))
    });
    this.setCookie();
    this.syncSystemBars();
    this.reconfigure(null, AppPermission.ReadOnly);
    if (ssrNoRender === true)
      return;
    this.render();
  }
  static reconfigure(network: NetworkType | null, type: AppPermission): void {
    const prevNetwork = AppStorage.get(StorageField.Network) || this.defaultNetwork();
    network = network ? network : prevNetwork;

    let resetNetwork = type == AppPermission.Reset;
    if (network != null) {
      resetNetwork = resetNetwork || prevNetwork != network;
      Chain.props = Chain[network];
      AppStorage.set(StorageField.Network, network);
    } 
      
    const config: { validatorUrl: string | null, exchangeUrl: string | null, cachePrefix: string | null } = (() => {
      if (network != NetworkType.Regtest && network != NetworkType.Testnet && network != NetworkType.Mainnet)
        network = this.defaultNetwork();
      switch (network) {
        case NetworkType.Regtest:
          return Regtest;
        case NetworkType.Testnet:
          return Testnet;
        case NetworkType.Mainnet:
          return Mainnet;
        default:
          throw new Error('Invalid network');
      }
    })();
    const mustReset = resetNetwork || !AppStorage.get(StorageField.App);
    this.defs.cachePrefix = config.cachePrefix;
    if (mustReset || !this.props.validator)
      this.props.validator = config.validatorUrl;
    if (mustReset || !this.props.exchange)
      this.props.exchange = config.exchangeUrl;
    if (!this.props.account) {
      this.props.account = AppStorage.get(StorageField.LegacyApp)?.account || null;
      this.save(true);
    }
    if (resetNetwork) {
      RPC.clearCache();
      RPC.disconnectSocket();
    }
    RPC.applyValidator(this.props.validator);
  }
  static openFile(type: string): Promise<Uint8Array | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = false;
      input.accept = type;
      input.onchange = (e) => {
        const target: any = e.target;
        if (target != null && target.files != null && target.files.length > 0) {
          const reader = new FileReader();
          reader.readAsArrayBuffer(target.files[0]);
          reader.onload = result => {
            const buffer: ArrayBuffer | null = result.target != null && result.target.result instanceof ArrayBuffer ? result.target.result as ArrayBuffer : null;
            resolve(buffer != null ? new Uint8Array(buffer) : null);
          };
          reader.onerror = () => resolve(null);
        }
        else
          resolve(null);
      };
      input.click();
    })
  }
  static saveFile(name: string, type: string, data: string): void {
    const link = document.createElement("a");
    document.body.appendChild(link);
    link.style.display = 'none';
    
    const target = window.URL.createObjectURL(new Blob([data], { type: type }));
    link.href = target;
    link.download = name;
    link.click();
    window.URL.revokeObjectURL(target);
    document.body.removeChild(link);
  }
  static setValidator(value: string | null): void {
    this.props.validator = value;
    RPC.applyValidator(this.props.validator);
    this.save();
  }
  static setExchange(value: string | null): void {
    this.props.exchange = value;
    this.save();
  }
  static setAppearance(value: 'dark' | 'light'): void {
    this.props.appearance = value;
    this.save();
    this.setState();
    this.syncSystemBars();
  }
  static setState(): void {
    if (this.state.setState != null)
      this.state.setState(++this.state.count);
  }
  static cookieSecure(): string {
    return typeof location != 'undefined' && location.protocol == 'https:' ? '; Secure' : '';
  }
  static setCookie() {
    try {
      const secure = AppData.cookieSecure();
      if (this.props.account != null && this.props.account.length > 0 && !this.props.disableCookies)
        document.cookie = `tga=${encodeURIComponent(this.props.account)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
      else
        document.cookie = `tga=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
    } catch { }
  }
  static setCookiesDisabled(disabled: boolean): void {
    if (this.props.disableCookies == disabled)
      return;
    this.props.disableCookies = disabled;
    this.save();
    if (disabled) {
      try {
        const secure = AppData.cookieSecure();
        document.cookie.split(';').forEach((entry) => {
          const name = entry.substring(0, entry.indexOf('=')).trim();
          if (name.length > 0)
            document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
        });
      } catch { }
    } else {
      this.setCookie();
      void import('./exchange').then((m) => m.Exchange.restoreCookie()).catch(() => { });
    }
  }
  static getWalletMnemonic(): string[] | null | undefined {
    return this.isWalletReady() ? this.wallet?.mnemonic : null;
  }
  static getWalletSecretKey(): Seckey | null | undefined {
    return this.isWalletReady() ? this.wallet?.secretKey : null;
  }
  static getWalletPublicKey(): Pubkey | null | undefined {
    return this.isWalletReady() ? this.wallet?.publicKey : null;
  } 
  static getWalletPublicKeyHash(): Pubkeyhash | null | undefined {
    return this.isWalletReady() ? this.wallet?.publicKeyHash : null;
  }
  static getWalletAddress(): string | null | undefined {
    const account = this.isWalletReady() ? this.wallet?.address : null;
    return account || this.props.account;
  }
  static getNetwork(): string {
    return AppStorage.get(StorageField.Network) || this.defaultNetwork();
  }
  static hasWalletSecretKey(): boolean {
    return this.getWalletSecretKey() != null;
  }
  static isWalletReady(): boolean {
    return this.wallet != null && this.wallet.isValid();
  }
  static isWalletExists(): boolean {
    return SafeStorage.hasEncryptedKey();
  }
  static isApp(): boolean {
    return typeof window != 'undefined' ? !!(window as any).__TAURI_INTERNALS__ || !!(window as any).__TAURI__ : false;
  }
  static isDev(): boolean {
    return (import.meta as any).env.DEV;
  }
  static isSSR(): boolean {
    return (globalThis as typeof globalThis & { __SSR__?: boolean }).__SSR__ === true;
  }
  static defaultNetwork(): NetworkType {
    return NetworkType.Mainnet;
  }
  static savedNetwork(): NetworkType | undefined {
    return AppStorage.get(StorageField.Network);
  }
}

export const BRAND = 'Tangent Cash';
export const ROUTE_DEFS: { id: string, path: string, wide?: boolean }[] = [
  { id: 'home', path: '/' },
  { id: 'settings', path: '/settings' },
  { id: 'explorer', path: '/explorer' },
  { id: 'approve', path: '/approve' },
  { id: 'block', path: '/block/:id' },
  { id: 'transaction', path: '/transaction/:id' },
  { id: 'program', path: '/program/:id' },
  { id: 'account', path: '/account/:id?' },
  { id: 'token', path: '/token/:handle' },
  { id: 'receive', path: '/receive' },
  { id: 'terms-of-use', path: '/terms-of-use' },
  { id: 'privacy-policy', path: '/privacy-policy' },
  { id: 'orderbook', path: '/market/:primary/:secondary', wide: true },
  { id: 'swap', path: '/swap/:booking' }
];
export function isWideRoute(id: string | null | undefined): boolean {
  return id != null && ROUTE_DEFS.some((route) => route.id == id && route.wide === true);
}

const PAGE_LOADERS = {
  explorer: () => import("./../pages/explorer"),
  'terms-of-use': () => import("./../pages/terms-of-use"),
  'privacy-policy': () => import("./../pages/privacy-policy"),
  error: () => import("./../pages/error"),
  settings: () => import("./../pages/settings"),
  account: () => import("./../pages/account"),
  receive: () => import("./../pages/receive"),
  block: () => import("./../pages/block"),
  transaction: () => import("./../pages/transaction"),
  token: () => import("./../pages/token"),
  program: () => import("./../pages/program"),
  approve: () => import("./../pages/approve"),
  markets: () => import("../pages/exchange/markets"),
  orderbook: () => import("../pages/exchange/orderbook"),
  swap: () => import("../pages/exchange/swap")
} satisfies Record<string, () => Promise<{ default: ComponentType, ssr?: SsrPage }>>;
const SSR_PAGES: Record<string, ReactNode> = { };
const SSR_HANDLERS: Record<string, SsrPage | undefined> = { };
const LAZY_PAGES: Record<string, LazyExoticComponent<ComponentType>> = Object.fromEntries(Object.entries(PAGE_LOADERS).map(([id, load]) => [id, lazy(load)]));
const MATCH_ROUTES = [...ROUTE_DEFS.map((route) => ({ path: route.path, id: route.id })), { path: '*', id: 'error' }];
const KEEP_ALIVE_LIMIT = 3;

export function brandTitle(base: string): string {
  return base.length < 1 ? BRAND : base.startsWith(BRAND) ? base : base + ' · ' + BRAND;
}
export function usePageTitle(...parts: (string | null | undefined)[]): void {
  const base = parts.filter((v): v is string => v != null && v.length > 0).join(' · ');
  useEffect(() => {
    if (base.length > 0)
      document.title = brandTitle(base);
  }, [base]);
}
export function breadcrumbJsonLd(items: { name: string, path: string }[]): unknown[] {
  return [{
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    'itemListElement': items.map((item, index) => ({
      '@type': 'ListItem',
      'position': index + 1,
      'name': item.name,
      'item': 'https://tangent.cash' + item.path
    }))
  }];
}
export function useSsrPageMeta(part: Partial<SsrPageMeta> & { title: string, description: string }): SsrPageMeta {
  return {
    title: part.title,
    description: part.description,
    canonical: part.canonical !== undefined ? part.canonical : '/',
    robots: part.robots ?? null,
    notFound: part.notFound ?? false,
    jsonLd: part.jsonLd !== undefined ? part.jsonLd : null,
    image: part.image ?? null,
    titleAccent: part.titleAccent ?? null
  };
}
export async function useSsrPages(): Promise<void> {
  await Promise.all(Object.entries(PAGE_LOADERS).map(async ([id, load]) => {
    const module = await load();
    SSR_PAGES[id] = createElement(module.default);
    SSR_HANDLERS[id] = module.ssr;
  }));
}
export function useSsrPage(id: string): SsrPage | undefined {
  return SSR_HANDLERS[id];
}
export function Page(props: { id: string }): ReactNode {
  if (props.id == 'home')
    return <Page id="markets" />;

  if (AppData.isSSR())
    return SSR_PAGES[props.id] ?? null;
  
  const Lazy = LAZY_PAGES[props.id];
  return <Lazy />;
}
function PageHost() {
  const location = useLocation();
  const liveContext = useContext(UNSAFE_LocationContext)!;
  const [alive, setAlive] = useState<AlivePage[]>([]);
  const matches = matchRoutes(MATCH_ROUTES, location);
  const routeId = matches != null ? matches[matches.length - 1].route.id : 'error';
  const key = routeId == 'error' ? location.pathname + location.search : location.pathname;
  let pages = alive;
  const current = alive.find((item) => item.key === key);
  if (current == null || current.location !== location) {
    pages = (current != null
      ? alive.map((item) => item.key === key ? { ...item, location, matches } : item)
      : [...alive, { key, routeId, location, matches }]).slice(-KEEP_ALIVE_LIMIT);
    setAlive(pages);
  }
  const scrolls = useRef(new Map<string, number>());
  const previous = useRef<string | null>(null);
  const scrollBefore = useRef(0);
  scrollBefore.current = window.scrollY;
  useLayoutEffect(() => {
    if (previous.current != null && previous.current != key)
      scrolls.current.set(previous.current, scrollBefore.current);
    window.scrollTo(0, scrolls.current.get(key) ?? 0);
    previous.current = key;
  }, [key]);
  return <div className="app-frame" data-wide={isWideRoute(routeId) ? 'true' : undefined}>
    {
      pages.map((page) =>
        <Activity key={page.key} mode={page.key === key ? 'visible' : 'hidden'}>
          <div data-page={page.key} data-active={page.key === key ? 'true' : undefined}>
            <UNSAFE_LocationContext.Provider value={page.key === key ? liveContext : { ...liveContext, location: page.location }}>
              <UNSAFE_RouteContext.Provider value={{ outlet: null, matches: (page.key === key ? matches : page.matches) ?? [], isDataRoute: false }}>
                <Page id={page.routeId} />
              </UNSAFE_RouteContext.Provider>
            </UNSAFE_LocationContext.Provider>
          </div>
        </Activity>
      )
    }
    <Navbar></Navbar>
  </div>;
}
export function App(props?: { location?: string }): ReactNode {
  const [state, setState] = useState(0);
  AppData.state.setState = setState;
  useEffect(() => {
    const start = window.location.pathname + window.location.search;
    const clear = () => {
      if (window.location.pathname + window.location.search == start)
        return;
      if (AppData.ssr != null)
        AppData.ssr = null;
      document.getElementById('fx-bypass')?.remove();
    };
    const push = history.pushState.bind(history);
    const replace = history.replaceState.bind(history);
    history.pushState = (...args: Parameters<History['pushState']>) => { push(...args); clear(); };
    history.replaceState = (...args: Parameters<History['replaceState']>) => { replace(...args); clear(); };
    window.addEventListener('popstate', clear);
    return () => {
      history.pushState = push;
      history.replaceState = replace;
      window.removeEventListener('popstate', clear);
    };
  }, []);

  const RouterContent = () => <>
    {
      props?.location != null ?
      <div className="app-frame" data-wide={isWideRoute(matchRoutes(ROUTE_DEFS, props.location)?.slice(-1)[0]?.route.id) ? 'true' : undefined}>
        <Routes>
          {ROUTE_DEFS.map((route) => <Route key={route.id} path={route.path} element={<Page id={route.id} />} />)}
          <Route path="*" element={<Page id="error" />} />
        </Routes>
        <Navbar></Navbar>
      </div> :
      <PageHost />
    }
  </>;
  return (
    <Theme appearance={AppData.props.appearance} accentColor="lime" radius="full" id={state.toString()}>
      <Box minHeight="100vh" minWidth="285px" className="app-shell" id="tg-app-shell">
        {
          props?.location != null ?
          <StaticRouter location={props.location}>
            <RouterContent />
          </StaticRouter> :
          <BrowserRouter>
            <RouterContent />
          </BrowserRouter>
        }
      </Box>
      <Alert appearance={ AppData.props.appearance }></Alert>
    </Theme>
  )
}