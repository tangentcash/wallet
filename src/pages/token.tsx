import { useParams } from "react-router";
import { useEffectAsync } from "../core/react";
import { useCallback, useMemo, useRef, useState } from "react";
import { Box } from "@radix-ui/themes";
import { mdiAlertCircleOutline, mdiPackageVariant, mdiServerNetwork } from "@mdi/js";
import { AlertBox, AlertType } from "../components/alert";
import { AssetId, Chain } from "tangentsdk/algorithm";
import { Assetlist } from "tangentsdk/assetlist";
import { Whitelist } from "tangentsdk/whitelist";
import { UiUtil } from "tangentsdk/ui";
import { RPC } from "tangentsdk/rpc";
import { AppData, ASSET_INFORMATION, breadcrumbJsonLd, usePageTitle, useSsrPageMeta, type SsrPage } from "../core/app";
import { AssetImage } from "../components/asset-image";
import Icon from "../components/icon";
import BigNumber from "bignumber.js";
import { parseAssetRef, assetHandleToString } from "../core/utils";
async function loadToken(asset: AssetId): Promise<{ witness: any, holders: BigNumber | null, blockchain: any }> {
  const isCoin = asset.token == null;
  const [witness, holders, blockchains] = await Promise.all([
    RPC.getWitnessAsset(asset).catch(() => null),
    RPC.getAssetHolders(asset, 0).catch(() => null),
    isCoin ? RPC.getBlockchains().catch(() => null) : Promise.resolve(null)
  ]);
  const blockchain = isCoin && Array.isArray(blockchains)
    ? blockchains.find((item: any) => item != null && typeof item == 'object' && item.chain == asset.chain) ?? null
    : null;
  return {
    witness: witness != null && typeof witness == 'object' ? witness : null,
    holders: holders != null && new BigNumber(holders).isFinite() ? new BigNumber(holders) : null,
    blockchain
  };
}
export default function TokenPage() {
  const params = useParams();
  const asset = useMemo(() => parseAssetRef(params.handle), [params.handle]);
  const [witness, setWitness] = useState<any>(AppData.ssr?.witness ?? null);
  const [holders, setHolders] = useState<BigNumber | null>(AppData.ssr?.holders != null ? new BigNumber(AppData.ssr.holders as string) : null);
  const [blockchain, setBlockchain] = useState<any>(AppData.ssr?.blockchain ?? null);
  const [loading, setLoading] = useState<boolean>(AppData.ssr == null);
  const seeded = useRef<boolean>(AppData.ssr != null);
  const fetchToken = useCallback(async () => {
    if (asset == null)
      return;

    try {
      await AppData.sync();
      const result = await loadToken(asset);
      setWitness(result.witness);
      setHolders(result.holders);
      setBlockchain(result.blockchain);
    } catch {
      setWitness(null);
      setHolders(null);
      setBlockchain(null);
    }
  }, [asset]);
  useEffectAsync(async () => {
    if (seeded.current) {
      seeded.current = false;
      setLoading(false);
      return;
    }

    setLoading(true);
    await fetchToken();
    setLoading(false);
  }, [fetchToken]);
  const symbol = asset != null ? UiUtil.toAssetSymbol(asset) : '';
  const name = asset != null ? Assetlist.toName(asset) : '';
  const isCoin = asset != null && asset.token == null;
  usePageTitle(asset != null ? name + ' (' + symbol + ')' + (isCoin ? ' Coin' : ' Token') : 'Asset Not Found');
  const copy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    AlertBox.open(AlertType.Info, label + ' copied!');
  };
  const decimals = useMemo((): number | null => {
    const raw = blockchain != null ? new BigNumber(String(blockchain.divisibility)) : null;
    if (raw == null || !raw.isFinite() || raw.lte(0))
      return null;

    let value = raw;
    let digits = 0;
    while (value.gte(10) && value.mod(10).eq(0)) {
      value = value.dividedBy(10);
      ++digits;
    }
    return digits;
  }, [blockchain]);
  const information = asset != null && asset.chain != null ? ASSET_INFORMATION[asset.chain] ?? null : null;
  const contract = typeof witness?.contract_address == 'string' ? witness.contract_address : (typeof asset?.token == 'string' && asset.checksum == null ? null : null);
  const verification = useMemo((): { label: string, tone: string } | null => {
    if (asset == null)
      return null;

    if (asset.token == null)
      return { label: 'Native asset', tone: 'up' };

    if (Whitelist.fake(asset))
      return { label: 'Fake · contract mismatch', tone: 'down' };

    return typeof Whitelist.contractAddressOf(asset) == 'string' ? { label: 'Verified', tone: 'up' } : { label: 'Unverified · not whitelisted', tone: 'warn' };
  }, [asset]);

  if (asset == null) {
    return (
      <Box className="fx-in">
        <div className="page-head" style={{ marginBottom: 12 }}>
          <h1 className="page-title" style={{ fontSize: 20 }}>Invalid asset handle</h1>
        </div>
        <div className="callout warn">
          <Icon path={mdiAlertCircleOutline} size={1}></Icon>
          <span>Use <span className="mono">CHAIN</span> for coins (e.g. <span className="mono">{Chain.policy.TOKEN_NAME}</span>) or <span className="mono">CHAIN:TOKEN:CONTRACT_ADDRESS</span> for tokens (e.g. <span className="mono">SOL:USDC:EPjFWdd…</span>).</span>
        </div>
      </Box>
    );
  }

  if (loading) {
    return (
      <Box>
        <div className="card">
          <div className="skel" style={{ height: 48, width: '55%' }}></div>
          <div className="skel" style={{ height: 20, marginTop: 14 }}></div>
          <div className="skel" style={{ height: 20, marginTop: 10 }}></div>
          <div className="skel" style={{ height: 20, marginTop: 10 }}></div>
        </div>
      </Box>
    );
  }

  return (
    <Box className="fx-in">
      <div className="page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
          <AssetImage asset={asset} size="8" iconSize="56px"></AssetImage>
          <div style={{ minWidth: 0 }}>
            <h1 className="page-title" style={{ fontSize: 22 }}>{ name } <span className="dim">({ symbol })</span></h1>
            <div className="tiny dim mono">{ assetHandleToString(asset) }</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span className={'badge ' + (isCoin ? 'ok' : 'info')}>{ isCoin ? 'COIN' : 'TOKEN' }</span>
          <span className="badge">{ asset.chain }</span>
          { witness != null && <span className="badge ok">WITNESSED</span> }
        </div>
      </div>
      <div className="card">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 16 }}>
          {
            ([
              { label: 'Holders', value: holders != null ? holders.toFormat() : '—' },
              { label: 'Decimals', value: witness?.decimals != null ? String(witness.decimals) : (isCoin && decimals != null ? String(decimals) : '—') },
              { label: isCoin ? 'Standard' : 'Witnessed at', value: isCoin ? (information?.tokenStandard ?? String(blockchain?.token_policy ?? '—').toUpperCase()) : (witness?.block_number != null ? '#' + UiUtil.toValue(null, new BigNumber(String(witness.block_number)), false, false) : '—') },
              { label: isCoin ? 'Finality' : 'Standard', value: isCoin ? (blockchain?.transaction_finality != null ? UiUtil.toCount('block', String(blockchain.transaction_finality)) : '—') : (information?.tokenStandard ?? '—') }
            ] as { label: string, value: string }[]).map((item) =>
              <div key={item.label} style={{ minWidth: 0 }}>
                <div className="hero-num num" style={{ fontSize: 24 }}>{ item.value }</div>
                <div className="tiny dim" style={{ textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>{ item.label }</div>
              </div>
            )
          }
        </div>
      </div>
      <div className="card">
        <div className="card-title"><Icon path={mdiPackageVariant} size={0.8}></Icon>Asset</div>
        <div className="dl">
          <div className="dl-row">
            <span className="dl-k">Verification</span>
            <span className={'dl-v ' + (verification?.tone ?? '')}>{ verification?.label }</span>
          </div>
          <div className="dl-row">
            <span className="dl-k">Chain</span>
            <span className="dl-v">{ asset.chain }</span>
          </div>
          {
            !isCoin &&
            <div className="dl-row">
              <span className="dl-k">Token</span>
              <span className="dl-v">{ asset.token }</span>
            </div>
          }
          <div className="dl-row">
            <span className="dl-k">Asset id</span>
            <span className="dl-v mono copyable" onClick={() => copy(asset.id, 'Asset id')}>{ UiUtil.toAddress(asset.id) }</span>
          </div>
          {
            contract != null &&
            <div className="dl-row">
              <span className="dl-k">Contract</span>
              <span className="dl-v mono copyable" onClick={() => copy(contract, 'Contract address')}>{ contract }</span>
            </div>
          }
          {
            witness?.hash != null &&
            <div className="dl-row">
              <span className="dl-k">Witness hash</span>
              <span className="dl-v mono copyable" onClick={() => copy(String(witness.hash), 'Witness hash')}>{ UiUtil.toAddress(String(witness.hash)) }</span>
            </div>
          }
        </div>
      </div>
      {
        !isCoin && witness == null && asset.chain != Chain.policy.TOKEN_NAME &&
        <div className="callout warn" style={{ marginTop: 14 }}>
          <Icon path={mdiAlertCircleOutline} size={1}></Icon>
          <span>No witness registration found for this asset — it either pre-dates witness records or was never registered on Tangent.</span>
        </div>
      }
      {
        isCoin && blockchain != null &&
        <div className="card">
          <div className="card-title"><Icon path={mdiServerNetwork} size={0.8}></Icon>Blockchain</div>
          <div className="dl">
            <div className="dl-row">
              <span className="dl-k">Blockchain id</span>
              <span className="dl-v mono copyable" onClick={() => copy(String(blockchain.id), 'Blockchain id')}>{ String(blockchain.id) }</span>
            </div>
            <div className="dl-row">
              <span className="dl-k">Divisibility</span>
              <span className="dl-v num">{ new BigNumber(String(blockchain.divisibility)).toFormat() }{ decimals != null && <span className="dim"> · { UiUtil.toCount('decimal', decimals) }</span> }</span>
            </div>
            <div className="dl-row">
              <span className="dl-k">Finality</span>
              <span className="dl-v num">{ blockchain.transaction_finality != null ? UiUtil.toCount('block', String(blockchain.transaction_finality)) : 'Unknown' }</span>
            </div>
            <div className="dl-row">
              <span className="dl-k">Transaction expiry</span>
              <span className="dl-v">{ blockchain.transaction_expires ? 'Transactions expire' : 'Transactions do not expire' }</span>
            </div>
            <div className="dl-row">
              <span className="dl-k">Composition</span>
              <span className="dl-v">{ String(blockchain.composition_policy ?? 'Unknown') }</span>
            </div>
            <div className="dl-row">
              <span className="dl-k">Token policy</span>
              <span className="dl-v">{ String(blockchain.token_policy ?? 'Unknown') }</span>
            </div>
            <div className="dl-row">
              <span className="dl-k">Routing</span>
              <span className="dl-v">{ String(blockchain.routing_policy ?? 'Unknown') }</span>
            </div>
            {
              information != null &&
              <>
                <div className="dl-row">
                  <span className="dl-k">Standard</span>
                  <span className="dl-v">{ information.tokenStandard }</span>
                </div>
                <div className="dl-row">
                  <span className="dl-k">Confirmation time</span>
                  <span className="dl-v num">~{ UiUtil.toCount('minute', information.transactionTime) }</span>
                </div>
                <div className="dl-row">
                  <span className="dl-k">Blocking</span>
                  <span className="dl-v">{ information.blocking ? 'Blocks stall on forks' : 'Non-blocking' }</span>
                </div>
              </>
            }
          </div>
        </div>
      }
    </Box>
  );
}

