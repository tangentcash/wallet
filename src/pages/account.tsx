import { Box, Button, Card, Flex, SegmentedControl, Spinner, Tabs, Text } from "@radix-ui/themes";
import { useNavigate, useParams, useSearchParams, Link } from "react-router";
import { mdiAlertCircleOutline, mdiBankOutline, mdiDatabaseOutline, mdiOpenInNew, mdiRefresh } from "@mdi/js";
import { useCallback, useEffect, useState, useMemo, useRef } from "react";
import { AlertBox, AlertType } from "../components/alert";
import { AppData, usePageTitle, useSsrPageMeta, type SsrPage } from "../core/app";
import { tipNumber } from "../core/utils";
import { RPC, EventResolver, SummaryState } from "tangentsdk/rpc";
import { AssetId, Chain } from "tangentsdk/algorithm";
import { Whitelist } from "tangentsdk/whitelist";
import { UiUtil } from "tangentsdk/ui";
import { Assetlist } from "tangentsdk/assetlist";
import { useEffectAsync } from "../core/react";
import { AssetImage } from "../components/asset-image";
import { AssetName } from "../components/asset-name";
import { AddressView } from "../components/address";
import { TransactionView } from "../components/transaction";
import type { ActivityEntry, BalanceRecord, PreattestationRecord, RewardRecord } from "../core/types";
import { AppStorage, StorageField } from "../core/storage";
import WalletHead from "../components/wallet-head";

import WalletGate from "../components/gate";
import { PayDialog, SetupDialog } from "../components/builder";
import BigNumber from "bignumber.js";
import InfiniteScroll from 'react-infinite-scroll-component';
import Icon from "../components/icon";
import Vault from "../components/vault";

function accountTitle(owner: string, view: string | null, hasAccount: boolean): string {
  if (owner.length < 1)
    return hasAccount ? 'Wallet' : 'Set up wallet';
  return (view == 'address' ? 'Address of ' : view == 'data' ? 'Data of ' : 'Balance of ') + UiUtil.toAddress(owner, 12);
}

const TRANSACTION_COUNT = 16;

function toAddressRows(raw: unknown): any[] {
  if (!Array.isArray(raw))
    return [];
  return [...raw]
    .sort((a: any, b: any) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle))
    .map((item: any) => ({ ...item, addresses: (item.addresses ?? []).map((address: string) => UiUtil.toTaggedAddress(address)) }));
}

