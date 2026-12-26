import { Box, Button, Dialog, Flex, SegmentedControl, Select, Text, TextField, Tooltip } from "@radix-ui/themes";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertBox, AlertType } from "../components/alert";
import { AppData, ASSET_INFORMATION, ExtendedField, usePageTitle, useSsrPageMeta, type SsrPage } from "../core/app";
import { tipNumber, parseAssetRef, toApprovePath } from "../core/utils";
import { AssetId, Chain, Signing } from "tangentsdk/algorithm";
import { Assetlist } from "tangentsdk/assetlist";
import { EventResolver, RPC, SummaryState } from "tangentsdk/rpc";
import { UiUtil } from "tangentsdk/ui";
import { Whitelist } from "tangentsdk/whitelist";
import { mdiArrowUpBoldCircleOutline, mdiCubeOutline, mdiEye, mdiEyeOff, mdiLayersOutline, mdiMagnify, mdiWeb } from "@mdi/js";
import { useEffectAsync } from "../core/react";
import { TransactionView } from "../components/transaction";
import { AssetImage } from "../components/asset-image";
import { AssetName } from "../components/asset-name";
import Icon from "../components/icon";
import { NativeBuilder } from "../core/program";
import { ViewLinks } from "../components/view-links";
import InfiniteScroll from "react-infinite-scroll-component";
import BigNumber from "bignumber.js";

function explorerTitle(view: string, asset: AssetId | null): string {
  if (view == 'vaults')
    return asset != null ? Assetlist.toName(asset) + ' vaults' : 'Vaults';
  if (view == 'transactions')
    return 'Latest Transactions';
  return 'Blockchain Explorer';
}

const BLOCK_COUNT = 64;
const TRANSACTION_COUNT = 16;
const VAULT_COUNT = 16;
function toVaultRows(data: any[], asset: AssetId, showQueue: boolean): any[] {
  return data.map((x) => {
    const balance: BigNumber | null = x.balances.find((v: any) => v.asset.id == asset.id)?.supply || null;
    x.sendable = balance ? balance.gte(x.instance.fee_rate) : false;
    x.balances = x.balances.map((y: any) => ({ ...y, whitelist: Whitelist.has(y.asset) })).sort((a: any, b: any) => {
      if ((a.whitelist && !b.whitelist) || (!a.asset.token && b.asset.token)) {
        return -1;
      } else if ((!a.whitelist && b.whitelist) || (a.asset.token && !b.asset.token)) {
        return 1;
      } else {
        const nameA = a.asset.token || a.asset.chain || a.asset.handle;
        const nameB = b.asset.token || b.asset.chain || b.asset.handle;
        const comparison = nameA.localeCompare(nameB);
        return comparison == 0 ? new AssetId(a.asset.id).handle.localeCompare(new AssetId(b.asset.id).handle) : comparison;
      }
    });
    x.queue = x.queue.sort((a: any, b: any) => new BigNumber(a.index).minus(b.index).toNumber());
    x.showQueue = showQueue;
    return x;
  });
}
async function loadVaultsForSsr(query: URLSearchParams): Promise<{ rows: any[], more: boolean } | null> {
  const id = query.get('asset');
  if (id == null)
    return null;

  const asset = parseAssetRef(id);
  if (asset == null)
    return null;

  let data = await RPC.getBestBridgeInstancesByBalance(asset, 0, VAULT_COUNT).catch(() => null);
  if (!Array.isArray(data) || data.length < 1)
    data = await RPC.getBestBridgeInstancesBySecurity(asset, 0, VAULT_COUNT).catch(() => null);

  if (!Array.isArray(data))
    return { rows: [], more: false };

  return { rows: toVaultRows(data, asset, query.has('queue')), more: data.length >= VAULT_COUNT };
}

