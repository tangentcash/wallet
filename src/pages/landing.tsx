import type { ReactNode } from "react";
import { Link } from "react-router";
import { mdiArrowRight, mdiChartTimelineVariant, mdiMagnify, mdiPiggyBank, mdiSwapHorizontal } from "@mdi/js";
import Icon from "../components/icon";
import type { SsrPage } from "../core/app";

const SECTIONS = [
  { to: '/swaps', icon: mdiSwapHorizontal, title: 'Swap coins', desc: 'Turn one coin into another in a single click — settled on-chain, never custodied.' },
  { to: '/markets', icon: mdiChartTimelineVariant, title: 'Buy & sell', desc: 'Live markets for BTC, ETH and friends — trade against USDC.' },
  { to: '/markets?view=market-delegated-pools', icon: mdiPiggyBank, title: 'Earn fees', desc: 'Lend your coins to a market and collect a cut of every trade.' },
  { to: '/explorer', icon: mdiMagnify, title: 'Browse the chain', desc: 'See blocks and transactions the moment they land.' }
];
export default function Landing(): ReactNode {
  return (
    <div className="landing-root">
      <div className="landing-greet fx-in">
        <img src="/favicon.svg" className="landing-mark" alt="" />
        <h1 className="landing-title">Tangent</h1>
        <p className="landing-sub"><span className="landing-nw">Private money, one click away.</span> <span className="landing-nw">No accounts, no KYC —</span> <span className="landing-nw">pick where to begin.</span><span className="landing-caret" aria-hidden="true"></span></p>
      </div>
      <div className="landing-grid">
        {SECTIONS.map((section, index) =>
          <Link key={section.to} to={section.to} className="landing-card fx-in" style={{ animationDelay: `${80 + index * 70}ms` }}>
            <span className="landing-icon"><Icon path={section.icon} size={1.05}></Icon></span>
            <span className="landing-card-title">{section.title}</span>
            <span className="landing-card-desc">{section.desc}</span>
            <span className="landing-card-arrow"><Icon path={mdiArrowRight} size={0.9}></Icon></span>
          </Link>
        )}
      </div>
      <div className="landing-foot fx-in" style={{ animationDelay: '420ms' }}>
        Runs in your browser — <Link className="landing-wallet-link" to="/interaction">set up a wallet</Link> when ready.
      </div>
    </div>
  );
}
export const ssr: SsrPage = {};