export default function AccountPage() {
  const ownerBaseAddress = AppData.getWalletAddress() || '';
  const paramsId = useParams().id;
  const ownerAddress = paramsId || ownerBaseAddress;
  const self = ownerAddress == ownerBaseAddress;
  const navigate = useNavigate();
  const prevState = useRef<{ control: any, ownerAddress: any, nonce: any }>({ control: undefined, ownerAddress: undefined, nonce: undefined });
  const [search, setSearch] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [vaultBlockchain, setVaultBlockchain] = useState<AssetId | null>(null);
  const [verifiedAssetsOnly, setVerifiedAssetsOnly] = useState<boolean>(false);
  const [blockchains, setBlockchains] = useState<any[]>([]);
  const [allAssets, setAllAssets] = useState<any[]>((AppData.ssr?.balances as any[] | undefined) ?? []);
  const [addresses, setAddresses] = useState<any[]>(() => toAddressRows(AppData.ssr?.witnessAccounts));
  const witnessSeed = useRef<any[] | null>((AppData.ssr?.witnessAccounts as any[] | null) ?? null);
  const vaultWitnessSeed = useRef<any[] | null>((AppData.ssr?.witnessAccounts as any[] | null) ?? null);
  const [program, setProgram] = useState<string | null>(null);
  const [attestations, setAttestations] = useState<any[]>([]);
  const [participation, setParticipation] = useState<any>(null);
  const [production, setProduction] = useState<any>(null);
  const [selectedAddress, setSelectedAddress] = useState<number>(0);
  const [control, setControl] = useState<'balance' | 'address' | 'storage'>(() => search.get('view') == 'address' ? 'address' : search.get('view') == 'data' ? 'storage' : 'balance');
  const [payOpen, setPayOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [finalizedTransactions, setFinalizedTransactions] = useState<{ transaction: any, receipt?: any, state?: SummaryState }[]>((AppData.ssr?.transactions as { transaction: any, receipt?: any, state?: SummaryState }[] | undefined) ?? []);
  const [mempoolTransactions, setMempoolTransactions] = useState<any[]>((AppData.ssr?.mempoolTransactions as any[] | undefined) ?? []);
  const [preattestations, setPreattestations] = useState<PreattestationRecord[]>((AppData.ssr?.preattestations as PreattestationRecord[] | undefined) ?? []);
  const [moreTransactions, setMoreTransactions] = useState(true);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const transactions = useMemo((): { transaction: any, receipt?: any, state?: SummaryState }[] => {
    const known: Record<string, true> = {};
    mempoolTransactions.forEach((x) => { if (x?.hash != null) known[x.hash] = true; });
    finalizedTransactions.forEach((x) => { if (x.transaction?.hash != null) known[x.transaction.hash] = true; });
    const pendingOffchain = preattestations.filter((x) => known[x.transaction_id] !== true).map((x) => ({ transaction: { hash: null, type: 'attestate', proof: { transaction_id: x.transaction_id } } }));
    return [...pendingOffchain, ...mempoolTransactions.map((x) => ({ transaction: x })), ...finalizedTransactions];
  }, [finalizedTransactions, mempoolTransactions, preattestations]);
  const filteredAddresses = useMemo((): any[] => {
    const routes = addresses.filter((x) => x.purpose == 'routing');
    const vaults = addresses.filter((x) => x.asset.chain == Chain.policy.TOKEN_NAME || x.purpose == 'bridge');
    const results: Record<string, any> = { };
    const filteredResults = [{ asset: new AssetId(), addresses: [{ address: ownerAddress }] }];
    const merge = (item: any) => {
      const key = item.asset.chain + item.purpose;
      const target = results[key];
      if (target != null) {
        target.addresses = [...target.addresses, ...item.addresses];
      } else {
        results[key] = { ...item };
      }
    };
    for (let i = 0; i < routes.length; i++) {
      const route = routes[i];
      const vault = vaults.find((x) => x.asset.chain == route.asset.chain);
      const blockchain = vault ? null : blockchains.find((x) => x.chain == route.asset.chain);
      if (!vault && blockchain != null && blockchain.routing_policy == 'account')
        vaults.push({ ...route, purpose: 'bridge', addresses: null });
      merge(route);
    }
    for (let i = 0; i < vaults.length; i++) {
      merge(vaults[i]);
    }
    for (let chain in results) {
      filteredResults.push(results[chain]);
    }
    return filteredResults;
  }, [blockchains, addresses]);
  const filteredAddress = useMemo((): any => {
    return selectedAddress >= 0 && selectedAddress < filteredAddresses.length ? filteredAddresses[selectedAddress] : null;
  }, [filteredAddresses, selectedAddress]);
  const assets = useMemo((): any[] => {
    const result = verifiedAssetsOnly ? [] : allAssets;
    for (let i = 0; i < allAssets.length; i++) {
      const item = allAssets[i];
      const contractAddress = Whitelist.contractAddressOf(item.asset);
      const verified = contractAddress && !Whitelist.fake(item.asset, contractAddress);
      if (verified && verifiedAssetsOnly) {
        result.push(item);
      }
    }
    return result;
  }, [allAssets, verifiedAssetsOnly]);
  const significantMoney = useMemo((): [string, string] => {
    const target = assets.find((x) => x.asset.id == new AssetId().id);
    const money = UiUtil.toMoney(target ? target.asset : new AssetId(), target ? target.supply : new BigNumber(0));
    const index = money.lastIndexOf(' ');
    return index > 0 ? [money.substring(0, index), money.substring(index + 1)] : [money, Chain.policy.TOKEN_NAME];
  }, [assets]);
  const dayGroups = useMemo((): { day: number, label: string, entries: ActivityEntry[] }[] => {
    const groups: { day: number, label: string, entries: ActivityEntry[] }[] = [];
    transactions.forEach((item) => {
      const timestamp = item.receipt?.block_time?.toNumber() || Date.now();
      const day = new Date(timestamp).setHours(0, 0, 0, 0);
      const label = day == new Date().setHours(0, 0, 0, 0) ? 'Today' : new Date(day).toLocaleDateString();
      const last = groups[groups.length - 1];
      if (last != null && last.day == day)
        last.entries.push(item);
      else
        groups.push({ day, label, entries: [item] });
    });
    return groups;
  }, [transactions]);
  const findTransactions = useCallback(async (refresh?: boolean) => {
    try {
      const data = await RPC.getTransactionsByOwner(ownerAddress, refresh ? 0 : finalizedTransactions.length, TRANSACTION_COUNT, 0, 2);
      if (!Array.isArray(data) || !data.length) {
        if (refresh)
          setFinalizedTransactions([]);
        setMoreTransactions(false);
        return false;
      }

      const candidateTransactions = data.map((value) => { return { ...value, state: EventResolver.calculateSummaryState(value?.receipt?.events) } });
      setFinalizedTransactions(refresh ? candidateTransactions : prev => prev.concat(candidateTransactions));
      setMoreTransactions(candidateTransactions.length >= TRANSACTION_COUNT);
      return candidateTransactions.length > 0;
    } catch (exception) {
      AlertBox.open(AlertType.Error, 'Failed to fetch transactions: ' + (exception as Error).message);
      if (refresh)
        setFinalizedTransactions([]);
      setMoreTransactions(false);
      return false;
    }
  }, [ownerAddress, finalizedTransactions]);
  const findMempoolTransactions = useCallback(async () => {
    try {
      const data = await RPC.getMempoolTransactionsByOwner(ownerAddress, 0, TRANSACTION_COUNT, 0, 1);
      if (Array.isArray(data)) {
        setMempoolTransactions(data);
        return data.length > 0;
      }
      return false;
    } catch {
      return false;
    }
  }, [ownerAddress]);
  const findMempoolPreattestations = useCallback(async () => {
    try {
      const addresses = new Set<string>();
      const seededWitness = witnessSeed.current != null;
      const witnessAccounts = seededWitness ? witnessSeed.current : await RPC.fetchAll((offset, count) => RPC.getWitnessAccounts(ownerAddress, offset, count));
      if (seededWitness)
        witnessSeed.current = null;
      witnessAccounts?.forEach((item: any) => {
        if (item != null && typeof item == 'object' && ('addresses' in item) && Array.isArray(item.addresses)) {
          for (let i = 0; i < item.addresses.length; i++) {
            addresses.add(item.addresses[i]);
          }
        }
      });
      const data = await RPC.getMempoolPreattestations(0, TRANSACTION_COUNT, { addresses: [...addresses].filter(x => !!x), memoAccount: ownerAddress });
      setPreattestations(data.reverse());
    } catch {
      setPreattestations([]);
    }
  }, [ownerAddress, blockchains]);
  const updateAccountData = useCallback(async () => {
    const tasks: Promise<any>[] = [];
    switch (control) {
      case 'address':
        tasks.push((async () => {
          try {
            if (witnessSeed.current != null) {
              setAddresses(toAddressRows(witnessSeed.current));
              witnessSeed.current = null;
              return;
            }
            let addressData = await RPC.fetchAll((offset, count) => RPC.getWitnessAccounts(ownerAddress, offset, count));
            if (Array.isArray(addressData) && addressData.length > 0) {
              addressData = addressData.sort((a, b) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle)).map((item) => ({ ...item, addresses: item.addresses.map((address: string) => UiUtil.toTaggedAddress(address)) }));
              setAddresses(addressData);
            } else {
              setAddresses([]);
              setSelectedAddress(0);
            }
          } catch (exception) {
            AlertBox.open(AlertType.Error, 'Failed to fetch account addresses: ' + (exception as Error).message);
            setAddresses([]);
            setSelectedAddress(0);
          }
        })());
        break;
      case 'balance':
        tasks.push((async () => {
          try {
            setRpcError(null);
            let assetData = await RPC.fetchAll((offset, count) => RPC.getAccountBalances(ownerAddress, offset, count));
            if (Array.isArray(assetData)) {
              assetData = assetData.sort((a, b) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle));
              assetData = assetData.filter((item) => item.balance?.gt(0) || item.reserve?.gt(0) || item.supply?.gt(0));
              setAllAssets(assetData.map(x => ({ ...x, contractAddress: Whitelist.contractAddressOf(x.asset) })));
            } else {
              setAllAssets([]);
            }
            } catch (exception) {
              AlertBox.open(AlertType.Error, 'Failed to fetch account balances: ' + (exception as Error).message);
              setAllAssets([]);
              setRpcError((exception as Error).message);
          }
        })());
        break;
      case 'storage':
        tasks.push((async () => {
          try {
            const attestationData = await RPC.getValidatorAttestationsWithRewards(ownerAddress);
            if (Array.isArray(attestationData)) {
              for (let i = 0; i< attestationData.length; i++) {
                const data = attestationData[i];
                data.block_number = BigNumber.max(data.block_number, ...(data.rewards || []).map((x: any) => x.block_number || new BigNumber(0)));
              }
            }
            setAttestations(Array.isArray(attestationData) ? attestationData : []);
          } catch (exception) {
            AlertBox.open(AlertType.Error, 'Failed to fetch account attestations: ' + (exception as Error).message);
            setAttestations([]);
          }
        })());
        tasks.push((async () => {
          try {
            const participationData = await RPC.getValidatorParticipationWithRewards(ownerAddress);
            if (participationData != null) {
              participationData.block_number = BigNumber.max(participationData.block_number, ...(participationData.rewards || []).map((x: any) => x.block_number || new BigNumber(0)));
            }
            setParticipation(participationData || null);
          } catch (exception) {
            AlertBox.open(AlertType.Error, 'Failed to fetch account participations: ' + (exception as Error).message)
            setParticipation(null);
          }
        })());
        tasks.push((async () => {
          try {
            const productionData = await RPC.getValidatorProductionWithRewards(ownerAddress);
            if (productionData != null) {
              productionData.block_number = BigNumber.max(productionData.block_number, ...(productionData.rewards || []).map((x: any) => x.block_number || new BigNumber(0)));
            }
            setProduction(productionData || null);
          } catch {
            setProduction(null);
          }
        })());
        tasks.push((async () => {
          try {
            const program = await RPC.getAccountProgram(ownerAddress);
            setProgram(program?.hashcode || null);
          } catch {
            setProgram(null);
          }
        })());
        break;
      default:
        break;
    }
    await Promise.all(tasks);
  }, [ownerAddress, control]);
  usePageTitle(accountTitle(ownerAddress, search.get('view'), AppData.getWalletAddress() != null));
  useEffect(() => {
    setControl(search.get('view') == 'address' ? 'address' : search.get('view') == 'data' ? 'storage' : 'balance');
  }, [search]);
  const seeded = useRef<boolean>(AppData.ssr?.transactions != null);
  const mempoolSeeded = useRef<boolean>(Array.isArray(AppData.ssr?.mempoolTransactions));
  useEffectAsync(async () => {
    if (ownerAddress.length == 0) {
      setLoading(false);
      return;
    }
    const syncTask = AppData.sync();
    const nextState = { control: control, ownerAddress: ownerAddress, nonce: nonce };
    const seededRun = seeded.current;
    seeded.current = false;
    const mempoolRun = mempoolSeeded.current;
    mempoolSeeded.current = false;
    const mempoolTasks = mempoolRun ? [] : [findMempoolTransactions(), findMempoolPreattestations()];
    const tasks = seededRun ? (control == 'storage' ? [
      syncTask,
      updateAccountData(),
      ...mempoolTasks
    ] : [
      syncTask,
      ...mempoolTasks
    ]) : nextState.ownerAddress != prevState.current.ownerAddress || nextState.nonce != prevState.current.nonce ? [
      syncTask,
      updateAccountData(),
      ...mempoolTasks,
      findTransactions(true)
    ] : [
      syncTask,
      updateAccountData()
    ];
    prevState.current = nextState;
    await Promise.all(tasks);
    setLoading(false);
  }, [control, ownerAddress, nonce]);
  useEffectAsync(async () => {
    setVerifiedAssetsOnly(!!AppStorage.get(StorageField.VerifiedAssetsOnly));
    try {
      if (!blockchains.length)
        setBlockchains((await RPC.getBlockchains()) || []);
    } catch { }
  }, []);
  useEffectAsync(async () => {
    if (self) {
      let asset: AssetId | null = null;
      if (finalizedTransactions.length > 0) {
        const target = finalizedTransactions[0];
        const blockchain = blockchains.find((x) => x.chain == target.transaction.asset.chain);
        if (blockchain != null) {
          const type = UiUtil.toTransactionType(target.transaction.type);
          if (blockchain.routing_policy == 'account' ? (type == 'route' || type == 'bind' || type == 'imbind') : (type == 'bind' || type == 'imbind')) {
            asset = AssetId.fromHandle(target.transaction.asset.chain);
          }
        }
      }
      setVaultBlockchain(asset);
    }
  }, [self, blockchains, finalizedTransactions]);
  useEffectAsync(async () => {
    const state: { blockId: any, transactionId: any } = { blockId: null, transactionId: null };
    RPC.onNodeEvent = (event) => {
      switch (event.type) {
        case 'block': {
          if (state.blockId != null)
            clearTimeout(state.blockId);
          state.blockId = setTimeout(() => {
            AppData.sync(true).then(() => setNonce(prev => prev + 1));
            state.blockId = null;
          }, 1000);
          break;
        }
        case 'transaction': {
          if (state.transactionId != null)
            clearTimeout(state.transactionId);
          state.transactionId = setTimeout(() => {
            AppData.sync(true).then(() => setNonce(prev => prev + 1));
            state.transactionId = null;
          }, 1000);
          break;
        }
        default:
          break;
      }
    };

    await RPC.subscribeTopics(ownerAddress ? [ownerAddress] : []);
    return () => {
      RPC.onNodeEvent = null;
      if (state.blockId != null)
        clearTimeout(state.blockId);
      if (state.transactionId != null)
        clearTimeout(state.transactionId);
    };
  }, [ownerAddress, ownerBaseAddress]);

  const assetContext = (item: BalanceRecord): string => {
    if (item.asset.id == new AssetId().id)
      return 'Network token';
    if (item.asset.chain == Chain.policy.TOKEN_NAME)
      return 'Token · ' + (item.contractAddress != null && !Whitelist.fake(item.asset, item.contractAddress) ? 'verified' : 'unverified');
    return item.asset.chain + (item.asset.token ? ' ' + UiUtil.toAssetSymbol(item.asset) : '') + ' · ' + (item.contractAddress != null && !Whitelist.fake(item.asset, item.contractAddress) ? 'verified' : 'bridged');
  };
  const unlockedShare = (item: BalanceRecord): string => {
    if (item.supply == null || item.supply.lte(0))
      return '—';
    return Math.min(100, Math.round(item.balance.dividedBy(item.supply).toNumber() * 100)).toString() + '%';
  };

  if (paramsId == null && ownerBaseAddress.length == 0)
    return <WalletGate />;

  return (
    <Box>
      <h1 className="page-h1-sr">{ownerAddress.length > 0 ? 'Account balance on Tangent' : 'Tangent wallet account'}</h1>
      <WalletHead address={ownerAddress} self={self} search="explorer" onVerifiedChange={setVerifiedAssetsOnly} />

      {
        loading && !assets.length && !transactions.length &&
        <>
          <div className="skel" style={{ height: 44, width: 180 }}></div>
          <div className="segmented on-page" style={{ marginTop: 18 }}><button></button><button></button><button></button></div>
          <Card style={{ padding: '6px 18px' }}>
            <div className="asset-row"><span className="skel" style={{ width: 40, height: 40, borderRadius: '50%' }}></span><div style={{ flex: 1 }}><div className="skel skel-line" style={{ width: '46%', margin: 0 }}></div><div className="skel skel-line" style={{ width: '70%' }}></div></div><div className="skel skel-line" style={{ width: 88, margin: 0 }}></div></div>
            <div className="asset-row"><span className="skel" style={{ width: 40, height: 40, borderRadius: '50%' }}></span><div style={{ flex: 1 }}><div className="skel skel-line" style={{ width: '52%', margin: 0 }}></div><div className="skel skel-line" style={{ width: '64%' }}></div></div><div className="skel skel-line" style={{ width: 96, margin: 0 }}></div></div>
            <div className="asset-row"><span className="skel" style={{ width: 40, height: 40, borderRadius: '50%' }}></span><div style={{ flex: 1 }}><div className="skel skel-line" style={{ width: '40%', margin: 0 }}></div><div className="skel skel-line" style={{ width: '72%' }}></div></div><div className="skel skel-line" style={{ width: 80, margin: 0 }}></div></div>
          </Card>
        </>
      }

      {
        !(loading && !assets.length && !transactions.length) &&
        <>
          {
            rpcError != null &&
            <>
              <div className="callout err fx-in">
                <Icon path={mdiAlertCircleOutline} size={1}></Icon>
                <span><b>Node offline.</b> { rpcError } Your funds are safe on-chain — balances update once the node reconnects.</span>
              </div>
              <div style={{ marginTop: 12, display: 'flex', gap: 10 }}>
                <Button className="btn-soft" style={{ flex: 1 }} onClick={() => setNonce((prev) => prev + 1)}><Icon path={mdiRefresh} size={0.85}></Icon>Retry now</Button>
                <Button className="btn-soft" style={{ flex: 1 }} onClick={() => navigate('/settings')}>Change RPC</Button>
              </div>
            </>
          }
          <div className="hero-num num" style={{ marginTop: rpcError != null ? 18 : 0 }}>
            { significantMoney[0] } <span style={{ fontSize: '0.5em', fontWeight: 700, color: 'var(--text-2)' }}>{ significantMoney[1] }</span>
          </div>
          <div className="page-sub" style={{ marginTop: 6 }}>
            { assets.length ? UiUtil.toCount('asset', assets.length) : 'No assets yet' }
            <> · </>
            { transactions.length ? UiUtil.toCount('transaction', transactions.length) + ' shown' : 'No transactions yet' }
          </div>

          <SegmentedControl.Root className="on-page" value={control} radius="full" size="3" mt="4" mb="4" onValueChange={(value) => setSearch({ view: value == 'address' ? 'address' : value == 'storage' ? 'data' : 'balance' })}>
            <SegmentedControl.Item value="address">
              <Flex gap="2" align="center">
                { loading && control == 'address' && <Spinner /> }
                <Text size="2">Address</Text>
              </Flex>
            </SegmentedControl.Item>
            <SegmentedControl.Item value="balance">
              <Flex gap="2" align="center">
                { loading && control == 'balance' && <Spinner /> }
                <Text size="2">Balance</Text>
              </Flex>
            </SegmentedControl.Item>
            <SegmentedControl.Item value="storage">
              <Flex gap="2" align="center">
                { loading && control == 'storage' && <Spinner /> }
                <Text size="2">Data</Text>
              </Flex>
            </SegmentedControl.Item>
          </SegmentedControl.Root>

          <Tabs.Root value={control}>
            <Tabs.Content value="address">
              {
                filteredAddress != null &&
                <Card className="fx-in" style={{ padding: 20 }}>
                  <AddressView address={filteredAddress} onExit={() => setSelectedAddress(-1)}></AddressView>
                </Card>
              }
              {
                !filteredAddress &&
                <Card className="fx-in" style={{ padding: '6px 18px' }}>
                  {
                    filteredAddresses.map((item, index) =>
                      <div key={item.asset.id + '_address_select_' + index.toString()} className="asset-row" style={{ cursor: 'pointer' }} onClick={() => {
                        if (item.addresses != null) {
                          setSelectedAddress(index);
                        } else {
                          navigate(`/explorer?view=vaults&asset=${item.asset.id}`);
                        }
                      }}>
                        <AssetImage asset={item.asset} iconSize="40px"></AssetImage>
                        <div className="asset-main">
                          <div className="asset-name"><AssetName asset={item.asset} size="3" badge={false}></AssetName></div>
                          <div className="asset-sub">
                            { item.purpose == 'bridge' ? 'Vault funding address' : item.purpose == 'routing' ? 'Routing address' : item.purpose == 'witness' ? 'Archive address' : 'Network address' }
                          </div>
                        </div>
                        {
                          item.addresses != null ?
                            <span className={'badge ' + (item.purpose == 'bridge' ? 'info' : 'flat')}>{ item.purpose == 'bridge' ? 'VAULT' : item.purpose == 'routing' ? 'ROUTING' : 'ADDRESS' }</span> :
                            <span className="badge info"><Icon path={mdiOpenInNew} size={0.55}></Icon>VAULTS</span>
                        }
                      </div>
                    )
                  }
                </Card>
              }
            </Tabs.Content>
            <Tabs.Content value="balance">
              {
                !assets.length && !loading &&
                <Card className="fx-in" style={{ padding: 0 }}>
                  <div className="empty">
                    <div className="art"><Icon path={mdiBankOutline} size={1.75}></Icon></div>
                    <h4>{ self ? 'Your wallet is ready' : 'Nothing here yet' }</h4>
                    <p>{ self ? `Receive ${Chain.policy.TOKEN_NAME} from a friend or bridge in from another network to get started.` : 'This account has no non-zero asset balances.' }</p>
                  </div>
                </Card>
              }
              {
                assets.length > 0 &&
                <Card className="fx-in" style={{ padding: '6px 18px' }}>
                  {
                    assets.map((item) =>
                      <div key={item.asset.id + '_balance'} className="asset-row fx-in">
                        <AssetImage asset={item.asset} iconSize="40px"></AssetImage>
                        <div className="asset-main">
                          <div className="asset-name"><AssetName asset={item.asset} size="3"></AssetName></div>
                          <div className="asset-sub">{ assetContext(item) }</div>
                        </div>
                        <div className="asset-amt" title={
                          (typeof item.contractAddress == 'string' ? 'Contract address: ' + UiUtil.toAddress(item.contractAddress, 8) + '\n' : '') +
                          'Locked value: ' + new BigNumber(item.reserve).toString() + ' ' + UiUtil.toAssetSymbol(item.asset) + '\n' +
                          'Unlocked value: ' + new BigNumber(item.balance).toString() + ' ' + UiUtil.toAssetSymbol(item.asset) + '\n' +
                          'Total value: ' + new BigNumber(item.supply).toString() + ' ' + UiUtil.toAssetSymbol(item.asset)
                        }>
                          { UiUtil.toMoney(item.asset, item.supply) }
                          <span className="sub">{ unlockedShare(item) } unlocked</span>
                        </div>
                      </div>
                    )
                  }
                </Card>
              }
              {
                !self &&
                <Button variant="surface" className="btn-block on-page" size="3" mt="4" onClick={() => setPayOpen(true)}>Send to this account</Button>
              }
              {
                self && (
                  <Box id="tg-bridge-panel" style={{ marginTop: 18 }}>
                    <Vault blockchains={blockchains} blockchain={vaultBlockchain || undefined} assets={allAssets} highlight={!assets.length && !loading} initialWitnessAccounts={vaultWitnessSeed.current} actions={
                      <Button size="3" variant="surface" className="on-page" style={{ flexShrink: 0, height: 'var(--space-7)' }} onClick={() => setPayOpen(true)}>Transfer</Button>
                    }></Vault>
                  </Box>
                )
              }
            </Tabs.Content>
            <Tabs.Content value="storage">
              {
                (program != null || production != null || participation != null || attestations.length > 0) ?
                <>
                  {
                    program != null &&
                    <Card className="fx-in" style={{ padding: 20 }}>
                      <div className="card-title">Smart contract</div>
                      <div className="dl">
                        <div className="dl-row">
                          <span className="dl-k">Attached program</span>
                          <span className="dl-v"><Link className="router-link mono" style={{ textDecoration: 'none' }} to={'/program/' + program}>{ UiUtil.toAddress(program, 8) }</Link></span>
                        </div>
                      </div>
                    </Card>
                  }
                  {
                    production != null && production.stake != null &&
                  <Card className="fx-in" style={{ padding: 20, marginTop: program != null ? 14 : undefined }}>
                    <div className="card-title">Block production</div>
                    <span className="badge ok">
                      PRODUCER ACTIVE IN BLOCK { production.block_number.toNumber() }
                    </span>
                    <div className="dl">
                      <div className="dl-row">
                        <span className="dl-k">Staking</span>
                        <span className="dl-v num">{ UiUtil.toMoney(new AssetId(), production.stake) }</span>
                      </div>
                      {
                        production?.rewards != null && production.rewards.length > 0 ?
                        production.rewards.map((item: RewardRecord, index: number) =>
                          <div className="dl-row" key={(item.asset.id || 'reward') + '_production_reward_' + index}>
                            <span className="dl-k">{ item.asset.chain } locked reward</span>
                            <span className="dl-v num">{ UiUtil.toMoney(item.asset, item.reward) }</span>
                          </div>
                        ) :
                        <div className="dl-row">
                          <span className="dl-k">{Chain.policy.TOKEN_NAME} locked reward</span>
                          <span className="dl-v num">—</span>
                        </div>
                      }
                    </div>
                  </Card>
                  }
                  {
                    participation != null &&
                    <Card className="fx-in" style={{ padding: 20, marginTop: 14 }}>
                      <div className="card-title">Vault participation</div>
                      <span className={participation.stake != null ? 'badge ok' : 'badge err'}>
                        PARTICIPANT { participation.stake != null ? 'ACTIVE' : 'OFFLINE' }{ participation.stake != null ? ' IN BLOCK ' + participation.block_number.toNumber() : (' FROM BLOCK ' + participation.block_number.toNumber()) }
                      </span>
                      <div className="dl">
                        <div className="dl-row">
                          <span className="dl-k">Stake · signer of outgoing transactions</span>
                          <span className="dl-v num">{ participation.stake != null && participation.stake.gte(0) ? UiUtil.toMoney(new AssetId(), participation.stake) : '—' }</span>
                        </div>
                        {
                          participation.rewards.map((item: RewardRecord, index: number) =>
                            <div className="dl-row" key={item.asset.id + '_participation_' + index}>
                              <span className="dl-k">{ item.asset.chain } locked reward</span>
                              <span className="dl-v num">{ UiUtil.toMoney(item.asset, item.reward) }</span>
                            </div>
                          )
                        }
                      </div>
                    </Card>
                  }
                  {
                    attestations.map((attestation, ai) =>
                      <Card key={attestation.asset.id + '_attestation_' + ai} className="fx-in" style={{ padding: 20, marginTop: 14 }}>
                        <div className="card-title">Vault attestation — { Assetlist.toName(new AssetId(attestation.asset.id)) }</div>
                        <span className={attestation.stake != null ? 'badge ok' : 'badge err'}>
                          ATTESTATION { attestation.stake != null ? 'ACTIVE' : 'OFFLINE' }{ attestation.stake != null ? ' IN BLOCK ' + attestation.block_number.toNumber() : (' FROM BLOCK ' + attestation.block_number.toNumber()) }
                        </span>
                        <div className="dl">
                          <div className="dl-row">
                            <span className="dl-k">Stake · cross-chain coordination</span>
                            <span className="dl-v num">{ attestation.stake != null && attestation.stake.gte(0) ? UiUtil.toMoney(new AssetId(), attestation.stake) : '—' }</span>
                          </div>
                          {
                            attestation.rewards.map((item: RewardRecord, index: number) =>
                              <div className="dl-row" key={item.asset.id + '_attestation_reward_' + index}>
                                <span className="dl-k">{ item.asset.chain } locked reward</span>
                                <span className="dl-v num">{ UiUtil.toMoney(item.asset, item.reward) }</span>
                              </div>
                            )
                          }
                        </div>
                      </Card>
                    )
                  }
                </> :
                <Card style={{ padding: 0 }}>
                  <div className="empty">
                    <div className="art"><Icon path={mdiDatabaseOutline} size={1.75}></Icon></div>
                    <h4>No on-chain data</h4>
                    <p>This account has no smart contract, block production or vault participation records yet.</p>
                  </div>
                </Card>
              }
              {
                self &&
                <Button variant="surface" className="btn-block on-page" size="3" mt="4" onClick={() => setSetupOpen(true)}>Modify account data</Button>
              }
            </Tabs.Content>
          </Tabs.Root>
        </>
      }

      {
        transactions.length > 0 &&
        <Box width="100%" mt="6">
          <InfiniteScroll dataLength={transactions.length} hasMore={moreTransactions} next={findTransactions} loader={<div></div>}>
            {
              dayGroups.map((group) =>
                <div key={group.label} className="fx-in">
                  <div className="day-label">{ group.label }</div>
                  <Card style={{ padding: '4px 18px' }}>
                    {
                      group.entries.map((item, index) =>
                        <TransactionView key={item.transaction.hash + '_' + index} variant="row" ownerAddress={ownerAddress} transaction={item.transaction} receipt={item.receipt} state={item.state}></TransactionView>
                      )
                    }
                  </Card>
                </div>
              )
            }
          </InfiniteScroll>
        </Box>
      }
      <PayDialog open={payOpen} onOpenChange={setPayOpen} initialAddress={!self ? ownerAddress : undefined} back={'/account' + (paramsId ? '/' + paramsId : '')} />
      <SetupDialog open={setupOpen} onOpenChange={setSetupOpen} blockchains={blockchains} back={'/account' + (paramsId ? '/' + paramsId : '')} />
    </Box>
  );
}

