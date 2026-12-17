# Markets Page

Market discovery happens on the Home page's **Trade** tab: a searchable list of every trading pair on the order book markets, with the tools to create missing ones.

## Search and Discovery

The search bar (`Search pairs: BTC / USDC`) filters pairs by symbol as you type — the term is kept in the URL (`?term=...`) so a filtered list is shareable. A market selector accommodates additional order book contracts, so new market standards — such as futures books — slot into the same view when they arrive.

When a search matches no existing pair, the app offers to build one: choose the base and quote assets and the new pair appears at the top of the list, ready to trade.

## Choosing Tokens

Every asset picker loads the full asset catalog from the Exchange indexer up front — no typing required. The list is ranked so your own funded assets come first, and entries carry the asset icon, name and (for tokens) the on-chain contract address; filtering matches symbol, name and chain. Tokens that follow the unified scheme are labeled with their chain (`TAN USDC`, `SOL USDC`) so native and unified variants are never confused.

If the token you need isn't listed yet, the picker's add-token mode defines it manually:

- **Token's blockchain** — pick the chain the token lives on.
- **Token's contract address** — its address on that chain.
- **Token's symbol** — the display symbol.

![Token search and linker](./../../assets/exchange/05-explorer/1.png)

Once both assets of a pair are defined, the pair is created on-chain and joins the list.

## Trading Pair List

Every row of the list shows:

- **Pair name** — the primary and secondary assets (`BTCxUSDC`).
- **Price** — the latest market price in the quote asset.
- **Change** — the 24h move, absolute and relative.

Clicking a row opens the trading terminal for that pair at `/market/<primary>/<secondary>`.

![Trading pair list](./../../assets/exchange/05-explorer/4.png)

## Navigating

1. Search for the pair you want on the Trade tab.
2. Create missing pairs via base/quote selection; link new tokens when needed.
3. Open any pair to trade, swap or provide liquidity.
