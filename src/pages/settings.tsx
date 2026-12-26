import { mdiChevronDown, mdiChevronRight, mdiCookieOutline, mdiDeleteOutline, mdiDownload, mdiInformationOutline, mdiLockOutline, mdiPlus, mdiRefresh, mdiScaleBalance, mdiWeatherNight, mdiWeatherSunny } from "@mdi/js";
import { AlertDialog, Box, Button, DropdownMenu, Flex, Switch, TextField, Tooltip } from "@radix-ui/themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertBox, AlertType } from "../components/alert";
import { AppData, AppPermission, ConnectionState, usePageTitle, useSsrPageMeta, type SsrPage } from "../core/app";
import { ByteUtil, Signing } from "tangentsdk/algorithm";
import { RPC } from "tangentsdk/rpc";
import { UiUtil } from "tangentsdk/ui";
import { useNavigate } from "react-router";
import { useEffectAsync } from "../core/react";
import Icon from "../components/icon";
import License from "../components/license";
import WalletHead from "../components/wallet-head";
import AddressAvatar from "../components/avatar";

export default function SettingsPage() {
  const address = AppData.getWalletAddress();
  const navigate = useNavigate();
  const [counter, setCounter] = useState(0);
  const [walletAddresses, setWalletAddresses] = useState<(string | null)[]>([]);
  const [validatorAddress, setValidatorAddress] = useState(AppData.props.validator || '');
  const [exchangeAddress, setExchangeAddress] = useState(AppData.props.exchange || '');
  const [loadingProps, setLoadingProps] = useState(false);
  const [secretExport, setSecretExport] = useState<'wallet' | 'mnemonic' | 'secretkey' | null>(null);
  const shownSecretExport = useRef(secretExport);
  if (secretExport != null) shownSecretExport.current = secretExport;
  usePageTitle('App Settings');
  const networkInfo = useMemo<ConnectionState>(() => {
    return AppData.server || {
      traffic: 0,
      messages: 0,
      time: null,
      active: false
    };
  }, [counter]);
  const setValidatorServer = useCallback(async (address: string) => {
    if (loadingProps)
      return false;

    setLoadingProps(true);
    try {
      const target = address || null;
      if (target != null)
        new URL('tcp://' + target);
      
      AppData.setValidator(target);
      if (target != null) {
        await RPC.disconnectSocket();
        AppData.reconfigure(null, AppPermission.ReadOnly);
        if (await AppData.sync(true)) {
          AlertBox.open(AlertType.Info, 'Using ' + target + ' as validator server');
        } else {
          AlertBox.open(AlertType.Warning, 'Validator server connection failed');
        }
      } else {
        AlertBox.open(AlertType.Warning, 'Custom validator server disabled');
      }
    } catch {
      AlertBox.open(AlertType.Error, 'Server must be in a hostname:port format');
    }

    setLoadingProps(false);
    return true;
  }, [loadingProps]);
  const setExchangeServer = useCallback(async (address: string) => {
    if (loadingProps)
      return false;

    setLoadingProps(true);
    try {
      const target = address || null;
      if (target != null)
        new URL('tcp://' + target.replace(/^https?:\/\//, ''));
      
      AppData.setExchange(target);
      if (target != null) {
        AppData.reconfigure(null, AppPermission.ReadOnly);
        AlertBox.open(AlertType.Info, 'Using ' + target + ' as exchange server');
      } else {
        AlertBox.open(AlertType.Warning, 'Custom exchange server disabled');
      }
    } catch {
      AlertBox.open(AlertType.Error, 'Server must be in a hostname:port format');
    }

    setLoadingProps(false);
    return true;
  }, [loadingProps]);
  const exportWallet = useCallback(async (type: 'wallet' | 'mnemonic' | 'secretkey' | 'publickey' | 'address') => {
    if (!AppData.isWalletReady() && type != 'address') {
      navigate(`/approve?to=${encodeURIComponent('/settings')}`);
      return;
    }
    switch (type) {
      case 'wallet': {
        const mnemonic = AppData.getWalletMnemonic();
        const secretKey = AppData.getWalletSecretKey();
        const publicKey = AppData.getWalletPublicKey();
        const publicKeyHash = AppData.getWalletPublicKeyHash();
        const address = AppData.getWalletAddress();
        if ((!mnemonic && !secretKey) || !publicKey || !publicKeyHash || !address) {
          AlertBox.open(AlertType.Error, 'Walled has no recovery phase or no private key');
          break;
        }

        AppData.saveFile('wallet.json', 'application/json', JSON.stringify({
          mnemonic: mnemonic != null && Array.isArray(mnemonic) ? mnemonic.join(' ') : undefined,
          secret_key: secretKey != null ? Signing.encodeSecretKey(secretKey) || undefined : undefined,
          public_key: publicKey != null ? Signing.encodePublicKey(publicKey) || undefined : undefined,
          public_key_hash: publicKeyHash != null ? ByteUtil.uint8ArrayToHexString(publicKeyHash.data) || undefined : undefined,
          address: address
        }, null, 2));
        break;
      }
      case 'mnemonic': {
        const mnemonic = AppData.getWalletMnemonic();
        if (!mnemonic) {
          AlertBox.open(AlertType.Error, 'Wallet has no recovery phrase');
          break;
        }

        navigator.clipboard.writeText(mnemonic.join(' '));
        AlertBox.open(AlertType.Info, 'Recovery phrase copied!');
        break;
      }
      case 'secretkey': {
        const secretKey = AppData.getWalletSecretKey();
        const encodedSecretKey = secretKey ? Signing.encodeSecretKey(secretKey) : null;
        if (!encodedSecretKey) {
          AlertBox.open(AlertType.Error, 'Wallet has no private key');
          break;
        }

        navigator.clipboard.writeText(encodedSecretKey);
        AlertBox.open(AlertType.Info, 'Private key copied!');
        break;
      }
      case 'publickey': {
        const publicKey = AppData.getWalletPublicKey();
        const encodedPublicKey = publicKey ? Signing.encodePublicKey(publicKey) : null;
        if (!encodedPublicKey) {
          AlertBox.open(AlertType.Error, 'Wallet has no public key');
          break;
        }

        navigator.clipboard.writeText(encodedPublicKey);
        AlertBox.open(AlertType.Info, 'Public key copied!');
        break;
      }
      case 'address': {
        const address = AppData.getWalletAddress();
        if (!address) {
          AlertBox.open(AlertType.Error, 'Wallet has no address');
          break;
        }

        navigator.clipboard.writeText(address);
        AlertBox.open(AlertType.Info, 'Address copied!');
        break;
      }
    }
  }, []);
  const resetNetwork = useCallback(async () => {
    if (loadingProps)
      return false;

    setLoadingProps(true);
    await RPC.disconnectSocket();
    AppData.reconfigure(null, AppPermission.Reset);
    if (await AppData.sync(true)) {
      AlertBox.open(AlertType.Info, 'Network reset: connection re-acquired');
      setValidatorAddress(AppData.props.validator || '');
      setExchangeAddress(AppData.props.exchange || '');;
      AppData.save();
    } else {
      AlertBox.open(AlertType.Warning, 'Connection failed');
    }  
    setLoadingProps(false);
    return true;
  }, [loadingProps]);
  const switchWallet = useCallback(async (index: number) => {
    const status = await AppData.switchWallet(index);
    if (status) {
      setWalletAddresses(await AppData.getWalletAddresses());
      AlertBox.open(AlertType.Info, 'Switched to wallet ' + (AppData.getWalletAddress() || (index + 1).toString()));
    } else {
      AlertBox.open(AlertType.Error, 'Failed to switch to wallet ' + (index + 1).toString());
    }
  }, []);
  const destroyWallet = useCallback(async (fully: boolean) => {
    const result = await AppData.destroyWallet(fully);
    if (!result) {
      AlertBox.open(AlertType.Error, 'Failed to wipe the wallet');
    } else if (result == 'wipe') {
      navigate('/');
    } else if (result) {
      AlertBox.open(AlertType.Info, 'Active wallet wiped!');
      setWalletAddresses(await AppData.getWalletAddresses());
    }
  }, []);
  const setCookiesDisabled = useCallback((disabled: boolean) => {
    AppData.setCookiesDisabled(disabled);
    if (!disabled)
      void import('../core/exchange').then((m) => m.Exchange.restoreCookie()).catch(() => { });
  }, []);
  useEffectAsync(async () => {
    setWalletAddresses(await AppData.getWalletAddresses());
  }, []);
  useEffect(() => {
    const timeout = setInterval(() => setCounter(new Date().getTime()), 3000);
    return () => clearInterval(timeout);
  }, []);

  return (
    <Box>
      <WalletHead address={address} self={true} search="explorer" />
      <div className="card" style={{ padding: '6px 18px' }}>
        {
          AppData.isWalletReady() ? (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <button className="srow">
                  <span className="ic"><Icon path={mdiPlus} size={0.95}></Icon></span>
                  <span className="t"><b>Add another wallet</b><span>{ UiUtil.toAddress(address || undefined, 6) }</span></span>
                  <span className="go"><Icon path={mdiChevronDown} size={0.8}></Icon></span>
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content>
                {
                  walletAddresses.map((item, index) =>
                    <DropdownMenu.Item key={item || '' + '_select'} disabled={item != null && item == address} onClick={() => item != address && switchWallet(index)}>
                      <AddressAvatar address={item || ''} size="1" style={{ width: '16px', height: '16px' }}></AddressAvatar> Use { UiUtil.toAddress(item || undefined, 6) }
                    </DropdownMenu.Item>
                  )
                }
                <DropdownMenu.Separator></DropdownMenu.Separator>
                <DropdownMenu.Item onClick={() => navigate(`/approve?add=1&to=${encodeURIComponent('/settings')}`)}>Add wallet</DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          ) : (
            <button className="srow" onClick={() => navigate(`/approve${AppData.isWalletExists() ? '?to=' + encodeURIComponent('/settings') : ''}`)}>
              <span className="ic"><Icon path={mdiPlus} size={0.95}></Icon></span>
              <span className="t"><b>{ AppData.isWalletExists() ? 'Add another wallet' : 'Add a wallet' }</b><span>{ AppData.isWalletExists() ? 'Unlock to switch or add wallets' : 'Create or import to get started' }</span></span>
              <span className="go"><Icon path={mdiChevronRight} size={0.8}></Icon></span>
            </button>
          )
        }
        <DropdownMenu.Root>
          <DropdownMenu.Trigger disabled={!AppData.isWalletExists()}>
            <button className="srow">
              <span className="ic"><Icon path={mdiDownload} size={0.95}></Icon></span>
              <span className="t"><b>Backup wallet</b><span>Wallet file or recovery phrase</span></span>
              <span className="go"><Icon path={mdiChevronRight} size={0.8}></Icon></span>
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content>
            <DropdownMenu.Item onClick={() => setSecretExport('wallet')}><span style={{ display: 'contents', width: '100%' }}>Download wallet file<span className="tiny dim" style={{ marginLeft: 'auto' }}>.json</span></span></DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => setSecretExport('mnemonic')}>Reveal recovery phrase</DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => setSecretExport('secretkey')}>Copy private key</DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => exportWallet('publickey')}>Copy public key</DropdownMenu.Item>
            <DropdownMenu.Separator></DropdownMenu.Separator>
            <DropdownMenu.Item onClick={() => exportWallet('address')}>Copy public address</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
        <button className="srow" disabled={!AppData.isWalletExists() || !AppData.isWalletReady()} onClick={() => {
          AppData.clearWallet();
          AlertBox.open(AlertType.Info, 'Wallet locked — signing requires your password again');
        }}>
          <span className="ic"><Icon path={mdiLockOutline} size={0.95}></Icon></span>
          <span className="t"><b>Lock wallet</b><span>Keep balances visible, require password to sign</span></span>
          <span className="go"><Icon path={mdiChevronRight} size={0.8}></Icon></span>
        </button>
        <AlertDialog.Root open={secretExport != null} onOpenChange={(open) => { if (!open) { setSecretExport(null); } }}>
          <AlertDialog.Content maxWidth="450px">
            <AlertDialog.Title>{ shownSecretExport.current == 'wallet' ? 'Download wallet file?' : shownSecretExport.current == 'mnemonic' ? 'Reveal recovery phrase?' : 'Copy private key?' }</AlertDialog.Title>
            <AlertDialog.Description size="2">
              { shownSecretExport.current == 'wallet'
                ? 'The downloaded file contains the recovery phrase and the private key — anyone who gets this file controls your funds. Store it somewhere safe and never share it.'
                : shownSecretExport.current == 'mnemonic'
                ? 'The recovery phrase gives full control over your funds to anyone who sees it, and other apps can read the clipboard. Copy it only where no one can watch or store it.'
                : 'The private key can sign transfers from your account on its own, and other apps can read the clipboard. Copy it only if you know exactly why you need it.' }
            </AlertDialog.Description>
            <Flex gap="3" mt="4" justify="end">
              <AlertDialog.Cancel>
                <Button variant="soft" color="gray">Cancel</Button>
              </AlertDialog.Cancel>
              <AlertDialog.Action>
                <Button variant="solid" color="red" onClick={() => secretExport != null && exportWallet(secretExport)}>
                  { shownSecretExport.current == 'wallet' ? 'Download file' : shownSecretExport.current == 'mnemonic' ? 'Copy phrase' : 'Copy private key' }
                </Button>
              </AlertDialog.Action>
            </Flex>
          </AlertDialog.Content>
        </AlertDialog.Root>
        <AlertDialog.Root>
          <AlertDialog.Trigger disabled={!AppData.isWalletExists()}>
            <button className="srow danger">
              <span className="ic"><Icon path={mdiDeleteOutline} size={0.95}></Icon></span>
              <span className="t"><b>Destroy wallet</b><span>Erase keys from this device only</span></span>
              <span className="go"><Icon path={mdiChevronRight} size={0.8}></Icon></span>
            </button>
          </AlertDialog.Trigger>
          <AlertDialog.Content maxWidth="450px">
            <AlertDialog.Title>Destroy this wallet?</AlertDialog.Title>
            <AlertDialog.Description size="2">
              Erases the encrypted keys on this device. On-chain funds at <span className="mono">{ UiUtil.toAddress(address || undefined, 6) }</span> are untouched — recover them anywhere with your phrase.
            </AlertDialog.Description>
            <Flex gap="3" mt="4" justify="end">
              <AlertDialog.Cancel>
                <Button variant="soft" color="gray">Keep wallet</Button>
              </AlertDialog.Cancel>
              {
                walletAddresses.length > 1 &&
                <>
                  <AlertDialog.Action>
                    <Button variant="soft" color="yellow" onClick={() => destroyWallet(false)}>Wipe wallet</Button>
                  </AlertDialog.Action>
                  <AlertDialog.Action>
                    <Button variant="solid" color="red" onClick={() => destroyWallet(true)}>Wipe all</Button>
                  </AlertDialog.Action>
                </>
              }
              {
                walletAddresses.length <= 1 &&
                <AlertDialog.Action>
                  <Button variant="solid" color="red" onClick={() => destroyWallet(true)}>Destroy</Button>
                </AlertDialog.Action>
              }
            </Flex>
          </AlertDialog.Content>
        </AlertDialog.Root>
      </div>
      <div className="card" style={{ padding: '6px 18px' }}>
        <div className="srow" style={{ cursor: 'pointer' }} onClick={(e) => { if ((e.target as HTMLElement).closest('button[role="switch"]') != null) return; AppData.setAppearance(AppData.props.appearance != 'light' ? 'light' : 'dark'); }}>
          <span className="ic"><Icon path={AppData.props.appearance == 'light' ? mdiWeatherSunny : mdiWeatherNight} size={0.95}></Icon></span>
          <span className="t"><b>Color scheme</b><span>{ AppData.props.appearance == 'light' ? 'Light theme for bright rooms' : 'Dark theme for unlit rooms' }</span></span>
          <Switch size="2" checked={ AppData.props.appearance == 'light' } onCheckedChange={(v) => AppData.setAppearance(v ? 'light' : 'dark')} aria-label={AppData.props.appearance == 'light' ? 'Light theme' : 'Dark theme'} />
        </div>
        <div className="srow" style={{ cursor: 'pointer' }} onClick={(e) => { if ((e.target as HTMLElement).closest('button[role="switch"]') != null) return; setCookiesDisabled(!AppData.props.disableCookies); }}>
          <span className="ic"><Icon path={mdiCookieOutline} size={0.95}></Icon></span>
          <span className="t"><b>Disable cookies</b><span>Clears stored cookies; nothing is stored while enabled</span></span>
          <Switch size="2" checked={ AppData.props.disableCookies } onCheckedChange={(v) => setCookiesDisabled(v)} aria-label="Disable cookies" />
        </div>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button className="srow">
              <span className="ic"><Icon path={mdiRefresh} size={0.95}></Icon></span>
              <span className="t"><b>Other options</b><span>Updates · restart · reset settings</span></span>
              <span className="go"><Icon path={mdiChevronRight} size={0.8}></Icon></span>
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content>
            <DropdownMenu.Item onClick={() => location.reload()}>Restart client</DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => resetNetwork()}>Reset network</DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => {
              RPC.clearCache();
              AlertBox.open(AlertType.Info, 'Application cache erased');
            }}>Clear cache</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button className="srow">
              <span className="ic"><Icon path={mdiScaleBalance} size={0.95}></Icon></span>
              <span className="t"><b>Legal & documentation</b><span>Terms · privacy · guides</span></span>
              <span className="go"><Icon path={mdiChevronRight} size={0.8}></Icon></span>
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content>
            <DropdownMenu.Item onClick={() => navigate('/terms-of-use')}>Terms of use</DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => navigate('/privacy-policy')}>Privacy policy</DropdownMenu.Item>
            <DropdownMenu.Separator></DropdownMenu.Separator>
            <DropdownMenu.Item onClick={() => window.open('https://tangent.cash/docs', '_blank')}>Documentation<span className="tiny dim" style={{ marginLeft: 'auto' }}>tangent.cash/docs</span></DropdownMenu.Item>
            <DropdownMenu.Item onClick={() => window.open('https://github.com/tangentcash', '_blank')}>Source code<span className="tiny dim" style={{ marginLeft: 'auto' }}>github.com/tangentcash</span></DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
        <div className="srow" style={{ cursor: 'default' }}>
          <span className="ic"><Icon path={mdiInformationOutline} size={0.95}></Icon></span>
          <span className="t"><b>Version</b><span>MIT licensed · open source</span></span>
          <span className="badge flat mono" style={{ marginLeft: 'auto' }}>MIT</span>
        </div>
      </div>
      <div className="card">
        <div className="f-row">
          <span className="f-name">Validator RPC</span>
          <span className="f-desc">blocks · accounts · mempool</span>
        </div>
        <div className="f-input">
          <Tooltip content="Specify the address of Validator RPC server: read/write on-chain data">
            <TextField.Root className="mono" style={{ flex: 1 }} size="3" placeholder="hostname:port" type="text" value={validatorAddress} onChange={(e) => setValidatorAddress(e.target.value.trim())} />
          </Tooltip>
        </div>
        <div className="f-row" style={{ marginTop: 22 }}>
          <span className="f-name">Exchange RPC</span>
          <span className="f-desc">markets &amp; trading · DEX tab only</span>
        </div>
        <div className="f-input">
          <Tooltip content="Specify the address of Exchange RPC server: read-only DEX data">
            <TextField.Root className="mono" style={{ flex: 1 }} size="3" placeholder="hostname:port" type="text" value={exchangeAddress} onChange={(e) => setExchangeAddress(e.target.value.trim())} />
          </Tooltip>
        </div>
        <Button className="btn-brand btn-block" style={{ marginTop: 20 }} loading={loadingProps} onClick={async () => {
          if (await setValidatorServer(validatorAddress))
            await setExchangeServer(exchangeAddress);
        }}>Save RPC settings</Button>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14 }}>
          <span className={'badge ' + (networkInfo.active ? 'ok' : 'err')}>{ networkInfo.active ? 'ONLINE' : 'OFFLINE' }</span>
          <span className="badge flat num">↓↑ { UiUtil.toCount('byte', networkInfo.traffic) }</span>
          <button className="chip-quiet" style={{ marginLeft: 'auto' }} onClick={() => resetNetwork()}>Reset</button>
        </div>
      </div>
      <License style={{ marginTop: 40 }} size={32}></License>
    </Box>
  );
}

export const ssr: SsrPage = {
  meta() {
    return useSsrPageMeta({ title: 'App Settings', description: 'Tangent application settings.', robots: 'noindex,nofollow', canonical: null });
  }
};
