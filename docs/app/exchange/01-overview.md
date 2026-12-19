# Exchange Overview

The trading interface is Tangent's decentralized exchange front-end: a fully on-chain order book plus concentrated liquidity pools, with settlement handled by market smart contracts on the blockchain itself. While the rest of the wallet talks to the node RPC, the DEX interface reads from the **Exchange RPC** — a read-only indexer — and submits orders through ordinary wallet transactions. The Exchange RPC endpoint can be replaced with your own instance (*More → Network*) to be fully independent.

Everything is reachable from the **Home** page, which is organized into four tabs: **Balance**, **Swap**, **Trade** and **Earn** (plus the **Atomic swap** cross-chain booking flow).

## Balance

The Balance tab is the account dashboard: total portfolio worth with a today/total P&L toggle, per-asset balances with market prices and unified-asset wrapping, plus sections for delegated liquidity, liquidity pools and open orders — each with a history view.

![Portfolio wallet](./../../assets/exchange/01-overview/1.png)

## Swap

The Swap tab routes token-to-token exchanges along the best available path — through liquidity pools or straight across the order book — with a slippage tolerance you control. The *Atomic swap* link beside it books a cross-chain swap: deposit on the source chain, on-chain exchange, payout to an external address, tracked as one booking.

![Swap](./../../assets/exchange/01-overview/2.png)

## Trading Terminal

Opening any pair from the Trade list opens the trading terminal at `/market/<pay-asset>/<receive-asset>`: an interactive price chart, the live order book depth, the order maker for creating buy/sell orders and liquidity pools, and a stream of market activity. Orders match inside the market's policy contract; every fill settles on-chain. Assets in the URL are accepted as hex ids or as handles — `BTC` for coins, `TAN:USDC:<contract>` for tokens.

![Trading terminal](./../../assets/exchange/01-overview/3.png)

## Getting Started

1. **Open the app** — tangent.cash lands on the Home page.
2. **Pick a pair** — search or select a market on the Trade tab.
3. **Trade** — place an order, route a swap or provide liquidity; positions and orders appear on the Balance tab.