export default function ExplorerPage() {
  const [search, setSearch] = useSearchParams();
  const [counter, setCounter] = useState(0);
  const [loading, setLoading] = useState(false);
  const [subject, setSubject] = useState('');
  const [asset, setAsset] = useState<AssetId | null>(() => parseAssetRef(search.get('asset')));
  const [claimTarget, setClaimTarget] = useState<string | null>(null);
  const [blockchains, setBlockchains] = useState<any[]>((AppData.ssr?.blockchains as any[] | undefined) ?? []);
  const [tab, setTab] = useState<'blocks' | 'transactions' | 'vaults'>(() => {
    const view = search.get('view');
    return view == 'transactions' || view == 'vaults' ? view : 'blocks';
  });
  const [blocks, setBlocks] = useState<{ blockNumber: number, blockHash: string }[]>((AppData.ssr?.blocks as { blockNumber: number, blockHash: string }[] | undefined) ?? []);
  const [transactions, setTransactions] = useState<{ transaction: any, receipt?: any, state?: SummaryState }[]>((AppData.ssr?.transactions as { transaction: any, receipt?: any, state?: SummaryState }[] | undefined) ?? []);
  const [vaults, setVaults] = useState<any[]>((AppData.ssr?.vaults as any[] | undefined) ?? []);
  const [moreBlocks, setMoreBlocks] = useState(true);
  const [moreTransactions, setMoreTransactions] = useState(true);
  const [moreVaults, setMoreVaults] = useState<boolean>(AppData.ssr?.moreVaults !== false);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();
  usePageTitle(explorerTitle(tab, asset));
  const blockNumber = useMemo((): BigNumber | null => {
    const seedTip = AppData.ssr?.tip;
    return AppData.tip ?? (typeof seedTip == 'number' || typeof seedTip == 'string' ? new BigNumber(seedTip as number) : null);
  }, [counter]);
  const blockchainExt = useMemo((): ExtendedField | null => {
    if (!asset)
      return null;

    const ext = ASSET_INFORMATION[asset.chain || ''];
    return ext ? ext : null;
  }, [asset]);
  const navigateToSearch = useCallback(async () => {
    if (loading || !subject.trim().length)
      return;

    setLoading(true);
    const jump = (target: string) => {
      setLoading(false);
      navigate(target);
    };
    const input = subject.trim();
    const value = input.toLowerCase();
    const publicKeyHash = Signing.decodeAddress(value);
    if (publicKeyHash != null && publicKeyHash.data.length == 20) {
      return jump('/account/' + value);
    }

    if (/^\d+$/.test(value)) {
      return jump('/block/' + value);
    }

    if (input.indexOf(':') > 0) {
      const segments = input.split(':');
      if (segments.length == 3 && segments[0].length > 0 && segments[1].length > 0 && segments[2].length > 0) {
        let chains = blockchains;
        if (chains.length < 1)
          chains = (await RPC.getBlockchains().catch(() => null)) || [];

        const upper = segments[0].toUpperCase();
        const known = upper == new AssetId().handle || chains.some((item: any) => item != null && typeof item == 'object' && item.chain == upper);
        return jump('/token/' + (known ? upper : segments[0]) + ':' + segments[1] + ':' + segments[2]);
      }
    }

    if (/^[A-Za-z]+$/.test(input)) {
      let chains = blockchains;
      if (chains.length < 1)
        chains = (await RPC.getBlockchains().catch(() => null)) || [];

      const native = new AssetId().handle;
      if (input == native)
        return jump('/token/' + native);

      const exact = chains.find((item: any) => item != null && typeof item == 'object' && item.chain == input);
      if (exact != null)
        return jump('/token/' + input);

      if (input != input.toUpperCase() && chains.some((item: any) => item != null && typeof item == 'object' && item.chain == input.toUpperCase()))
        return jump('/token/' + input.toUpperCase());
    }

    if (/^0x[0-9a-f]{128}$/.test(value)) {
      return jump('/program/' + input);
    }

    try {
      const block = await RPC.getBlockByHash(value);
      if (block != null) {
        return jump('/block/' + value);
      }
    } catch { }

    jump('/transaction/' + input);
  }, [subject, loading, blockchains]);
  const findBlocks = useCallback(async (refresh?: boolean) => {
    const tip = AppData.tip?.toNumber() || 0;
    try {
      const data = await RPC.getBlocks(Math.max(1, tip - (refresh ? BLOCK_COUNT : blocks.length)), BLOCK_COUNT);
      if (!Array.isArray(data) || !data.length) {
        if (refresh)
          setBlocks([]);
        setMoreBlocks(false);
        return false;
      }

      const offset = (refresh ? 0 : blocks.length);
      const candidateBlocks = data.map((value, index: number) => { return { blockNumber: Math.max(1, tip - offset - index), blockHash: value } });
      setBlocks(refresh ? candidateBlocks : prev => prev.concat(candidateBlocks));
      setMoreBlocks(candidateBlocks.length >= BLOCK_COUNT);
      return candidateBlocks.length > 0;
    } catch (exception) {
      AlertBox.open(AlertType.Error, 'Failed to fetch blocks: ' + (exception as Error).message);
      if (refresh)
        setBlocks([]);
      setMoreBlocks(false);
      return false;
    }
  }, [blocks, blockNumber]);
  const findTransactions = useCallback(async (refresh?: boolean) => {
    try {
      const data = await RPC.getFinalizedTransactions(refresh ? 0 : transactions.length, TRANSACTION_COUNT, 2);
      if (!Array.isArray(data) || !data.length) {
        if (refresh)
          setTransactions([]);
        setMoreTransactions(false);
        return false;
      }

      const candidateTransactions = data.map((value) => { return { ...value, state: EventResolver.calculateSummaryState(value?.receipt?.events) } });
      setTransactions(refresh ? candidateTransactions : prev => prev.concat(candidateTransactions));
      setMoreTransactions(candidateTransactions.length >= TRANSACTION_COUNT);
      return candidateTransactions.length > 0;
    } catch (exception) {
      AlertBox.open(AlertType.Error, 'Failed to fetch transactions: ' + (exception as Error).message);
      if (refresh)
        setTransactions([]);
      setMoreTransactions(false);
      return false;
    }
  }, [transactions]);
  const findVaults = useCallback(async (refresh?: boolean) => {
    try {
      if (!asset)
        return null;

      let data = await RPC.getBestBridgeInstancesByBalance(new AssetId(asset.id), refresh ? 0 : vaults.length, VAULT_COUNT);
      if (!Array.isArray(data) || !data.length) {
        data = await RPC.getBestBridgeInstancesBySecurity(new AssetId(asset.id), refresh ? 0 : vaults.length, VAULT_COUNT);
      }

      if (!Array.isArray(data) || !data.length) {
        if (refresh)
          setVaults([]);
        setMoreVaults(false);
        return null;
      }

      const showQueue = search.has('queue');
      const result = refresh ? data : data.concat(vaults);
      setVaults(toVaultRows(result, new AssetId(asset.id), showQueue));
      setMoreVaults(data.length >= VAULT_COUNT);
      return result;
    } catch {
      if (refresh)
        setVaults([]);
      setMoreVaults(false);
      return null;
    }
  }, [asset, vaults, search]);
  const seededBlocks = useRef<boolean>(AppData.ssr?.blocks != null);
  const seededTransactions = useRef<boolean>(AppData.ssr?.transactions != null);
  const seededVaults = useRef<boolean>(Array.isArray(AppData.ssr?.vaults));
  useEffectAsync(async () => {
    await AppData.sync();
    switch (tab) {
      case 'blocks': {
        if (seededBlocks.current)
          seededBlocks.current = false;
        else
          await findBlocks(true);
        break;
      }
      case 'transactions': {
        if (seededTransactions.current)
          seededTransactions.current = false;
        else
          await findTransactions(true);
        break;
      }
      case 'vaults': {
        if (asset != null) {
          if (seededVaults.current)
            seededVaults.current = false;
          else
            await findVaults(true);
        }
        break;
      }
      default:
        break;
    }
    setCounter(new Date().getTime());
  }, [tab, asset]);
  const seededBlockchains = useRef<boolean>(Array.isArray(AppData.ssr?.blockchains));
  useEffectAsync(async () => {
    if (seededBlockchains.current) {
      seededBlockchains.current = false;
      return;
    }

    const blockchainData = await RPC.getBlockchains();
    if (Array.isArray(blockchainData))
      setBlockchains(blockchainData.sort((a, b) => new AssetId(a.id).handle.localeCompare(new AssetId(b.id).handle)));   
  }, []);
  useEffect(() => {
    const view = search.get('view');
    setTab(view == 'transactions' || view == 'vaults' ? view : 'blocks');

    const parsed = parseAssetRef(search.get('asset'));
    setAsset((current) => parsed != null ? (parsed.id != (current?.id ?? '') ? parsed : current) : null);
  }, [search]);

  return (
    <Box>
      <RouteSenderDialog open={claimTarget != null} onOpenChange={(open) => { if (!open) setClaimTarget(null); }} asset={asset} bridgeHash={claimTarget || ''} back={search.toString().length > 0 ? '/explorer?' + search.toString() : '/explorer'} />
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '16px 18px' }}>
        <div style={{ width: 44, height: 44, flex: 'none', borderRadius: 14, background: 'var(--lime-dim)', display: 'grid', placeItems: 'center' }}>
          <Icon path={mdiLayersOutline} size={1.2} style={{ color: 'var(--lime)' }}></Icon>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="num" style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Height { UiUtil.toValue(null, blockNumber, false, false) }</h1>
          <div className="tiny dim">live chain state</div>
        </div>
        <span className="badge ok">LIVE</span>
      </div>
      <form action="" onSubmit={(e) => { e.preventDefault(); navigateToSearch(); }}>
        <div className="search on-page" style={{ height: 52, marginTop: 14 }}>
          <Icon path={mdiMagnify} size={1}></Icon>
          <input className="mono" placeholder="Address, hash or block" value={subject} onChange={(e) => setSubject(e.target.value)} readOnly={loading} ref={searchInput} onKeyDown={(e) => {
            if (e.key == 'Enter') {
              e.preventDefault();
              navigateToSearch();
            }
          }}></input>
        </div>
      </form>
      <SegmentedControl.Root className="on-page" value={ tab } radius="full" size="3" my="4" onValueChange={(v) => setSearch({ view: v })}>
        <SegmentedControl.Item value="blocks">Blocks</SegmentedControl.Item>
        <SegmentedControl.Item value="transactions">Transactions</SegmentedControl.Item>
        <SegmentedControl.Item value="vaults">Vaults</SegmentedControl.Item>
      </SegmentedControl.Root>
      <ViewLinks links={ [
        { href: '?view=blocks', label: 'Blocks' },
        { href: '?view=transactions', label: 'Transactions' },
        { href: '?view=vaults', label: 'Vaults' }
      ] } />
      {
        tab == 'blocks' &&
        <InfiniteScroll dataLength={blocks.length} hasMore={moreBlocks} next={findBlocks} loader={<div></div>}>
          {
            blocks.length > 0 ?
            <div className="card rows">
              {
                blocks.map((item, index) =>
                  <Link key={item.blockHash + index + '_block'} to={'/block/' + item.blockNumber} style={{ color: 'inherit', textDecoration: 'none', display: 'block' }}>
                    <div className="tx-row fx-in">
                      <span className="tx-ico"><Icon path={mdiCubeOutline} size={1} style={{ color: index == 0 ? 'var(--lime)' : undefined }}></Icon></span>
                      <div className="tx-main">
                        <div className="tx-title num" style={{ fontWeight: 750, fontSize: 15.5 }}>Block #{ UiUtil.toValue(null, item.blockNumber, false, false) }</div>
                        <div className="tx-meta mono" style={{ fontSize: 11 }}>{ UiUtil.toAddress(item.blockHash) }</div>
                      </div>
                      <div className="tx-time">{ index == 0 ? <span className="badge ok">HEAD</span> : <span className="badge ok">FINALIZED</span> }</div>
                    </div>
                  </Link>
                )
              }
            </div> :
            <div className="card empty">
              <div className="art"><Icon path={mdiCubeOutline} size={1.6}></Icon></div>
              <h4>No blocks yet</h4>
              <p>The chain tip hasn't produced anything yet.</p>
            </div>
          }
        </InfiniteScroll>
      }
      {
        tab == 'transactions' &&
        <InfiniteScroll dataLength={transactions.length} hasMore={moreTransactions} next={findTransactions} loader={<div></div>}>
          {
            transactions.length > 0 ?
            <div className="card rows">
              {
                transactions.map((item, index) =>
                  <TransactionView key={item.transaction.hash + index + '_tx'} variant="row" ownerAddress="" transaction={item.transaction} receipt={item.receipt} state={item.state} explorerMode={true}></TransactionView>
                )
              }
            </div> :
            <div className="card empty">
              <div className="art"><Icon path={mdiArrowUpBoldCircleOutline} size={1.6}></Icon></div>
              <h4>No transactions yet</h4>
              <p>Nothing has moved on this chain.</p>
            </div>
          }
        </InfiniteScroll>
      }
      {
        tab == 'vaults' &&
        <>
          <Box mb="4">
            <Select.Root size="3" value={asset ? asset.id : '!'} onValueChange={(e) => { const next = e.length > 0 && e != '!' ? new AssetId(e) : null; setAsset(next); setSearch(next != null ? { view: 'vaults', asset: next.id } : { view: 'vaults' }); }}>
              <Select.Trigger className="on-page" style={{ width: '100%' }} placeholder="Select network" />
              <Select.Content>
                <Select.Item value="!">Select network</Select.Item>
                {
                  blockchains.map((item) =>
                    <Select.Item value={item.id} key={item.id}>
                      <Flex gap="2" align="center">
                        <AssetImage asset={item} size="1"></AssetImage>
                        <AssetName asset={item} size="3" badge={false}></AssetName>
                      </Flex>
                    </Select.Item>
                  )
                }
              </Select.Content>
            </Select.Root>
          </Box>
          {
            !asset &&
            <div className="card empty">
              <div className="art"><Icon path={mdiWeb} size={1.6}></Icon></div>
              <h4>Select a network</h4>
              <p>Choose an external chain to inspect its bridge vault and minting queue.</p>
            </div>
          }
          {
            asset &&
            <InfiniteScroll dataLength={vaults.length} hasMore={moreVaults} next={findVaults} loader={<div></div>}>
              {
                vaults.map((item, index) =>
                  <div className="card" style={{ marginTop: index > 0 ? 14 : 0 }} key={item.instance.hash + index}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                      <AssetImage asset={item.instance.asset || { chain: asset.chain }} iconSize="28px"></AssetImage>
                      <div style={{ fontWeight: 750, fontSize: 15 }}>Vault { UiUtil.toHash(item.instance.bridge_hash, 4) }</div>
                    </div>
                    <div className="dl">
                      <div className="dl-row">
                        <span className="dl-k">Vault hash</span>
                        <span className="dl-v copyable" onClick={() => {
                          navigator.clipboard.writeText(item.instance.bridge_hash);
                          AlertBox.open(AlertType.Info, 'Vault hash copied!');
                        }}>{ UiUtil.toAddress(item.instance.bridge_hash) }</span>
                      </div>
                      {
                        item.master != null && item.master.addresses &&
                        <div className="dl-row">
                          <span className="dl-k">Vault address</span>
                          <span className="dl-v copyable" onClick={() => {
                            navigator.clipboard.writeText(item.master.addresses[0]);
                            AlertBox.open(AlertType.Info, 'Address copied!');
                          }}>{ UiUtil.toAddress(item.master.addresses[0]) }</span>
                        </div>
                      }
                      <div className="dl-row">
                        <span className="dl-k">Public params</span>
                        <span className="dl-v" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <Tooltip content={'Participants (signers) to involve in each created account but no less than ' + Chain.policy.PARTICIPATION_COMMITTEE[0] + ' and no more than ' + Chain.policy.PARTICIPATION_COMMITTEE[1] + ' per account, txn/account nonces and the redeem fee to be deduced from each outgoing tx to cover cross-chain network fees and to pay to vault attesters and participants'}>
                            <span className="badge flat">{ UiUtil.toCount('signer', item.instance.security_level) }</span>
                          </Tooltip>
                          <span className="badge flat">{ UiUtil.toCount('txn', item.instance.transaction_nonce) }</span>
                          <span className="badge flat">{ UiUtil.toCount(new BigNumber(item.instance.account_nonce).gt(1) ? 'addresse' : 'address', item.instance.account_nonce) }</span>
                          <span className="badge flat">{ UiUtil.toMoney(new AssetId(asset.id), item.instance.fee_rate) } fee</span>
                        </span>
                      </div>
                      <div className="dl-row" style={{ alignItems: 'center' }}>
                        <span className="dl-k">In queue</span>
                        <span className="dl-v" style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button className="chip-quiet sm" onClick={() => {
                            let copy = [...vaults];
                            copy[index].showQueue = !copy[index].showQueue;
                            setVaults(copy);
                          }}>
                            <Icon path={item.showQueue ? mdiEye : mdiEyeOff} size={1}></Icon>{ ' ' + (Array.isArray(item.queue) ? item.queue.length : 0) + ' TRANSACTIONS' }
                          </button>
                        </span>
                      </div>
                      <div className="dl-row">
                        <span className="dl-k">Asset TVL</span>
                        <span className="dl-v" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {
                            item.balances && item.balances.map((next: any) =>
                              <Tooltip key={item.instance.hash + index + next.asset.id} content={next.whitelist ? 'Whitelisted asset' : 'Non-whitelisted asset'}>
                                <span className={'badge ' + (next.whitelist ? 'ok' : 'flat')}>{ UiUtil.toMoney(next.asset, next.supply) }</span>
                              </Tooltip>)
                          }
                          {
                            (!item.balances || !item.balances.length) &&
                            <span className="badge warn">{ UiUtil.toMoney(asset, null) }</span>
                          }
                        </span>
                      </div>
                    </div>
                    <div style={{ marginTop: 16, display: 'flex', gap: 10 }}>
                      <Tooltip content="Claim an address and/or sender address">
                        <Button className="btn-brand btn-block" style={{ width: '50%' }} onClick={() => {
                          if (blockchains.find((x) => x.id == asset.id)?.routing_policy == 'account') {
                            setClaimTarget(item.instance.bridge_hash);
                            return;
                          }

                          try {
                            const transaction = NativeBuilder.route(new AssetId(asset.id), item.instance.bridge_hash);
                            navigate(`/approve?transaction=${encodeURIComponent(transaction)}&back=${encodeURIComponent(location.pathname + location.search)}`);
                          } catch (exception) {
                            AlertBox.open(AlertType.Error, (exception as Error).message);
                          }
                        }}>Receive</Button>
                      </Tooltip>
                      <Tooltip content={(item.sendable ? 'Vault has enough ' : 'Vault doesn\'t have enough ') + UiUtil.toAssetSymbol(asset) + ' to send a transaction'}>
                        <Button className="btn-ghost btn-block" style={{ width: '50%' }} disabled={!item.sendable} onClick={() => {
                          if (item.sendable) {
                            navigate('/approve?compose=send&asset=' + encodeURIComponent(asset.id.toString()) + '&vault=' + encodeURIComponent(item.instance.bridge_hash) + '&back=' + encodeURIComponent(search.toString().length > 0 ? '/explorer?' + search.toString() : '/explorer'));
                          }
                        }}>Send</Button>
                      </Tooltip>
                    </div>
                    {
                      item.showQueue &&
                      <>
                        <div className="dl" style={{ marginTop: 6 }}>
                          {
                            Array.isArray(item.queue) && item.queue.map((tx: any, queueIndex: number) =>
                              <div className="dl-row" key={tx.hash.toString()}>
                                <span className="dl-k">
                                  { blockchainExt != null ? <span className="badge warn">in { (blockchainExt.blocking ? blockchainExt.transactionTime * (queueIndex + 1) + '-' + (blockchainExt.transactionTime * (queueIndex + 1) + 5).toString() : 5 * (queueIndex + 1)) } min</span> : <span className="badge flat">P{UiUtil.toValue(null, queueIndex + 1, false, false)}</span> }
                                </span>
                                <Link className="dl-v mono router-link" style={{ color: 'var(--info)', fontSize: 12 }} to={'/transaction/' + tx.transaction_hash}>{ UiUtil.toAddress(tx.transaction_hash) }</Link>
                              </div>
                            )
                          }
                          {
                            !(Array.isArray(item.queue) && item.queue.length > 0) &&
                            <div className="tiny dim" style={{ padding: '8px 0', textAlign: 'center' }}>Queue is empty — redemptions are processed immediately.</div>
                          }
                        </div>
                        <div className="tiny dim" style={{ textAlign: 'center', marginTop: 10 }}>
                          Max outgoing ETA: <span className="num" style={{ color: blockchainExt ? (blockchainExt.blocking ? 'var(--warn)' : 'var(--lime)') : undefined }}>
                            { blockchainExt ? (blockchainExt.blocking ? (blockchainExt.transactionTime * (2 + item.queue?.length || 0) + '-' + (blockchainExt.transactionTime * (2 + item.queue?.length || 0) + 5)) : (5 * ((item.queue?.length || 0) + 1))) + ' min.' : 'unknown' }
                          </span>
                        </div>
                      </>
                    }
                  </div>
                )
              }
              {
                vaults.length == 0 &&
                <div className="card empty">
                  <div className="art"><Icon path={mdiWeb} size={1.6}></Icon></div>
                  <h4>No vaults found</h4>
                  <p>This network has no active bridge vault yet.</p>
                </div>
              }
            </InfiniteScroll>
          }
        </>
      }
    </Box>
  );
}