export async function loadAccountData(owner: string): Promise<Record<string, unknown> | null> {
  const transactionCount = 16;
  const [assetData, transactions, witnessAccounts, tip] = await Promise.all([
    RPC.fetchAll((offset: number, count: number) => RPC.getAccountBalances(owner, offset, count)).catch(() => null),
    RPC.getTransactionsByOwner(owner, 0, transactionCount, 0, 2).catch(() => null),
    RPC.fetchAll((offset: number, count: number) => RPC.getWitnessAccounts(owner, offset, count)).catch(() => null),
    tipNumber().catch(() => 0)
  ]);
  const scopedAddresses: string[] = Array.isArray(witnessAccounts)
    ? [...new Set(witnessAccounts.flatMap((item) => Array.isArray(item?.addresses) ? item.addresses : []))]
      .filter((address) => typeof address == 'string' && address.length > 0)
    : [];
  const [mempoolTransactions, preattestations] = await Promise.all([
    RPC.getMempoolTransactionsByOwner(owner, 0, transactionCount, 0, 1).catch(() => null),
    RPC.getMempoolPreattestations(0, transactionCount, { addresses: scopedAddresses, memoAccount: owner }).catch(() => null)
  ]);
  let balances: Record<string, unknown>[] = [];
  if (Array.isArray(assetData)) {
    balances = assetData
      .sort((a, b) => new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle))
      .filter((item) => item.balance?.gt(0) || item.reserve?.gt(0) || item.supply?.gt(0))
      .map((x) => ({ ...x, contractAddress: Whitelist.contractAddressOf(x.asset) }));
  }
  return {
    balances,
    transactions: Array.isArray(transactions)
      ? transactions.map((value) => ({ ...value, state: EventResolver.calculateSummaryState(value?.receipt?.events) }))
      : [],
    mempoolTransactions: Array.isArray(mempoolTransactions) ? mempoolTransactions : [],
    preattestations: Array.isArray(preattestations) ? [...preattestations].reverse() : [],
    witnessAccounts: Array.isArray(witnessAccounts) ? witnessAccounts : null,
    tip: tip > 0 ? tip : null
  };
}