export const ssr: SsrPage = {
  async load(params) {
    const asset = parseAssetRef(params.handle);
    if (asset == null)
      return null;

    const result = await loadToken(asset);
    if (result.witness == null && result.blockchain == null && (result.holders == null || result.holders.eq(0)))
      return { ...result, missing: true };

    return { ...result, missing: false };
  },
  meta(params, data) {
    const asset = parseAssetRef(params.handle);
    if (asset == null || data?.missing === true)
      return useSsrPageMeta({ title: 'Asset Not Found', description: 'The requested asset does not exist on the Tangent blockchain.', robots: 'noindex,nofollow', notFound: true, canonical: null });

    const symbol = UiUtil.toAssetSymbol(asset);
    const name = Assetlist.toName(asset);
    const isCoin = asset.token == null;
    const holders = data?.holders != null ? new BigNumber(data.holders as string) : null;
    const witness = data?.witness != null && typeof data.witness == 'object' ? data.witness as { contract_address?: string, decimals?: string } : null;
    const description = `${name} (${symbol}) — ${isCoin ? `native coin of ${asset.chain} tracked on the Tangent network` : `${asset.chain} token settled on the Tangent network`}${holders != null ? `, held by ${UiUtil.toCount('wallet', holders)}` : ''}. View asset identity, holders and ${isCoin ? 'chain parameters' : 'witness registration'} on Tangent.`;
    const stats: { label: string, value: string }[] = [];
    if (typeof witness?.contract_address == 'string')
      stats.push({ label: 'Contract', value: UiUtil.toAddress(witness.contract_address) });
    if (holders != null)
      stats.push({ label: 'Holders', value: UiUtil.toCount('wallet', holders) });
    return useSsrPageMeta({
      title: name + ' (' + symbol + ')' + (isCoin ? ' Coin' : ' Token'),
      description,
      canonical: '/token/' + params.handle,
      jsonLd: breadcrumbJsonLd([
        { name: 'Home', path: '/' },
        { name: name + ' (' + symbol + ')', path: '/token/' + params.handle }
      ]),
      image: stats.length > 0 ? stats : null
    });
  }
};