export const ssr: SsrPage = {
  async load(_params, query) {
    const blockCount = 64;
    const view = query.get('view') || 'blocks';
    const wantTransactions = view == 'transactions';
    const wantBlocks = view == 'blocks';
    const [tip, transactions, vaults, chains] = await Promise.all([
      tipNumber().catch(() => 0),
      wantTransactions ? Promise.race([RPC.getFinalizedTransactions(0, 16, 2).catch(() => null), new Promise<null>((resolve) => { setTimeout(resolve, 4000); })]) : Promise.resolve(null),
      view == 'vaults' ? loadVaultsForSsr(query).catch(() => null) : Promise.resolve(null),
      view == 'vaults' ? RPC.getBlockchains().catch(() => null) : Promise.resolve(null)
    ]);
    const hashes = wantBlocks && tip > 0 ? await RPC.getBlocks(Math.max(1, tip - blockCount + 1), blockCount).catch(() => null) : null;
    const blocks = Array.isArray(hashes)
      ? hashes.map((hash: string, index: number) => ({ blockNumber: Math.max(1, tip - (blockCount - 1 - index)), blockHash: hash }))
      : null;
    return {
      tip: tip > 0 ? tip : null,
      blocks,
      transactions: wantTransactions && Array.isArray(transactions)
        ? transactions.map((value) => ({ ...value, state: EventResolver.calculateSummaryState(value?.receipt?.events) }))
        : null,
      vaults: vaults?.rows ?? null,
      moreVaults: vaults?.more ?? false,
      blockchains: view == 'vaults' && Array.isArray(chains)
        ? chains.sort((a, b) => new AssetId(a.id).handle.localeCompare(new AssetId(b.id).handle))
        : null
    };
  },
  meta(_params, data, query) {
    const view = query.get('view') || 'blocks';
    let metaAsset: AssetId | null = null;
    const assetParam = query.get('asset');
    if (assetParam != null)
      metaAsset = parseAssetRef(assetParam);
    if (view == 'transactions')
      return useSsrPageMeta({ title: 'Latest Transactions', description: 'Browse the latest confirmed transactions on the Tangent blockchain: status, value, fees and receipt events, updated in real time.', canonical: '/explorer?view=transactions' });

    const tip = data?.tip as number | null | undefined;
    return useSsrPageMeta({
      title: explorerTitle(view, metaAsset),
      description: tip != null
        ? `Explore the Tangent blockchain: search blocks, transactions and addresses. Current chain height is ${tip}.`
        : 'Explore the Tangent blockchain: search blocks, transactions and addresses, and watch new blocks confirm in real time.',
      canonical: '/explorer',
      image: tip != null ? [{ label: 'Latest block', value: tip.toLocaleString('en-US') }] : null
    });
  }
};

