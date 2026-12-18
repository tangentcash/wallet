import { Box, Button, Dialog, Flex, IconButton, Select, Text, TextField, Tooltip } from "@radix-ui/themes";
import { lazy, Suspense, useCallback, type ComponentProps, type ComponentType, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useEffectAsync } from "../core/react";
import { AssetId, Chain } from "tangentsdk/algorithm";
import { RPC } from "tangentsdk/rpc";
import { UiUtil } from "tangentsdk/ui";
import { Whitelist } from "tangentsdk/whitelist";
import { AppData, ASSET_INFORMATION, ExtendedField, usePageTitle, useSsrPageMeta, type SsrPage } from "../core/app";
import { AssetImage } from "../components/asset-image";
import { AssetName } from "../components/asset-name";
import { AddressView, toTextAddress } from "../components/address";
import { Link, useNavigate, useLocation, useSearchParams } from "react-router";
import { AlertBox, AlertType } from "../components/alert";
import type WcAdapterComponent from "../components/wc/adapter";
import { mdiAlertCircleOutline, mdiBankTransferIn, mdiClose, mdiInformationOutline, mdiPlus } from "@mdi/js";
import { addressToMemo, WcAsset, WcContext } from "../components/wc/types";
import { BigStorage } from "../core/storage";
import { TextUtil } from "tangentsdk/text";
import Icon from "../components/icon";
import { NativeBuilder } from "../core/program";
import { PayDialog, RouteSenderDialog, WithdrawDialog } from "../components/builder";
import BigNumber from "bignumber.js";
import { parseAssetRef } from "../core/utils";
import WalletHead from "../components/wallet-head";
import WalletGate from "../components/gate";

type ExtendedBlockchainInfo = AssetId & {
  divisibility: BigNumber,
  sync_latency: BigNumber,
  composition_policy: string,
  token_policy: string,
  routing_policy: string,
  ext: ExtendedField
};

type BalanceEntry = {
  asset: AssetId,
  balance: BigNumber
};

type BridgeListing = {
  instance: {
    bridge_hash: string,
    fee_rate: string | number | null
  },
  balances: { asset: AssetId, supply?: BigNumber }[]
};

const NativeNetwork: ExtendedBlockchainInfo = Object.assign(new AssetId(), {
  divisibility: new BigNumber(8),
  sync_latency: new BigNumber(0),
  composition_policy: 'native',
  token_policy: 'native',
  routing_policy: 'account',
  ext: { transactionTime: 0, tokenStandard: null, blocking: false }
});

type WcSession = {
  session: {
    address: string,
    tokens: { contractAddress: string, symbol: string }[]
  } | null;
  modal: boolean;
  lazy: boolean;
  custom: boolean;
  symbol: string | null;
  token: string | null;
  amount: string;
};

const WcAdapter: ComponentType<ComponentProps<typeof WcAdapterComponent>> = (import.meta as any).env.SSR ? () => null : lazy(() => import('../components/wc/adapter'));

function decorateBridges(bridgeData: any[]): any[] {
  return bridgeData.map((x) => {
    x.balances = x.balances.map((y: any) => ({ ...y, whitelist: Whitelist.has(y.asset) })).sort((a: any, b: any) => {
      if ((a.whitelist && !b.whitelist) || (!a.asset.token && b.asset.token)) {
        return -1;
      } else if ((!a.whitelist && b.whitelist) || (a.asset.token && b.asset.token)) {
        return 1;
      } else {
        const nameA = a.asset.token || a.asset.chain || a.asset.handle;
        const nameB = b.asset.token || b.asset.chain || b.asset.handle;
        const comparison = nameA.localeCompare(nameB);
        return comparison == 0 ? new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle) : comparison;
      }
    });
    return x;
  });
}

