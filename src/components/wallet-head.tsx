import { Dialog, Select, Text } from "@radix-ui/themes";
import { mdiAccountEyeOutline, mdiCheckBold, mdiChevronDown, mdiContentCopy, mdiEyeOutline, mdiImport, mdiLock, mdiLockOpen, mdiMagnify, mdiPlus } from "@mdi/js";
import { useCallback, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { AppData } from "../core/app";
import { AppStorage, StorageField } from "../core/storage";
import { AlertBox, AlertType } from "./alert";
import { RPC } from "tangentsdk/rpc";
import { Signing } from "tangentsdk/algorithm";
import { UiUtil } from "tangentsdk/ui";
import { useEffectAsync } from "../core/react";
import AddressAvatar from "./avatar";
import Icon from "./icon";

function SearchField(props: { search: 'explorer' | 'market', onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const navigateToSearch = useCallback(async () => {
    if (searchLoading || query.trim().length == 0)
      return;

    if (props.search == 'market') {
      const target = query.trim();
      if (!Signing.verifyAddress(target))
        return;

      props.onClose();
      navigate('/?account=' + encodeURIComponent(target) + '&view=wallet');
      return;
    }

    setSearchLoading(true);
    const jump = (target: string) => {
      setSearchLoading(false);
      props.onClose();
      navigate(target);
    };
    const input = query.trim();
    const value = input.toLowerCase();
    const publicKeyHash = Signing.decodeAddress(value);
    if (publicKeyHash != null && publicKeyHash.data.length == 20)
      return jump('/account/' + value);

    if (/^\d+$/.test(value))
      return jump('/block/' + value);

    try {
      const block = await RPC.getBlockByHash(value);
      if (block != null)
        return jump('/block/' + value);
    } catch { }

    jump('/transaction/' + input);
  }, [query, searchLoading, props.search]);
  const searchPlaceholder = props.search == 'market' ? 'Address' : 'Address, hash or block';
  return (
    <form action="" onSubmit={(e) => { e.preventDefault(); navigateToSearch(); }}>
      <div className="search on-page" style={{ height: 44 }}>
        <Icon path={mdiMagnify} size={0.85}></Icon>
        <input className="mono" placeholder={searchPlaceholder} value={query} onChange={(e) => setQuery(e.target.value)} readOnly={searchLoading} ref={searchInput} autoFocus onKeyDown={(e) => { if (e.key == 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); navigateToSearch(); } }} />
      </div>
      {
        props.search == 'market' && query.trim().length > 0 && !Signing.verifyAddress(query.trim()) &&
        <div className="tiny" style={{ marginTop: 6, color: 'var(--down)' }}>Not a valid account address</div>
      }
    </form>
  );
}
export function WalletHead(props: { address?: string | null, self: boolean, search: 'explorer' | 'market', onVerifiedChange?: (value: boolean) => void, equity?: { assets: string[][], current: string, onSelect: (symbol: string) => void }, hideExplorer?: boolean, children?: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [walletAddresses, setWalletAddresses] = useState<(string | null)[]>([]);
  const [verified, setVerified] = useState<boolean>(() => AppStorage.get(StorageField.VerifiedAssetsOnly) === true);
  const address = props.address ?? null;
  const watchOnly = props.self && !AppData.hasWalletSecretKey();
  const locked = props.self && AppData.isWalletExists() && !AppData.isWalletReady();
  const equityAssets = props.equity?.assets ?? [];
  const displayAssetName = useMemo(() => {
    const entry = equityAssets.find(([symbol]) => symbol == props.equity?.current);
    return entry ? entry[1] + ' (' + entry[0] + ')' : (props.equity?.current || 'Unknown');
  }, [equityAssets, props.equity?.current]);
  useEffectAsync(async () => {
    setWalletAddresses(await AppData.getWalletAddresses());
  }, [open]);
  const switchWallet = useCallback(async (index: number) => {
    setOpen(false);
    if (await AppData.switchWallet(index))
      AlertBox.open(AlertType.Info, 'Switched to wallet ' + (AppData.getWalletAddress() || (index + 1).toString()));
    else
      AlertBox.open(AlertType.Error, 'Failed to switch to wallet ' + (index + 1).toString());
  }, []);

  return (
    <div className="page-head">
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger>
          <button className="acct-chip" style={{ border: 0 }}>
            <span className={'avatar' + (watchOnly || !props.self ? ' watch' : '')}>
              { address != null && address.length > 0 ? <AddressAvatar address={address} size="1" style={{ width: '100%', height: '100%' }}></AddressAvatar> : <Icon path={props.self ? mdiPlus : mdiEyeOutline} size={0.75}></Icon> }
            </span>
            <span className="mono">{ address != null && address.length > 0 ? UiUtil.toAddress(address, 6) : 'Set up wallet' }</span>
            { locked && <span className="lock">LOCKED</span> }
            <Icon path={mdiChevronDown} size={0.7} style={{ color: 'var(--text-2)' }}></Icon>
          </button>
        </Dialog.Trigger>
        <Dialog.Content className="sheet-content" maxWidth="450px">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, padding: '0 4px' }}>
            <Dialog.Title style={{ fontWeight: 750, fontSize: 16, color: 'var(--text)', margin: 0 }}>{ props.self ? 'Your wallet' : 'Account' }</Dialog.Title>
            <span className="token-select dot" style={{ height: 32, fontSize: 12 }} title="Current network">
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--lime-solid)' }}></span>
              { (String(AppStorage.get(StorageField.Network) || AppData.defaultNetwork()) || '').replace(/^\w/, (c) => c.toUpperCase()) }
            </span>
          </div>
          <SearchField search={props.search} onClose={() => setOpen(false)} />
          {
            props.self &&
            <>
              <div style={{ height: 1, background: 'var(--line)', margin: '14px 8px' }}></div>
              {
                walletAddresses.map((item, index) =>
                  <button key={item || 'add-' + index} onClick={() => switchWallet(index)} className={ 'acct-row' + (item != null && item == AppData.getWalletAddress() ? ' sel' : '') }>
                    <span className="ava">
                      { item != null ? <AddressAvatar address={item} size="1" style={{ width: '100%', height: '100%' }}></AddressAvatar> : <Icon path={mdiPlus} size={0.75}></Icon> }
                    </span>
                    <span className="bd">
                      <span className="mono nm">
                        { item ? UiUtil.toAddress(item, 6) : 'Add account' }
                      </span>
                      <span className="tiny dim sb">
                        { item == null ? 'next unused key' : (item == AppData.getWalletAddress() ? (AppData.hasWalletSecretKey() ? 'full control · current' : 'watch control · current') : 'switch account · full control') }
                      </span>
                    </span>
                    { item != null && item == AppData.getWalletAddress() && <Icon path={mdiCheckBold} size={0.8} style={{ color: 'var(--lime)', flex: 'none' }}></Icon> }
                  </button>
                )
              }
              <button onClick={() => {
                setOpen(false);
                if (AppData.isWalletReady()) {
                  AppData.clearWallet();
                } else {
                  navigate(`/approve?to=${encodeURIComponent(location.pathname + location.search)}`);
                }
              }} className="sheet-action">
                <span className="sa-ico"><Icon path={AppData.isWalletReady() ? mdiLock : mdiLockOpen} size={0.78}></Icon></span>
                <span style={{ fontWeight: 650, fontSize: 14 }}>{ AppData.isWalletReady() ? 'Lock wallet account' : AppData.isWalletExists() ? 'Unlock wallet account' : 'Create or import a wallet' }</span>
                <span className="tiny dim" style={{ marginLeft: 'auto' }}>{ AppData.isWalletReady() ? 'remove key from this device' : AppData.isWalletExists() ? 'restore from this device' : 'keys stay on this device' }</span>
              </button>
            </>
          }
          {
            props.onVerifiedChange != null &&
            <button onClick={() => {
              const value = !verified;
              AppStorage.set(StorageField.VerifiedAssetsOnly, value);
              setVerified(value);
              props.onVerifiedChange?.(value);
            }} className="sheet-action">
              <span className="sa-ico"><Icon path={verified ? mdiAccountEyeOutline : mdiCheckBold} size={0.78}></Icon></span>
              <span style={{ fontWeight: 650, fontSize: 14 }}>{ verified ? 'Show unverified assets' : 'Show verified assets' }</span>
            </button>
          }
          {
            (AppData.isWalletExists() || (address != null && address.length > 0)) &&
            <button onClick={() => {
              if (address == null || address.length == 0)
                return;
              navigator.clipboard.writeText(address);
              AlertBox.open(AlertType.Info, (props.self ? 'Your ' : '') + address + ' address copied!');
            }} className="sheet-action" disabled={address == null || address.length == 0}>
              <span className="sa-ico"><Icon path={mdiContentCopy} size={0.78}></Icon></span>
              <span style={{ fontWeight: 650, fontSize: 14 }}>Copy { props.self ? 'my ' : ''}address</span>
            </button>
          }
          {
            !props.self && address != null && address.length > 0 &&
            <button onClick={() => { setOpen(false); navigate(`/approve?import=${encodeURIComponent(address)}&add=1`); }} className="sheet-action">
              <span className="sa-ico"><Icon path={mdiImport} size={0.78}></Icon></span>
              <span style={{ fontWeight: 650, fontSize: 14 }}>Import or watch account</span>
            </button>
          }
          {
            !props.self &&
            <div className="tiny dim" style={{ textAlign: 'center', marginTop: 10, padding: '0 8px' }}>Not your wallet? Import it as watch-only to track it here.</div>
          }
          {
            props.equity != null &&
            <div style={{ borderTop: '1px solid var(--line)', marginTop: 16, paddingTop: 14 }}>
              <div className="menu-cap" style={{ padding: '0 0 8px' }}>Display asset</div>
              <Select.Root value={props.equity.current} onValueChange={props.equity.onSelect} size="3">
                <Select.Trigger style={{ width: '100%' }} placeholder="Unknown">{ displayAssetName }</Select.Trigger>
                <Select.Content position="popper" side="bottom">
                  <Select.Group>
                    <Select.Label>Display currency</Select.Label>
                    { equityAssets.map(([symbol, name]) => <Select.Item key={symbol} value={symbol}>{ name }<Text size="1" color="gray" style={{ marginLeft: 6 }}>{ symbol }</Text></Select.Item>) }
                  </Select.Group>
                </Select.Content>
              </Select.Root>
            </div>
          }
        </Dialog.Content>
      </Dialog.Root>
      {
        !props.hideExplorer &&
        <button className="icon-btn on-page" title="Search blockchain" onClick={() => navigate('/explorer')}><Icon path={mdiMagnify} size={1}></Icon></button>
      }
      { props.children }
    </div>
  );
}
export default WalletHead;
