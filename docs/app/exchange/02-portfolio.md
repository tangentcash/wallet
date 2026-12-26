# Portfolio

The Home page doubles as the portfolio: four tabs — **Balance**, **Swap**, **Trade** and **Earn** — cover your positions, market discovery, exchanges and liquidity provision. Your account chip in the header opens the account selector, and any other account's portfolio can be displayed too (`/?account=<address>`, or paste an address in the account search).

## URL State

Every view and every form field lives in the URL, both consumed and updated as you type — a page is fully shareable and survives reloads:

| Tab | `view` | Parameters |
|---|---|---|
| Balance | `wallet` | — |
| ↳ delegated-liquidity history | `wallet-historic-delegated-pools` | — |
| ↳ liquidity-pool history | `wallet-historic-pools` | — |
| ↳ order history | `wallet-historic-orders` | — |
| Swap | `router` | `in`, `out` — asset handles or ids; `amount` — amount to pay; `slippage` — max slippage in `[0, 1]` |
| Atomic swap | `atomic-router` | `in`, `out`, `amount`, `slippage`, `address` — external receiver address |
| Trade | `pairs` | `term` — search term |
| Earn | `delegated-pools` / `pools` | — |

`wallet` and its `wallet-historic-*` variants are only meaningful for a connected (or explicitly viewed) account; without one, the page opens on `atomic-router`.

## Trade Tab

The Trade tab is the market list: every trading pair with its latest price and 24h change, sorted by activity. The search box (`Search pairs: BTC / USDC`) filters by symbol — type a pair that doesn't exist yet and you can create it from the base and quote assets. Opening a pair goes straight to the trading terminal.

![Trading pairs](./../../assets/exchange/02-portfolio/4.png)

## Swap Tab

The Swap tab exchanges one token for another along the best route. Enter the amount to pay on the **in** side, pick the tokens, and the router quotes the path — through liquidity pools or across the order book — before submitting. The slippage tolerance control caps how much price impact you accept.

The asset pickers don't require typing: the full asset catalog streams from the Exchange indexer and filters as you type, with your own funded assets ranked first.

Multi-chain tokens are labeled with their chain in the token pickers (`TAN USDC`, `SOL USDC`), so the synthetic unified form and the native form are never confused. Any variant works on either side: paying with a native variant is wrapped automatically by the market contract, and when the requested receive token is a native variant the router lands the swap on the unified asset and queues an additional 1:1 conversion step in the same execution plan, so the funds arrive as the selected native token, ready to withdraw to that chain. A pair of the unified asset and its own native variant (for example `TAN USDC` → `SOL USDC`) trades 1:1 without going through the book at all — it is quoted as a plain zero-fee swap card.

![Swap tab](./../../assets/exchange/02-portfolio/2.png)

### Atomic Swaps

*Atomic swap* books a cross-chain exchange: choose the pay asset and the receive asset across any two chains, the amount, the slippage bound and your destination address. The booking is tracked on `/swap/<booking>` through the **Booked → Paid → Executed** stepper: pay the quoted deposit amount to the vault deposit address (QR code and copy button on the card; an external wallet can be connected to pay directly), the deposit is confirmed, the swap executes on Tangent, and the payout is sent to your external address. Booking history with live status is listed below the form.

![Atomic swap booking](./../../assets/exchange/02-portfolio/5.png)

## Earn Tab

The Earn tab lists **delegated liquidity** pools: concentrated positions held by delegated-liquidity (DLP) contracts, which anyone can fund. Each pool shows current value, APR/APY, 24h volume and the pool's swap fee rate — accrued to the liquidity providers, not to a manager; funding a pool delegates your assets into a range maintained by a public rebalancing strategy, and the position shows up on the Balance tab. Your funds stay in the contract as your own share entry: withdrawals are direct calls you sign yourself, and no account — including the strategy account — can gate or move them. The Earn cards are for **deposits only** — each card says so and links to the Balance tab, where the position can also be withdrawn. The `pools` view additionally lists self-managed liquidity positions on the markets, which you can copy the composition of.

![Earn tab](./../../assets/exchange/02-portfolio/3.png)

## Balance Tab

The Balance tab is the account dashboard:

- **Total worth header** — overall portfolio value in the display currency with a P&L toggle (*today* vs. *total*) and a refresh control; balances update live from the indexer and the node.
- **Asset list** — every holding with amount, market value and P&L; a lock marker on a row exposes the split between locked and available amounts. Multi-variant tokens (for example the same stablecoin on different chains) appear as **unified assets** with a `Wrap` action: wrap 1:1 into the unified form to trade them as one, unwrap back at any time without fees. *Receive* bridges more of an asset in through the vaults.
- **Delegated liquidity** — your funded delegated pools, with a `History` toggle for withdrawn positions. Opening a position gives explicit `Add funds` / `Withdraw` actions. A withdrawal picks what you `End up with`: both assets in amounts you set, or **everything as one asset** — the other side of the position is then swapped at the market rate inside the same execution plan, and the amount slider turns red past what the market can absorb.
- **Liquidity pools** — your own LP positions, active and closed.
- **Open orders** — live orders placed from the terminal, with a `History` toggle for settled and cancelled ones.

![Balance tab](./../../assets/exchange/02-portfolio/1.png)

Everything on this tab is on-chain truth; USD values and estimates come from the DEX indexer.

## Navigating

1. Check the **Balance** tab for total value and locked balance.
2. Use **Trade** to find markets and **Swap** for instant routes.
3. Provide liquidity from **Earn** (delegated) or the terminal's LP maker (self-managed).
4. Track orders in the Balance tab's open orders section.
