import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { mdiAtom, mdiChartTimelineVariantShimmer, mdiCreation, mdiDelta, mdiPiggyBank } from "@mdi/js";
import { RPC } from "tangentsdk/rpc";
import { AppData, type SsrPage } from "../core/app";
import Icon from "../components/icon";

const SECTIONS: { to: string, icon: string, color: string, title: string, desc: string, lime?: boolean }[] = [
  { to: '/swaps', icon: mdiAtom, color: 'var(--lime-solid)', title: 'Swap coins', desc: 'Turn one coin into another in a single click — settled on-chain, never custodied.', lime: true },
  { to: '/markets', icon: mdiChartTimelineVariantShimmer, color: 'var(--tx-broadcast)', title: 'Buy & sell', desc: 'Live markets for BTC, ETH and friends — trade against USDC.' },
  { to: '/markets?view=market-delegated-pools', icon: mdiPiggyBank, color: 'var(--warn)', title: 'Earn fees', desc: 'Lend your coins to a market and collect a cut of every trade.' },
  { to: '/explorer', icon: mdiDelta, color: 'var(--info)', title: 'Browse the chain', desc: 'See blocks and transactions the moment they land.' }
];
const CHAIN_NAMES: Record<string, string> = {
  BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', TRX: 'Tron',
  LTC: 'Litecoin', DOGE: 'Dogecoin', XMR: 'Monero', XRP: 'XRP',
  ADA: 'Cardano', BCH: 'Bitcoin Cash', BSV: 'Bitcoin SV', BTG: 'Bitcoin Gold',
  AVAX: 'Avalanche', BNB: 'BNB', CELO: 'Celo', DASH: 'Dash',
  DGB: 'DigiByte', ETC: 'Ethereum Classic', XEC: 'eCash', XLM: 'Stellar',
  ZEC: 'Zcash', XDAI: 'Gnosis', POL: 'Polygon', lineaETH: 'Linea',
  opETH: 'Optimism', arbETH: 'Arbitrum', baseETH: 'Base', blastETH: 'Blast'
};
const networkOrder = (a: string, b: string): number => (CHAIN_NAMES[a] ?? a).localeCompare(CHAIN_NAMES[b] ?? b);
export default function Landing(): ReactNode {
  const [chains, setChains] = useState<string[]>(((AppData.ssr?.chains as string[] | undefined) ?? []).slice().sort(networkOrder));
  useEffect(() => {
    if (chains.length > 0)
      return;

    RPC.getBlockchains().then((list) => {
      if (list != null && list.length > 0)
        setChains(list.map((entry: { chain: string }) => entry.chain).sort(networkOrder));
    }).catch(() => { });
  }, []);
  return (
    <div className="landing-root">
      <div className="landing-greet fx-in">
        <img src="/favicon.svg" className="landing-mark" alt="" />
        <h1 className="landing-title">Tangent</h1>
        <p className="landing-sub"><span className="landing-nw">Private money, one click away.</span> <span className="landing-nw">No accounts, no KYC —</span> <span className="landing-nw">pick where to begin.</span><span className="landing-caret" aria-hidden="true"></span></p>
      </div>
      <div className="landing-grid">
        {SECTIONS.map((section, index) =>
          <Link key={section.to} to={section.to} className={"landing-card fx-in" + (section.lime ? ' landing-lime' : '')} style={{ animationDelay: `${80 + index * 70}ms`, '--accent': section.color } as CSSProperties}>
            <span className="landing-icon"><Icon path={section.icon} size={1.05}></Icon></span>
            <span className="landing-card-title">{section.title}</span>
            <span className="landing-card-desc">{section.desc}</span>
            <span className="landing-card-arrow"><Icon path={mdiCreation} size={0.9}></Icon></span>
          </Link>
        )}
      </div>
      {chains.length > 0 ?
        <div className="landing-networks fx-in" style={{ animationDelay: '560ms' }}>
          <span className="landing-networks-label">Cross-chained by</span>
          {chains.map((chain) =>
            <span key={chain} className="landing-network">
              <img src={`/cryptocurrency/${chain.toLowerCase()}.svg`} width={16} height={16} alt="" />
              {CHAIN_NAMES[chain] ?? chain}
            </span>
          )}
        </div> : null}
    </div>
  );
}
export const ssr: SsrPage = {
  load: async () => {
    const list = await RPC.getBlockchains().catch(() => null);
    return { chains: (list ?? []).map((entry: { chain: string }) => entry.chain) };
  }
};