function RouteSenderDialog(props: { open: boolean, onOpenChange: (open: boolean) => void, asset: AssetId | null, bridgeHash: string, back?: string }) {
  const navigate = useNavigate();
  const [address, setAddress] = useState('');
  useEffect(() => {
    if (!props.open)
      setAddress('');
  }, [props.open]);
  const error = useMemo((): string | null => {
    if (props.asset == null)
      return 'Select a network';

    const value = address.trim();
    if (value.length == 0 || Signing.decodeAddress(value) != null)
      return `Type in the ${UiUtil.toAssetSymbol(props.asset)} address you send from`;

    return null;
  }, [props.asset, address]);
  const submit = useCallback(() => {
    if (error != null || props.asset == null)
      return;

    try {
      const transaction = NativeBuilder.route(new AssetId(props.asset.id), props.bridgeHash, address);
      props.onOpenChange(false);
      navigate(toApprovePath(transaction, props.back));
    } catch (exception) {
      AlertBox.open(AlertType.Error, (exception as Error).message);
    }
  }, [error, props, address, navigate]);
  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Content className="sheet-content" maxWidth="480px">
        <Dialog.Title style={{ fontWeight: 750, fontSize: 16, color: 'var(--text)', margin: 0 }}>Add sender address</Dialog.Title>
        <p className="small" style={{ color: 'var(--text-2)', lineHeight: 1.55, marginTop: 12 }}>Register the <Text weight="bold" style={{ color: 'var(--text)' }}>{ props.asset != null ? UiUtil.toAssetSymbol(props.asset) : '' }</Text> address you will send from. Deposits from anyone else are ignored.</p>
        <div className="field" style={{ marginTop: 16 }}>
          <span className="field-label">{ props.asset?.chain || '' } sender address</span>
          <TextField.Root className="mono" size="3" placeholder={`${props.asset?.chain || ''} sender address`} type="text" value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        {
          error != null && address.trim().length > 0 &&
          <div className="callout err" style={{ marginTop: 10 }}>
            <span>{ error }</span>
          </div>
        }
        <Flex direction="column" gap="2" mt="5">
          <Button className="btn-brand btn-block" size="4" disabled={error != null} onClick={submit}>Approve action</Button>
        </Flex>
        <p className="tiny" style={{ textAlign: 'center', marginTop: 12, color: 'var(--text-3)' }}>Next: review and submit · free of charge</p>
      </Dialog.Content>
    </Dialog.Root>
  );
}