function Vault(props: { blockchains: any[], assets: any[], blockchain?: AssetId, highlight?: boolean, initialWitnessAccounts?: any[] | null, initialBridges?: any[] | null, actions?: ReactNode, initialMode?: 'in' | 'out', focusedAsset?: string | null, assetsLoading?: boolean, onStateChange?: (state: { mode?: 'in' | 'out', assetId?: string | null }) => void }) {
  const ownerAddress = AppData.getWalletAddress() || '';
  const witnessSeed = useRef<any[] | null>(props.initialWitnessAccounts ?? null);
  const navigate = useNavigate();
  const [blockchainIndex, setBlockchainIndex] = useState<number>(() => {
    if (props.blockchain == null || !Array.isArray(props.blockchains) || props.blockchains.length == 0)
      return -1;

    return props.blockchains.slice().sort((a, b) => new AssetId(a.id).handle.localeCompare(new AssetId(b.id).handle)).findIndex((x) => x.id == props.blockchain?.id || x.chain == props.blockchain?.chain);
  });
  const [addresses, setAddresses] = useState<any[]>(() => Array.isArray(props.initialWitnessAccounts) ? props.initialWitnessAccounts.slice().sort((a, b) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle)).map((item) => ({ ...item, addresses: item.addresses.map((address: string) => UiUtil.toTaggedAddress(address)) })) : []);
  const [bridges, setBridges] = useState<any[]>(() => Array.isArray(props.initialBridges) ? decorateBridges(props.initialBridges) : []);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'in' | 'out'>(props.initialMode ?? 'in');
  const [networkOpen, setNetworkOpen] = useState<boolean>(false);
  const [wc, setWc] = useState<WcSession | null>(null);
  const wcContext = useRef<WcContext>(null);
  const blockchains = useMemo((): ExtendedBlockchainInfo[] => {
    if (!Array.isArray(props.blockchains))
      return [];

    for (let i = 0; i < props.blockchains.length; i++) {
      const target = props.blockchains[i];
      const ext = ASSET_INFORMATION[target.chain];
      if (ext != null)
          target.ext = ext;
    }
    return [NativeNetwork, ...props.blockchains].sort((a, b) => new AssetId(a.id).handle.localeCompare(new AssetId(b.id).handle));
  }, [props.blockchains]);
  const blockchain = useMemo((): ExtendedBlockchainInfo | null => {
    return blockchainIndex >= 0 && blockchainIndex < blockchains.length ? blockchains[blockchainIndex] : null;
  }, [blockchainIndex, blockchains]);
  const pickDepositBridge = useCallback((list: any[]): any | null => {
    if (!Array.isArray(list) || list.length == 0)
      return null;

    const securityOf = (x: any): number => {
      const level = x.security_level ?? x.instance?.security_level;
      const numeric = typeof level == 'number' ? level : Number(level?.toNumber?.() ?? level);
      return Number.isFinite(numeric) ? numeric : 0;
    };
    const liquidityOf = (x: any): BigNumber => {
      const supply = x.balances?.find((y: any) => blockchain != null && y.asset.id == blockchain.id)?.supply;
      return BigNumber.isBigNumber(supply) ? supply : new BigNumber(supply ?? 0);
    };

    const maxSecurity = Math.max(...list.map((x) => securityOf(x)));
    const pool = list.filter((x) => securityOf(x) == maxSecurity).sort((a, b) => liquidityOf(a).comparedTo(liquidityOf(b)) || 0).slice(0, 5);
    return pool[Math.floor(Math.random() * pool.length)] ?? null;
  }, [blockchain]);
  const blockchainAddresses = useMemo((): { routing: any, bridge: any } => {
    const result: { routing: any, bridge: any } = { routing: null, bridge: null };
    if (!blockchain)
      return result;

    const duplicates = new Set<string>();
    const targetedAddresses = addresses.filter((x) => x.asset.chain == blockchain.chain && (x.purpose == 'routing' || x.purpose == 'bridge'));
    for (let i = 0; i < targetedAddresses.length; i++) {
      const target = targetedAddresses[i];
      const listing = result as any;
      if (target.asset.chain == blockchain.chain) {
        target.addresses.forEach((x: any) => duplicates.add(toTextAddress(x, blockchain.routing_policy)));
        if (listing[target.purpose] != null) {
          listing[target.purpose].addresses = [...listing[target.purpose].addresses, ...target.addresses];
        } else {
          listing[target.purpose] = { ...target };
        }
      }
    }
    if (blockchain != null && blockchain.routing_policy == 'account') {
      const preferred = pickDepositBridge(bridges);
      const ordered = preferred != null ? [preferred, ...bridges.filter((x: any) => x !== preferred)] : bridges;
      for (let i = 0; i < ordered.length; i++) {
        const bridge = ordered[i];
        if (!bridge.master || !Array.isArray(bridge.master.addresses))
          continue;

        const filteredMapping = bridge.master.addresses.filter((x: string) => !duplicates.has(x));
        filteredMapping.forEach((x: string) => duplicates.add(x));

        const mapping = filteredMapping.map((x: string) => UiUtil.toTaggedAddress(x));
        if (result.bridge != null) {
          result.bridge.addresses = [...result.bridge.addresses, ...mapping];
        } else {
          result.bridge = { ...result.routing, purpose: 'bridge', addresses: mapping };
        }
      }
    }
    return result;
  }, [blockchain, blockchains, addresses, bridges, pickDepositBridge]);
  const senderAddresses: any[] = blockchainAddresses.routing?.addresses || [];
  const [senderIndex, setSenderIndex] = useState<number>(0);
  const [senderDialog, setSenderDialog] = useState<boolean>(false);
  const [wcFallback, setWcFallback] = useState<boolean>(false);
  const wcMemo = useMemo(() => addressToMemo(ownerAddress), [ownerAddress]);
  const requiresSenderAddress = useMemo(() => blockchain != null && blockchain.chain != Chain.policy.TOKEN_NAME && blockchain.routing_policy == 'account', [blockchain]);
  const chainsByHandle = useMemo((): Map<string, ExtendedBlockchainInfo> => {
    const result = new Map<string, ExtendedBlockchainInfo>();
    blockchains.forEach((x) => {
      if (x.chain != null)
        result.set(x.chain, x);
    });
    return result;
  }, [blockchains]);
  const sendableAssets = useMemo((): BalanceEntry[] => {
    const results: BalanceEntry[] = props.assets.filter((x: BalanceEntry) => x.asset != null && x.balance != null && x.balance.gt(0));
    return results.sort((a, b) => {
      const chainComparison = (a.asset.chain || '').localeCompare(b.asset.chain || '');
      if (chainComparison != 0)
        return chainComparison;
      const nameA = a.asset.token || a.asset.chain || a.asset.handle;
      const nameB = b.asset.token || b.asset.chain || b.asset.handle;
      return nameA.localeCompare(nameB);
    });
  }, [props.assets]);
  const chainFocus = props.focusedAsset == null && blockchain != null ? blockchain.chain : null;
  const focusedAssets: BalanceEntry[] = props.focusedAsset != null ? sendableAssets.filter((x) => x.asset.id == props.focusedAsset) : chainFocus != null ? sendableAssets.filter((x) => x.asset.chain == chainFocus) : [];
  const visibleSendAssets = props.focusedAsset != null || chainFocus != null ? focusedAssets : sendableAssets;
  const fallbackSendAssets = useMemo((): BalanceEntry[] => sendableAssets.length == 0 && props.focusedAsset == null ? blockchains.filter((x) => chainFocus == null || x.chain == chainFocus).map((x) => ({ asset: x, balance: new BigNumber(0) })) : [], [sendableAssets, props.focusedAsset, chainFocus, blockchains]);
  const wcCacheLoad = useCallback((key: string): Promise<string> => BigStorage.get('WC:' + key), []);
  const wcCacheStore = useCallback((key: string, value: string): Promise<boolean> => BigStorage.set('WC:' + key, value), []);
  const wcConnect = useCallback((address: string, tokens: { contractAddress: string, symbol: string }[] | null) => {
    AlertBox.open(AlertType.Info, Array.isArray(tokens) ? 'Found ' + UiUtil.toCount('token', tokens.length) : ('Connected to ' + address));
    setWc(wc ? {
      ...wc,
      modal: true,
      lazy: !Array.isArray(tokens),
      session: {
        address: address,
        tokens: tokens || []
      }
    } : null);
  }, [wc]);
  const claim = useCallback(() => {
    if (!blockchain) {
      AlertBox.open(AlertType.Error, 'Must select a network');
      return;
    }

    const bridge = pickDepositBridge(bridges);
    if (!bridge) {
      AlertBox.open(AlertType.Error, 'Failed to find a vault for this claim');
      return;
    }

    if (requiresSenderAddress) {
      setClaimBridge(bridge);
      return;
    }

    try {
      const transaction = NativeBuilder.route(new AssetId(blockchain.id), bridge.instance.bridge_hash);
      navigate(`/approve?transaction=${encodeURIComponent(transaction)}&back=/`);
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
    }
  }, [blockchain, bridges, requiresSenderAddress, navigate]);
  const [claimBridge, setClaimBridge] = useState<any | null>(null);
  const send = useCallback(async (item: BalanceEntry | null) => {
    if (item?.asset == null) {
      AlertBox.open(AlertType.Error, 'Must select a token to send');
      return;
    }

    const asset = new AssetId(item.asset.id);
    let chainBridges: BridgeListing[] | null = blockchain != null && item.asset.chain == blockchain.chain ? bridges : null;
    if (chainBridges == null) {
      try {
        chainBridges = await RPC.fetchAll<BridgeListing>((offset, count) => RPC.getBestBridgeInstancesByBalance(asset, offset, count));
        if (!Array.isArray(chainBridges) || chainBridges.length == 0)
          chainBridges = await RPC.fetchAll<BridgeListing>((offset, count) => RPC.getBestBridgeInstancesBySecurity(asset, offset, count));
      } catch {
        chainBridges = null;
      }
    }

    const list: BridgeListing[] = Array.isArray(chainBridges) ? chainBridges : [];
    const supplyOf = (x: BridgeListing): BigNumber => {
      const supply = x.balances.find((y) => y.asset.id == asset.id)?.supply;
      return supply != null ? supply : new BigNumber(0);
    };
    const feeToken = (props.assets as BalanceEntry[]).find((x) => x.asset != null && x.asset.chain == item.asset.chain);
    const eligible = list.filter((x) => {
      if (feeToken == null || x.instance.fee_rate == null || !feeToken.balance.gt(0))
        return false;

      return supplyOf(x).gt(0) && feeToken.balance.gte(new BigNumber(x.instance.fee_rate.toString()));
    });
    let bridge: BridgeListing | undefined = undefined;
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
      bridge = list.slice().sort((a, b) => supplyOf(b).comparedTo(supplyOf(a)) || 0)[0];
    if (!bridge) {
      AlertBox.open(AlertType.Error, 'Failed to find a vault to send from');
      return;
    }

    setWithdrawTarget({ asset, vault: bridge.instance.bridge_hash, fee: bridge.instance.fee_rate != null ? new BigNumber(bridge.instance.fee_rate.toString()) : null, balance: item.balance != null ? new BigNumber(item.balance.toString()) : null });
  }, [blockchain, bridges, props.assets]);
  const [withdrawTarget, setWithdrawTarget] = useState<{ asset: AssetId, vault: string, fee: BigNumber | null, balance: BigNumber | null } | null>(null);
  const [payTarget, setPayTarget] = useState<BalanceEntry | null>(null);
  const seededChain = useRef<string | null>(props.blockchain != null && (Array.isArray(props.initialBridges) || Array.isArray(props.initialWitnessAccounts)) ? props.blockchain.id : null);
  useEffectAsync(async () => {
    if (blockchain != null && seededChain.current == blockchain.id) {
      seededChain.current = null;
      return;
    }

    if (blockchain != null && blockchain.chain == Chain.policy.TOKEN_NAME) {
      setBridges([]);
      setAddresses([]);
      return;
    }

    setLoading(true);
    setSenderIndex(0);
    setWcFallback(false);
    setWc(prev => prev ? { modal: false, lazy: false, custom: false, session: null, symbol: null, token: null, amount: '' } : null);
    try {
      const asset = blockchain;
      if (!asset)
        throw false;

      const seededWitness = witnessSeed.current;
      witnessSeed.current = null;
      let [bridgeData, accountData] = await Promise.all([
        RPC.fetchAll((offset, count) => RPC.getBestBridgeInstancesByBalance(new AssetId(asset.id), offset, count)),
        ownerAddress ? (seededWitness != null ? Promise.resolve(seededWitness) : RPC.fetchAll((offset, count) => RPC.getWitnessAccounts(ownerAddress, offset, count))) : new Promise<any[]>((resolve) => resolve([]))
      ]);
      if (!Array.isArray(bridgeData) || !bridgeData.length) {
        bridgeData = await RPC.fetchAll((offset, count) => RPC.getBestBridgeInstancesBySecurity(new AssetId(asset.id), offset, count));
      }
      if (asset && Array.isArray(bridgeData)) {
        setBridges(decorateBridges(bridgeData));
      } else {
        setBridges([]);
      }

      if (Array.isArray(accountData)) {
        accountData = accountData.sort((a, b) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle)).map((item) => ({ ...item, addresses: item.addresses.map((address: string) => UiUtil.toTaggedAddress(address)) }));
        setAddresses(accountData);
      } else {
        setAddresses([]);
      }
    } catch {
      setBridges([]);
      setAddresses([]);
    }
    setLoading(false);
  }, [blockchain]);
  useEffect(() => {
    if (props.initialMode != null)
      setMode(props.initialMode);
  }, [props.initialMode]);
  useEffect(() => {
    if (props.blockchain == null) {
      setBlockchainIndex(-1);
      return;
    }

    setBlockchainIndex(blockchains.findIndex((x) => x.id == props.blockchain?.id || x.chain == props.blockchain?.chain));
  }, [blockchains, props.blockchain]);

  const renderSendRow = (item: BalanceEntry) => {
    const chain: string = item.asset.chain || Chain.policy.TOKEN_NAME;
    const native = chain == Chain.policy.TOKEN_NAME;
    const chainInfo = chainsByHandle.get(chain);
    return (
      <button className="asset-row" style={{ borderRadius: '24px', padding: '14px' }} key={item.asset.id + '_out'} onClick={() => {
        if (native) {
          setPayTarget(item);
          return;
        }

        send(item);
      }}>
        <AssetImage asset={item.asset} iconSize="34px"></AssetImage>
        <div className="asset-main">
          <div className="asset-name"><AssetName asset={item.asset} badge={false} symbol={true} tokenOnly={true}></AssetName></div>
          <div className="asset-sub">{ item.asset.token ? 'Token' : 'Native' } · { native ? 'transfer on Tangent' : 'send to ' + chain }{ chainInfo?.routing_policy == 'memo' ? ' · memo required' : '' }{ chainInfo?.ext?.blocking ? ' · very slow' : '' }</div>
        </div>
        <div style={{ textAlign: 'right', flex: 'none' }}>
          <div style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{ UiUtil.toMoney(item.asset, item.balance) }</div>
        </div>
      </button>
    );
  };

  return (
    <Box>
      <WithdrawDialog open={withdrawTarget != null} onOpenChange={(open) => { if (!open) setWithdrawTarget(null); }} asset={withdrawTarget?.asset ?? null} vault={withdrawTarget?.vault ?? ''} fee={withdrawTarget?.fee ?? null} balance={withdrawTarget?.balance ?? null} back="/" />
      <PayDialog open={payTarget != null} onOpenChange={(open) => { if (!open) setPayTarget(null); }} initialAsset={payTarget?.asset ?? null} back="/" />
      <Box>
          <Flex gap="2" align="center">
            <div className="vault-switch on-page" style={{ flex: '1 1 auto', minWidth: 0 }}>
          <Select.Root size="3" value={blockchain != null ? blockchain.id : '__none__'} open={networkOpen} onOpenChange={(open) => {
            if (open && mode == 'out') {
              setMode('in');
              props.onStateChange?.({ mode: 'in' });
              setNetworkOpen(blockchain == null);
              return;
            }

            setNetworkOpen(open);
          }} onValueChange={(e) => {
            setWc(prev => prev ? { modal: false, lazy: false, custom: false, session: null, symbol: null, token: null, amount: '' } : null);
            setNetworkOpen(false);
            const index = blockchains.findIndex((x) => x.id == e);
            setBlockchainIndex(index);
            if (mode != 'in') {
              setMode('in');
              props.onStateChange?.({ mode: 'in' });
            }
            const targetId = index >= 0 ? (blockchains[index]?.id ?? null) : null;
            props.onStateChange?.({ assetId: targetId == null ? null : (targetId == NativeNetwork.id ? NativeNetwork.handle : targetId) });
          }}>
            <Select.Trigger className={ (props.highlight ? 'soft-highlight ' : '') + 'vault-switch-seg' } data-active={mode == 'in' ? 'true' : undefined}>
              <Flex gap="2" align="center" style={{ minWidth: 0 }}>
                <span style={{ flex: 'none' }}>Top up</span>
                {
                  blockchain != null &&
                  <>
                    <AssetImage asset={blockchain} size="1" iconSize="16px"></AssetImage>
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ blockchain.chain }</span>
                  </>
                }
              </Flex>
            </Select.Trigger>
            <Select.Content color="gray" position="popper" align="start" sideOffset={6} className="vault-switch-content">
              <Select.Group>
                <Select.Label>
                  <Text size="3">Network / token standard</Text>
                </Select.Label>
                {
                  blockchains.map((item) =>
                    <Select.Item value={item.id} key={item.id}>
                      <Flex gap="1" align="center">
                        <AssetImage asset={item} size="1" iconSize="20px"></AssetImage>
                        <AssetName asset={item} size="3" text={item.ext?.tokenStandard ? '/ ' + item.ext.tokenStandard : undefined} badge={false}></AssetName>
                      </Flex>
                    </Select.Item>
                  )
                }
                <Select.Separator />
                <Select.Item value="__none__">No network</Select.Item>
              </Select.Group>
            </Select.Content>
          </Select.Root>
              <button type="button" className="vault-switch-seg" data-active={mode == 'out' ? 'true' : undefined} onClick={() => {
                if (mode == 'out')
                  return;

                setMode('out');
                props.onStateChange?.({ mode: 'out' });
              }}>Send</button>
            </div>
            { props.actions }
          </Flex>
          {
            mode == 'out' &&
            (
              props.assetsLoading == true && sendableAssets.length == 0 ?
              <div className="card" style={{ marginTop: 12 }}>
                <div className="skel" style={{ height: 60 }}></div>
                <div className="skel" style={{ height: 60, marginTop: 10 }}></div>
              </div> :
              <div className="card" style={{ marginTop: 12, padding: '10px 20px' }}>
                {
                  visibleSendAssets.map((item) => renderSendRow(item))
                }
                {
                  visibleSendAssets.length == 0 &&
                  fallbackSendAssets.map((item) => renderSendRow(item))
                }
                {
                  visibleSendAssets.length == 0 && fallbackSendAssets.length == 0 &&
                  <div className="tiny dim" style={{ textAlign: 'center', padding: '12px 0' }}>No sendable balances found on any network</div>
                }
              </div>
            )
          }
          {
            mode == 'in' && blockchain == null &&
            <div className="card empty" style={{ marginTop: 14 }}>
              <div className="art"><Icon path={mdiBankTransferIn} size={1.6}></Icon></div>
              <h4>Select a network</h4>
              <p>Choose an external chain to top up your Tangent account through its vaults.</p>
            </div>
          }
          {
            mode == 'in' && blockchain != null &&
            <>
          {
            loading &&
            <div className="card" style={{ marginTop: 14 }}>
              <div className="skel" style={{ height: 60 }}></div>
              <div className="skel" style={{ height: 60, marginTop: 10 }}></div>
            </div>
          }
          {
            blockchain.chain == Chain.policy.TOKEN_NAME &&
            <div className="card" style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <AssetImage asset={blockchain} iconSize="34px"></AssetImage>
                <div>
                  <div style={{ fontWeight: 750, fontSize: 16 }}><AssetName asset={blockchain} badge={false}></AssetName></div>
                  <div className="tiny dim">Native network · direct deposit</div>
                </div>
              </div>
              <AddressView address={{ asset: blockchain, addresses: [{ address: ownerAddress }] }} policy="account"></AddressView>
            </div>
          }
          {
            !loading && blockchain.chain != Chain.policy.TOKEN_NAME && !requiresSenderAddress && blockchainAddresses.bridge &&
            <>
              <div className="card" style={{ marginTop: 14 }}>
                <AddressView address={blockchainAddresses.bridge} policy={blockchain.routing_policy}></AddressView>
              </div>
              {
                blockchain.routing_policy == 'memo' &&
                <div className="callout warn" style={{ marginTop: 14 }}>
                  <Icon path={mdiAlertCircleOutline} size={1}></Icon>
                  <span>Send both — address <b>and</b> memo. Without the memo a payment can't be attributed to you.</span>
                </div>
              }
              <div className="tiny dim" style={{ marginTop: 14, textAlign: 'center' }}>
                Yours forever · credited when it lands.{' '}
                <Link to={'/explorer?view=vaults&asset=' + AssetId.fromHandle(blockchain.chain || '').toHex()} className="router-link" style={{ color: 'var(--info)', fontWeight: 650 }}>All vaults in explorer →</Link>
              </div>
            </>
          }
          {
            !loading && blockchain.chain != Chain.policy.TOKEN_NAME && !requiresSenderAddress && !blockchainAddresses.bridge &&
            <>
              <div className="card" style={{ marginTop: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                  <AssetImage asset={blockchain} iconSize="34px"></AssetImage>
                  <div>
                    <div style={{ fontWeight: 750, fontSize: 16 }}><AssetName asset={blockchain} badge={false}></AssetName></div>
                    <div className="tiny dim">{ blockchain.routing_policy == 'utxo' ? 'UTXO chain' : 'Chain' } deposit</div>
                  </div>
                </div>
                <p className="small" style={{ color: 'var(--text-2)', lineHeight: 1.55 }}>Claimed with <b style={{ color: 'var(--text)' }}>one free on-chain transaction</b> — then yours forever. Deposits credit automatically.</p>
                <Button className="btn-brand btn-block" style={{ marginTop: 14 }} onClick={() => claim()}>Claim deposit address</Button>
              </div>
            </>
          }
          {
            !loading && requiresSenderAddress &&
            <>
            <div className="card" style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <AssetImage asset={blockchain} iconSize="34px"></AssetImage>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 750, fontSize: 16 }}><AssetName asset={blockchain} badge={false}></AssetName></div>
                  <div className="tiny dim">
                    {
                      wcFallback ?
                      (senderAddresses.length > 0 ? <span className="router-link" style={{ cursor: 'pointer' }} onClick={() => setSenderDialog(true)}>Registered senders · { senderAddresses.length }</span> : 'Registered sender · 0') :
                      'via WalletConnect'
                    }
                  </div>
                </div>
                { wc?.session != null && <span className="badge ok">{ UiUtil.toAddress(wc.session.address, 5) }</span> }
                {
                  wcFallback && senderAddresses.length > 0 &&
                  <IconButton variant="ghost" color="gray" size="2" aria-label="Add sender" onClick={() => claim()}><Icon path={mdiPlus} size={1}></Icon></IconButton>
                }
              </div>
              {
                !wcFallback &&
                <>
                  <Button className="btn-brand btn-block" loading={wc?.lazy} onClick={() => {
                    setWc(prev => prev ? { ...prev, modal: true } : { modal: true, lazy: true, custom: false, session: null, symbol: null, token: null, amount: '' });
                    if (!wc?.session)
                      wcContext.current?.acquire();
                  }}>Connect wallet &amp; add funds</Button>
                  <div style={{ marginTop: 12, textAlign: 'center' }}>
                    <button type="button" className="mode-switch" onClick={() => setWcFallback(true)}>No WalletConnect? Add a sender address</button>
                  </div>
                </>
              }
              {
                wcFallback &&
                <>
                  {
                    senderAddresses.length > 0 ?
                    <>
                      {
                        blockchainAddresses.bridge &&
                        <div style={{ marginTop: 6 }}>
                          <AddressView address={blockchainAddresses.bridge} policy={blockchain.routing_policy}></AddressView>
                        </div>
                      }
                    </> :
                    <>
                      <p className="small" style={{ color: 'var(--text-2)', lineHeight: 1.55 }}>Register the address you send <b style={{ color: 'var(--text)' }}>from</b> with one small on-chain action. Transfers from anyone else are ignored.</p>
                      <Button className="btn-brand btn-block" style={{ marginTop: 14 }} onClick={() => claim()}>Add sender address</Button>
                    </>
                  }
                  <div style={{ marginTop: 12, textAlign: 'center' }}>
                    <button type="button" className="mode-switch" onClick={() => setWcFallback(false)}>Use WalletConnect instead</button>
                  </div>
                </>
              }
            </div>
            {
              wcFallback && senderAddresses.length == 0 &&
              <div className="callout" style={{ marginTop: 14 }}>
                <Icon path={mdiInformationOutline} size={1}></Icon>
                <span>After the sender registration confirms, return here — the vault master deposit address appears.</span>
              </div>
            }
            {
              wcFallback && senderAddresses.length > 0 &&
              <div className="callout warn" style={{ marginTop: 14 }}>
                <Icon path={mdiAlertCircleOutline} size={1}></Icon>
                <span>Deposits to this address are credited <b>only</b> from a registered sender address.</span>
              </div>
            }
            {
              wcFallback &&
              <div className="tiny dim" style={{ marginTop: 14, textAlign: 'center' }}>
                Shared vault address.{' '}
                <Link to={'/explorer?view=vaults&asset=' + AssetId.fromHandle(blockchain.chain || '').toHex()} className="router-link" style={{ color: 'var(--info)', fontWeight: 650 }}>All vaults in explorer →</Link>
              </div>
            }
            </>
          }
          {
            blockchain.ext && blockchain.chain != Chain.policy.TOKEN_NAME && !loading &&
            <Flex justify="center" mt="4" px="2">
              <Text align="center" size="1" className="dim">
                <Text style={{ color: 'var(--accent-11)' }}>{blockchain.ext.transactionTime}-{blockchain.ext.transactionTime + 5} min</Text> to confirm
                { blockchain.ext.blocking && <Text>, <Text color="yellow">very slow sending</Text></Text> }
                { blockchain.routing_policy == 'memo' && <Text>, <Text color="red">requires memo/dt to get</Text></Text> }
              </Text>
            </Flex>
          }
            </>
          }
        </Box>
      <Dialog.Root open={senderDialog && blockchain != null && senderAddresses.length > 0} onOpenChange={setSenderDialog}>
        <Dialog.Content maxWidth="450px">
          <Dialog.Title>Registered senders · { senderAddresses.length }</Dialog.Title>
          {
            blockchain != null &&
            <AddressView address={{ ...blockchainAddresses.routing, addresses: senderAddresses }} policy={blockchain.routing_policy} initialVariant={Math.min(senderIndex, senderAddresses.length - 1)} onVariantChange={setSenderIndex}></AddressView>
          }
          <div className="tiny dim" style={{ textAlign: 'center', marginTop: 14 }}>Send only from these addresses · transfers from anyone else are ignored.</div>
        </Dialog.Content>
      </Dialog.Root>
      <RouteSenderDialog open={claimBridge != null} onOpenChange={(open) => { if (!open) setClaimBridge(null); }} asset={blockchain != null ? new AssetId(blockchain.id) : null} bridgeHash={claimBridge?.instance?.bridge_hash || ''} back="/" />
      <Dialog.Root open={!!(wc && wc.session && wc.modal)} onOpenChange={(e) => setWc(prev => prev ? ({ ...prev, modal: e }) : null)}>
        <Dialog.Content maxWidth="450px">
          <Dialog.Title>Account top-up</Dialog.Title>
          <Dialog.Description size="2" mb="4">Use a wallet app to add funds</Dialog.Description>
            <Select.Root size="3" value={wc?.custom ? '__$$$custom_token$$$__' : (wc?.token || '__$$$native_token$$$__')} onValueChange={(item) => setWc(prev => {
              const result: { custom: boolean, token: string | null, symbol: string | null } = { custom: false, token: null, symbol: null };
              switch (item) {
                case '__$$$native_token$$$__':
                  result.custom = false;
                  result.token = null;
                  result.symbol = null;
                  break;
                case '__$$$custom_token$$$__':
                  result.custom = true;
                  result.token = null;
                  result.symbol = null;
                  break;
                default: {
                  const target = item ? prev?.session?.tokens.find((v) => v.contractAddress == item) : null;
                  result.custom = false;
                  result.token = target?.contractAddress || null;
                  result.symbol = target?.symbol || null;
                }
              }
              return prev ? { ...prev, ...result } : null;
            })}>
              <Select.Trigger mb="3" style={{ width: '100%', flexShrink: 'initial' }} />
              <Select.Content color="gray">
                <Select.Group>
                  <Select.Label>Tokens found</Select.Label>
                  <Select.Item value="__$$$native_token$$$__">
                    <Flex gap="1" align="center">
                      <AssetImage asset={blockchain || new AssetId()} size="1" iconSize="20px"></AssetImage>
                      <AssetName asset={blockchain || new AssetId()} size="3"></AssetName>
                    </Flex>
                  </Select.Item>
                  {
                    wc?.session?.tokens.map((item) => {
                      const asset = AssetId.fromHandle(blockchain?.chain || '', item.symbol, item.contractAddress);
                      return (
                        <Select.Item key={item.contractAddress} value={item.contractAddress}>
                          <Flex gap="1" align="center">
                            <AssetImage asset={asset} size="1" iconSize="20px"></AssetImage>
                            <AssetName asset={asset} size="3"></AssetName>
                          </Flex>
                        </Select.Item>
                      )
                    })
                  }
                </Select.Group>
                <Select.Separator />
                <Select.Group>
                  <Select.Label>Other options</Select.Label>
                  <Select.Item value="__$$$custom_token$$$__">Custom token</Select.Item>
                </Select.Group>
              </Select.Content>
            </Select.Root>
            {
              wc?.custom &&
              <Box width="100%" mb="3">
                <Tooltip content="Enter a custom token contract address to use it for funding current account">
                  <TextField.Root size="3" placeholder="Token contract address" type="text" value={wc?.token || ''} onChange={(e) => setWc(prev => prev ? ({ ...prev, token: e.target.value.trim() || null }) : null)} />
                </Tooltip>
              </Box>
            }
            <Box width="100%">
              <Tooltip content={`Amount in ${wc?.symbol || 'custom token'} to add to current account`}>
                <TextField.Root size="3" placeholder={`${wc?.symbol || (wc?.custom ? 'Custom token' : (blockchain?.chain || 'coin'))} amount`} type="number" value={wc?.amount} onChange={(e) => setWc(prev => prev ? ({ ...prev, amount: TextUtil.toValue(prev.amount, e.target.value) }) : null)} />
              </Tooltip>
            </Box>
            <Flex gap="2" mt="4" justify="center" align="center">
              <Dialog.Close>
                <Button loading={wc?.lazy} variant="surface" onClick={() => wcContext.current?.submit(wc?.session?.address || '')}>Add { wc?.symbol || (wc?.custom ? 'custom token' : (blockchain?.chain || 'coin')) } to account</Button>
              </Dialog.Close>
              <IconButton variant="soft" size="2" color="red" disabled={wc?.lazy} onClick={() => {
                setWc(prev => prev ? ({ ...prev, session: null }) : null);
                wcContext.current?.reset();
              }}>
                <Icon path={mdiClose} size={1}></Icon>
              </IconButton>
            </Flex>
        </Dialog.Content>
      </Dialog.Root>
      {
        blockchain != null && blockchainAddresses.bridge?.addresses?.length > 0 && wc !== null &&
        <Suspense fallback={<></>}>
          <WcAdapter
            ref={wcContext}
            network={blockchain.chain as WcAsset}
            to={blockchainAddresses.bridge.addresses[0].address}
            memo={wcMemo}
            amount={wc.amount}
            token={wc.token}
            onCacheLoad={wcCacheLoad}
            onCacheStore={wcCacheStore}
            onInit={(acquire: () => void) => {
              setWc(prev => {
                if (prev?.modal)
                  acquire();
                return prev;
              });
            }}
            onConnect={wcConnect}
            onStatusChange={(status) => {
              switch (status) {
                case 'sending':
                case 'sent':
                case 'error':
                  setWc(prev => prev ? ({ ...prev, lazy: false }) : null);
                  break;
              }
            }}
            onError={(message) => AlertBox.open(AlertType.Warning, message)}
            onSent={(tx) => AlertBox.open(AlertType.Info, 'Transaction id: ' + tx.txId)}
          />
        </Suspense>
      }
    </Box>
  )
}