export const ssr: SsrPage = {
  load(params) {
    const owner = params.id || AppData.getWalletAddress() || '';
    return owner.length > 0 ? loadAccountData(owner) : Promise.resolve(null);
  },
  meta(params, data, query) {
    const owner = params.id ?? '';
    if (owner.length == 0)
      return useSsrPageMeta({ title: accountTitle('', query != null ? query.get('view') : null, AppData.getWalletAddress() != null), description: 'Your Tangent wallet account: balances, addresses and on-chain activity. Create or restore a wallet to get started.', robots: 'noindex,nofollow', canonical: null });
    if (data == null)
      return useSsrPageMeta({ title: 'Address Not Found', description: 'The requested address is invalid on the Tangent blockchain.', robots: 'noindex,nofollow', notFound: true, canonical: null });

    const balances = data.balances;
    const count = Array.isArray(balances) ? balances.length : 0;
    const native = Array.isArray(balances)
      ? balances.find((item) => item?.asset?.id != null && item.asset.id == new AssetId().id)
      : null;
    const otherCount = Math.max(count - (native != null ? 1 : 0), 0);
    const balanceValue = native != null
      ? `${UiUtil.toMoney(new AssetId(native.asset.id), native.supply)}${otherCount > 0 ? ` and ${otherCount} other token${otherCount > 1 ? 's' : ''}` : ''}`
      : count > 0 ? `${count} token${count > 1 ? 's' : ''}` : null;
    return useSsrPageMeta({
      title: accountTitle(owner, query != null ? query.get('view') : null, true),
      titleAccent: 'Address',
      description: `${owner} on the Tangent blockchain: ${UiUtil.toCount('asset', count)} in balances, full transaction history, associated addresses and validator data.`,
      canonical: '/account/' + owner,
      image: balanceValue != null ? [{ label: '', value: balanceValue }] : null
    });
  }
};
