import { Button, IconButton, Select, TextField } from "@radix-ui/themes";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { mdiAlertCircleOutline, mdiFileDocumentOutline } from "@mdi/js";
import { AlertBox, AlertType } from "./alert";
import { useNavigate, useSearchParams } from "react-router";
import { SafeStorage } from "../core/storage";
import { ByteUtil, Chain, Pubkeyhash, Signing } from "tangentsdk/algorithm";
import { NetworkType, WalletType } from "tangentsdk/rpc";
import { AppData } from "../core/app";
import { UiUtil } from "tangentsdk/ui";
import AddressAvatar from "./avatar";
import Icon from "./icon";

const PASSWORD_SIZE = 6;

function detectWalletType(candidate: string, networkType: NetworkType): WalletType | null {
  Chain.props = Chain[networkType];
  const trimmed = candidate.trim();
  if (trimmed.length == 0)
    return null;

  if (Signing.decodeSecretKey(trimmed) != null)
    return WalletType.SecretKey;
  if (Signing.decodePublicKey(trimmed) != null)
    return WalletType.PublicKey;
  const address = Signing.decodeAddress(trimmed);
  if (address != null && address.data.length == 20)
    return WalletType.Address;
  const words = trimmed.split(/ +/).filter((v) => v.length > 0);
  if (words.length >= 24 && words.slice(0, 24).every((word) => Signing.verifyMnemonicWord(word)) && Signing.verifyMnemonic(words.slice(0, 24).join(' ')))
    return WalletType.Mnemonic;
  return null;
}
function importErrorOf(candidate: string, networkType: NetworkType): string | null {
  const trimmed = candidate.trim();
  if (trimmed.length == 0)
    return null;

  if (detectWalletType(candidate, networkType) != null)
    return null;

  const words = trimmed.split(/[\s$]/).filter((v) => v.length > 0 && v.match(/[a-z]+/) != null).map((v) => v.trim());
  if (words.length >= 2) {
    const missing = 24 - words.length;
    if (missing > 0)
      return `Input ${missing} more word${missing > 1 ? 's' : ''}`;
    if (missing < 0)
      return `Remove ${-missing} word${missing < -1 ? 's' : ''}`;
    const bad = words.find((word) => !Signing.verifyMnemonicWord(word));
    if (bad != null)
      return `“${bad}” is not a recovery word`;
    return 'Not a recovery phrase';
  }

  if (trimmed.startsWith(Chain[networkType].SECKEY_PREFIX))
    return 'Not a private key';
  if (trimmed.startsWith(Chain[networkType].PUBKEY_PREFIX))
    return 'Not a valid public key';
  if (trimmed.startsWith(Chain[networkType].ADDRESS_PREFIX))
    return 'Not a valid address';
  return 'Not a recovery phrase, key or address';
}