function parseAsset(search: URLSearchParams): AssetId | null {
  const raw = search.get('asset');
  if (raw != null && decodeURIComponent(raw).trim() == '0x0')
    return new AssetId();

  const asset = parseAssetRef(raw);
  return asset != null && (asset.id != '0x0' || asset.chain == Chain.policy.TOKEN_NAME) && asset.chain != null && asset.chain.length > 0 ? asset : null;
}
function titleOf(address: string, asset: AssetId | null, mode: 'in' | 'out'): (string | null)[] {
  if (address.length == 0 || asset == null)
    return ['Vault'];

  const symbol = asset.token ?? asset.chain;
  return [mode == 'out' ? `Send ${symbol}` : `Receive ${symbol}`, asset.token != null ? asset.chain : null];
}

export default function VaultPage() {
  const ownerAddress = AppData.getWalletAddress() || '';
  const [search, setSearch] = useSearchParams();
  const mode: 'in' | 'out' = search.get('direction') == 'send' ? 'out' : 'in';
  const asset = useMemo(() => parseAsset(search), [search]);
  const focusedAsset = mode == 'out' && asset != null && asset.token != null ? asset.id : null;
  const location = useLocation();
  const vaultSsr = AppData.ssr != null && 'bridges' in AppData.ssr && 'witnessAccounts' in AppData.ssr && AppData.ssrPath == location.pathname + location.search ? AppData.ssr : null;
  const [blockchains, setBlockchains] = useState<unknown[]>(() => vaultSsr != null && Array.isArray(vaultSsr.blockchains) ? vaultSsr.blockchains as unknown[] : []);
  const [balances, setBalances] = useState<unknown[]>(() => vaultSsr != null && Array.isArray(vaultSsr.balances) ? vaultSsr.balances as unknown[] : []);
  usePageTitle(...titleOf(ownerAddress, asset, mode));
  const onStateChange = useCallback((state: { mode?: 'in' | 'out', assetId?: string | null }) => {
    const next = new URLSearchParams(search);
    if (state.mode != null)
      next.set('direction', state.mode == 'out' ? 'send' : 'receive');
    if (state.assetId !== undefined) {
      if (state.assetId != null)
        next.set('asset', state.assetId);
      else
        next.delete('asset');
    }

    if (next.toString() == search.toString())
      return;

    setSearch(next);
  }, [search, setSearch]);
  const seededBalances = useRef<boolean>(vaultSsr != null && Array.isArray(vaultSsr.balances));
  const [assetsLoading, setAssetsLoading] = useState<boolean>(false);
  useEffectAsync(async () => {
    if (blockchains.length == 0) {
      try {
        const blockchainData = await RPC.getBlockchains();
        if (Array.isArray(blockchainData))
          setBlockchains(blockchainData);
      } catch { }
    }

    if (ownerAddress.length == 0 || mode != 'out' || balances.length > 0)
      return;

    if (seededBalances.current) {
      seededBalances.current = false;
      return;
    }

    setAssetsLoading(true);
    try {
      const balanceData = await RPC.fetchAll((offset, count) => RPC.getAccountBalances(ownerAddress, offset, count));
      if (Array.isArray(balanceData))
        setBalances(balanceData);
    } catch { }
    setAssetsLoading(false);
  }, [ownerAddress, mode]);

  if (ownerAddress.length == 0)
    return <WalletGate />;

  return (
    <Box>
      <WalletHead address={ownerAddress} self={true} search="explorer" />
      <Vault blockchains={blockchains} assets={balances} blockchain={asset != null ? asset : undefined} initialMode={mode} focusedAsset={focusedAsset} assetsLoading={assetsLoading} initialBridges={asset != null && Array.isArray(AppData.ssr?.bridges) ? AppData.ssr?.bridges as unknown[] : null} initialWitnessAccounts={Array.isArray(AppData.ssr?.witnessAccounts) ? AppData.ssr?.witnessAccounts as unknown[] : null} onStateChange={onStateChange}></Vault>
    </Box>
  );
}

