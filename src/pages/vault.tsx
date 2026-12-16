import { Box } from "@radix-ui/themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { AssetId } from "tangentsdk/algorithm";
import { RPC } from "tangentsdk/rpc";
import { useEffectAsync } from "../core/react";
import { AppData, useSsrPageMeta, type SsrPage } from "../core/app";
import WalletHead from "../components/wallet-head";
import WalletGate from "../components/gate";
import Vault from "../components/vault";

function parseAsset(search: URLSearchParams): AssetId | null {
  const raw = (search.get('asset') || '').trim();
  if (raw.length == 0)
    return null;

  try {
    const candidate = new AssetId(raw);
    return candidate.id != '0x0' && candidate.isValid() && candidate.chain != null && candidate.chain.length > 0 ? candidate : null;
  } catch {
    return null;
  }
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
  useEffect(() => {
    AppData.setTitle(...titleOf(ownerAddress, asset, mode).filter((x) => x != null));
  }, [ownerAddress, asset?.id, mode]);
  const onStateChange = useCallback((state: { mode?: 'in' | 'out', assetId?: string | null }) => {
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      if (state.mode != null)
        next.set('direction', state.mode == 'out' ? 'send' : 'receive');
      if (state.assetId !== undefined) {
        if (state.assetId != null)
          next.set('asset', state.assetId);
        else
          next.delete('asset');
      }

      return next;
    }, { replace: true });
  }, [setSearch]);
  const seededBalances = useRef<boolean>(vaultSsr != null && Array.isArray(vaultSsr.balances));
  useEffectAsync(async () => {
    if (blockchains.length == 0) {
      try {
        const blockchainData = await RPC.getBlockchains();
        if (Array.isArray(blockchainData))
          setBlockchains(blockchainData);
      } catch { }
    }

    if (ownerAddress.length == 0)
      return;

    if (seededBalances.current) {
      seededBalances.current = false;
      return;
    }

    try {
      const balanceData = await RPC.fetchAll((offset, count) => RPC.getAccountBalances(ownerAddress, offset, count));
      if (Array.isArray(balanceData))
        setBalances(balanceData);
    } catch { }
  }, [ownerAddress]);

  if (ownerAddress.length == 0)
    return <WalletGate />;

  return (
    <Box>
      <WalletHead address={ownerAddress} self={true} search="explorer" />
      <Vault blockchains={blockchains} assets={balances} blockchain={asset != null ? asset : undefined} initialMode={mode} focusedAsset={focusedAsset} initialBridges={asset != null && Array.isArray(AppData.ssr?.bridges) ? AppData.ssr?.bridges as unknown[] : null} initialWitnessAccounts={Array.isArray(AppData.ssr?.witnessAccounts) ? AppData.ssr?.witnessAccounts as unknown[] : null} onStateChange={onStateChange}></Vault>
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
      chain != null && chain != 'TAN' ? (async (): Promise<unknown[] | null> => {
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
    return useSsrPageMeta({ title: parts.filter((x) => x != null).join(' · '), description, robots: 'noindex,nofollow' });
  }
};