export default function WalletGate(): ReactNode {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [passphrase, setPassphrase] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [candidate, setCandidate] = useState((params.get('import') || '').replace(/_/g, ' '));
  const [status, setStatus] = useState<'restore' | 'reset' | 'import'>(() => (params.get('import') || '').length > 0 || params.has('add') ? 'import' : AppData.isWalletExists() ? 'restore' : 'reset');
  const [networkType, setNetworkType] = useState<NetworkType>(AppData.savedNetwork() || AppData.defaultNetwork());
  const options = useMemo(() => ({
    add: params.has('add'),
    to: (() => {
      try {
        const to = decodeURIComponent(params.get('to') || '');
        return to.length > 0 && to.startsWith('/') ? to : null;
      } catch {
        return null;
      }
    })()
  }), [params]);
  const unlockButton = useRef<HTMLButtonElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const importCandidate = useRef<HTMLInputElement>(null);
  const importPassword = useRef<HTMLInputElement>(null);
  const hadWallet = useRef(AppData.isWalletExists());
  const importType = useMemo(() => detectWalletType(candidate, networkType), [candidate, networkType]);
  const importError = useMemo(() => importErrorOf(candidate, networkType), [candidate, networkType]);
  const reportError = useCallback(() => {
    setError(true);
    setPassphrase('');
    setTimeout(() => setError(false), 2500);
  }, []);
  const finish = useCallback((created?: boolean) => {
    AppData.setState();
    if (options.to != null) {
      navigate(options.to);
    } else if (created || options.add) {
      navigate('/');
    }
  }, [options.to, options.add]);
  const restoreWallet = useCallback(async () => {
    if (loading || error)
      return;

    setLoading(true);
    try {
      if (!await AppData.restoreWallet(passphrase, networkType)) {
        AlertBox.open(AlertType.Error, 'Wallet password did not unlock the secure storage');
        reportError();
      } else {
        AlertBox.open(AlertType.Info, 'Wallet unlocked');
        finish();
        return;
      }
    } catch (exception) {
      AlertBox.open(AlertType.Error, exception instanceof Error ? exception.message : String(exception));
      reportError();
    }
    setLoading(false);
  }, [passphrase, networkType, loading, error]);
  const createWallet = useCallback(async () => {
    if (loading || error)
      return;

    setLoading(true);
    try {
      const keystore = options.add ? await SafeStorage.restore(passphrase) : await SafeStorage.reset(passphrase);
      if (!keystore) {
        AlertBox.open(AlertType.Error, options.add ? 'Wallet password did not unlock the secure storage' : 'Wallet recovery phrase could not be generated');
        reportError();
      } else {
        const type = importType != null ? importType : WalletType.Mnemonic;
        const secret = importType != null ? (type == WalletType.Mnemonic ? candidate.trim().split(/ +/).slice(0, 24) : candidate.trim()) : Signing.mnemonicgen().split(' ');
        if (!await AppData.resetWallet(secret, type, networkType)) {
          AlertBox.open(AlertType.Error, 'Wallet could not be securely saved');
          reportError();
        } else {
          AlertBox.open(AlertType.Info, importType != null ? 'Wallet imported' : 'New wallet created');
          finish(!hadWallet.current && !options.add);
          return;
        }
      }
    } catch (exception) {
      AlertBox.open(AlertType.Error, exception instanceof Error ? exception.message : String(exception));
      reportError();
    }
    setLoading(false);
  }, [passphrase, networkType, loading, error, importType, candidate, options.add]);
  const openWalletFile = useCallback(async () => {
    const file = await AppData.openFile('application/json');
    try {
      if (file == null)
        throw 'not a json file';

      let wallet: unknown;
      try {
        wallet = JSON.parse(ByteUtil.uint8ArrayToByteString(file));
      } catch {
        wallet = JSON.parse(ByteUtil.uint8ArrayToUtf8String(file));
      }
      if (wallet == null || typeof wallet != 'object')
        throw 'no wallet data in file';

      if ('mnemonic' in wallet && typeof wallet.mnemonic == 'string')
        setCandidate(wallet.mnemonic);
      else if ('secret_key' in wallet && typeof wallet.secret_key == 'string')
        setCandidate(wallet.secret_key);
      else if ('public_key' in wallet && typeof wallet.public_key == 'string')
        setCandidate(wallet.public_key);
      else if ('address' in wallet && typeof wallet.address == 'string')
        setCandidate(wallet.address);
      else if ('public_key_hash' in wallet && typeof wallet.public_key_hash == 'string')
        setCandidate(Signing.encodeAddress(new Pubkeyhash(wallet.public_key_hash)) || '');
      else
        throw 'no wallet data in file';
    } catch (e) {
      AlertBox.open(AlertType.Error, 'Bad wallet file: ' + String(e));
    }
  }, []);
  useEffect(() => {
    Chain.props = Chain[networkType];
  }, [networkType]);

  const lockedAddress = AppData.getWalletAddress();
  const importHint = importType == WalletType.Mnemonic ? 'Full signing wallet from 24 words.'
    : importType == WalletType.SecretKey ? 'Full signing wallet from a private key.'
    : importType == WalletType.PublicKey ? 'Watch-only from a public key.'
    : importType == WalletType.Address ? 'Watch-only — balances only, no signing.'
    : 'Paste a phrase, key or address — or open a wallet file.';
  const networkPill =
    <div style={{ display: 'flex', justifyContent: 'center', marginTop: 16 }}>
      <Select.Root value={networkType} onValueChange={(value) => setNetworkType(value as NetworkType)}>
        <Select.Trigger variant="ghost" className="network-pill">
          <span className="rp-dot"></span>
          { networkType == 'mainnet' ? 'Mainnet' : networkType == 'testnet' ? 'Testnet' : 'Regtest' }
        </Select.Trigger>
        <Select.Content>
          <Select.Group>
            <Select.Label>Network</Select.Label>
            <Select.Item value="regtest">Regtest<span className="tiny dim" style={{ marginLeft: 'auto' }}>local node</span></Select.Item>
            <Select.Item value="testnet" disabled>Testnet<span className="tiny dim" style={{ marginLeft: 'auto' }}>public peers</span></Select.Item>
            <Select.Item value="mainnet">Mainnet<span className="badge warn" style={{ marginLeft: 'auto' }}>LIVE</span></Select.Item>
          </Select.Group>
        </Select.Content>
      </Select.Root>
    </div>;

  return (
    <div className="restore-wrap">
      <div className="gate-view" key={status}>
        {
          status == 'restore' &&
          <div className="restore-hero">
            <div className="brand-tile" style={ lockedAddress ? { background: 'transparent', overflow: 'hidden' } : undefined }>{ lockedAddress ? <AddressAvatar address={lockedAddress} size="1" style={{ width: '100%', height: '100%', borderRadius: 22 }}></AddressAvatar> : 'T' }</div>
            <div className="page-title" style={{ fontSize: 30 }}>Welcome back</div>
            <div className="page-sub">{ lockedAddress ? `Unlock to manage ${UiUtil.toAddress(lockedAddress, 6)}` : 'Unlock to manage your wallet' }</div>
            <div className="card" style={{ marginTop: 26, width: '100%', maxWidth: 400 }}>
              <div className="field" style={{ marginBottom: error ? 12 : 14 }}>
                <span className="field-label" style={error ? { color: 'var(--down)' } : undefined}>Password</span>
                <TextField.Root id="card-password-field" className="restore-input" type="password" placeholder="Enter your password" autoComplete="current-password" enterKeyHint="go" value={passphrase} onChange={(e) => { setError(false); setPassphrase(e.target.value); }} onKeyDown={(e) => { if (e.key == 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); unlockButton.current?.click(); } }} />
              </div>
              {
                error &&
                <div className="callout err" style={{ marginBottom: 14 }}>
                  <Icon path={mdiAlertCircleOutline} size={1} />
                  <span>Couldn't unlock this wallet.</span>
                </div>
              }
              <Button ref={unlockButton} className={'btn-brand btn-block' + (error ? ' animation-horizontal-shake' : '')} disabled={passphrase.length < PASSWORD_SIZE || loading} onClick={(e) => { e.preventDefault(); restoreWallet(); }}>
                { loading ? 'Unlocking…' : 'Unlock wallet' }
              </Button>
            </div>
            <div className="tiny dim" style={{ textAlign: 'center', marginTop: 18 }}>
              <span className="watch-link" onClick={() => { setPassphrase(''); setStatus('import'); }}>Add or import a wallet →</span>
            </div>
            { networkPill }
          </div>
        }
        {
          status == 'reset' &&
          <div className="restore-hero">
            {
              !options.add && !AppData.isWalletExists() &&
              <>
                <div className="page-title" style={{ fontSize: 26, whiteSpace: 'nowrap' }}>Your keys, your tangent</div>
                <div className="page-sub" style={{ marginTop: 8 }}>Non-custodial. No email, no sign up.</div>
              </>
            }
            {
              (options.add || AppData.isWalletExists()) &&
              <>
                <div className="page-title" style={{ fontSize: 26 }}>Add a wallet</div>
                <div className="page-sub" style={{ marginTop: 8 }}>A new wallet will be added on this device.</div>
              </>
            }
            <div className="card" style={{ marginTop: 26, width: '100%', maxWidth: 400 }}>
              <div className="field" style={{ marginBottom: 14 }}>
                <span className="field-label">{ options.add ? 'Confirm your password' : 'Choose a password' }</span>
                <TextField.Root id="card-password-field" className="restore-input" type="password" placeholder={options.add ? 'Enter your password' : 'At least 6 characters'} autoComplete="new-password" enterKeyHint="go" value={passphrase} onChange={(e) => { setError(false); setPassphrase(e.target.value); }} onKeyDown={(e) => { if (e.key == 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); createButton.current?.click(); } }} />
              </div>
              <Button ref={createButton} className={'btn-brand btn-block' + (error ? ' animation-horizontal-shake' : '')} disabled={passphrase.length < PASSWORD_SIZE || loading} onClick={(e) => { e.preventDefault(); createWallet(); }}>
                { loading ? 'Working…' : 'Create wallet' }
              </Button>
            </div>
            <div className="tiny dim" style={{ textAlign: 'center', marginTop: 18 }}>
              {
                AppData.isWalletExists() ?
                <>Already have a wallet? <span className="watch-link" onClick={() => { setPassphrase(''); setStatus('restore'); }}>Unlock the existing one →</span></> :
                <>Already have a wallet? <span className="watch-link" onClick={() => { setPassphrase(''); setStatus('import'); }}>Import wallet →</span></>
              }
            </div>
            { networkPill }
          </div>
        }
        {
          status == 'import' &&
          <div className="restore-col">
            <div className="page-title" style={{ fontSize: 26 }}>Import a wallet</div>
            <div className="page-sub" style={{ marginTop: 8 }}>Phrase or key stays on this device.</div>
            <div className="card" style={{ marginTop: 26, width: '100%', maxWidth: 400 }}>
              <div className="field" style={{ marginBottom: 14 }}>
                <span className="field-label">Recovery phrase · key · address</span>
                <TextField.Root ref={importCandidate} className="restore-input mono-input" type="text" autoCapitalize="none" spellCheck={false} autoComplete="one-time-code" enterKeyHint="next" placeholder={Chain[networkType].ADDRESS_PREFIX + '… · ' + Chain[networkType].SECKEY_PREFIX + '… · 24 words'} value={candidate} onChange={(e) => { setCandidate(e.target.value); }} onKeyDown={(e) => { if (e.key == 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); importPassword.current?.focus(); } }}>
                  <TextField.Slot side="right">
                    <IconButton variant="ghost" color="gray" size="1" tabIndex={-1} title="Open a wallet file" onClick={openWalletFile}><Icon path={mdiFileDocumentOutline} size={0.8}></Icon></IconButton>
                  </TextField.Slot>
                </TextField.Root>
                <span className={'tiny ' + (importError != null ? '' : 'dim')} style={{ display: 'block', marginTop: 8, color: importError != null ? 'var(--down)' : undefined }}>{ importError ?? importHint }</span>
              </div>
              <div className="field" style={{ marginBottom: 14 }}>
                <span className="field-label">{ options.add ? 'Confirm your password' : 'Choose a password' }</span>
                <TextField.Root ref={importPassword} className="restore-input" type="password" placeholder={options.add ? 'Enter your password' : 'At least 6 characters'} autoComplete="new-password" enterKeyHint="go" value={passphrase} onChange={(e) => { setError(false); setPassphrase(e.target.value); }} onKeyDown={(e) => { if (e.key == 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); importButton.current?.click(); } }} />
              </div>
              <Button ref={importButton} className={'btn-brand btn-block' + (error ? ' animation-horizontal-shake' : '')} disabled={passphrase.length < PASSWORD_SIZE || loading || importError != null || candidate.trim().length == 0} onClick={(e) => { e.preventDefault(); createWallet(); }}>
                { loading ? 'Importing…' : 'Import wallet' }
              </Button>
            </div>
            <div className="tiny dim" style={{ textAlign: 'center', marginTop: 18 }}>
              Changed your mind? <span className="watch-link" onClick={() => { setPassphrase(''); setStatus('reset'); }}>Create a new wallet instead →</span>
            </div>
            { networkPill }
          </div>
        }
      </div>
    </div>
  );
}