export const ssr: SsrPage = {
  async load(_params, query) {
    const account = AppData.props.account ?? '';
    const asset = parseAsset(query);
    const chain = asset?.chain ?? null;
    const [blockchains, balances, bridges, witnessAccounts] = await Promise.all([
      RPC.getBlockchains().catch(() => null),
      account.length > 0 ? RPC.fetchAll((offset, count) => RPC.getAccountBalances(account, offset, count)).catch(() => null) : Promise.resolve(null),
      chain != null && chain != Chain.policy.TOKEN_NAME ? (async (): Promise<unknown[] | null> => {
        try {
          const best = await RPC.fetchAll((offset, count) => RPC.getBestBridgeInstancesByBalance(asset!, offset, count));
          if (Array.isArray(best) && best.length > 0)
            return best;

          return await RPC.fetchAll((offset, count) => RPC.getBestBridgeInstancesBySecurity(asset!, offset, count));
        } catch {
          return null;
        }
      })() : Promise.resolve(null),
      account.length > 0 ? RPC.fetchAll((offset, count) => RPC.getWitnessAccounts(account, offset, count)).catch(() => null) : Promise.resolve(null)
    ]);
    return {
      blockchains: Array.isArray(blockchains) && blockchains.length > 0 ? blockchains : null,
      balances: Array.isArray(balances) ? balances : null,
      bridges: Array.isArray(bridges) && bridges.length > 0 ? bridges : null,
      witnessAccounts: Array.isArray(witnessAccounts) && witnessAccounts.length > 0 ? witnessAccounts : null
    };
  },
  meta(_params, _data, query) {
    const account = AppData.props.account ?? '';
    const asset = parseAsset(query);
    const mode: 'in' | 'out' = query.get('direction') == 'send' ? 'out' : 'in';
    const parts = titleOf(account, asset, mode);
    const description = asset != null
      ? `${mode == 'out' ? `Send ${asset.token ?? asset.chain} from` : `Receive ${asset.token ?? asset.chain} on ${asset.chain} into`} your Tangent account via the cross-chain vault.`
      : 'Cross-chain vault deposits and withdrawals for your Tangent account.';
    return useSsrPageMeta({ title: parts.filter((x) => x != null).join(' · '), description, robots: 'noindex,nofollow', canonical: null });
  }
};
