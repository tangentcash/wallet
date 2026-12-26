# Pools

Pool cards appear on the **Balance** tab of the Home page — under **Liquidity pools** for positions you opened yourself and under **Delegated liquidity** for positions funded into delegated-liquidity (DLP) contracts — and the **Earn** page's **Liquidity pools** list lets you inspect every LP on the markets with the same expanded window. Collapsed, a card shows the pair, its type and your value; expanded, it opens the full Pool Window.

![Pool window](./../../assets/exchange/04-pool/1.png)

## Pool Window Fields

### General Information
- **Pair header** — the pair name (`ETHxUSDC`), the pool type badge (`MANUAL` for self-managed positions) and the strategy account label, with the position value and its deviation from the market price.
- **Primary asset / Secondary asset** — the two sides of the pair (Ethereum and TAN USD Coin in ETH/USDC).
- **Reference** — the internal pool ID assigned by the contract, in hex, copyable.
- **Status** — `Active (fully in range)`, `Partially active (out of range)` for concentrated pools whose range no longer contains the market price, or `Inactive` once closed.

### Price and Range
- **Spread** — the bid/ask quotes implied by the pool's current composition.
- **Price** — the pool's marginal price from the token ratio.
- **Price range** — for concentrated liquidity pools (CLP), the lower and upper bounds of your position.

### Reserves and Revenue
- **Per-asset reserve rows** — how much of each token the position currently holds (named by asset: *ETH reserve*, *USDC reserve*).
- **Fees** — trading fees accrued on top of the reserves, per token.
- **Revenue** — the estimated absolute revenue and the relative return of the position.

### Fee Structure
- **Fee rate** — the percentage taken from each swap routed through the pool and paid to liquidity providers.
- **Exit fee** — a protocol-level fee of the DEX contract, deducted from accrued revenue when the pool closes. Normally zero; non-zero values are set at the DEX contract level, like Uniswap's protocol fee.

## Delegated Pool Extras

Delegated positions — funds held by the DLP contract and redeemed by you directly from it — additionally show:

- **Your share** — your portion of the pool.
- **Fees earned (est.)** — your accrued share of trading fees.
- **TAN subsidy** — incentive rewards paid in TAN to depositors, if any.
- **Delegator account** — the strategy account maintaining the position's range (linked to its portfolio view). It holds no funds and cannot gate or perform withdrawals; its only power is repositioning the range within the contract's rules. The strategy is open-source (`delegator.ts` in the exchange project) — anyone can run it or fork the DLP contract with their own rules.

## Using the Pool Window

1. Identify the pool by its pair header and asset pair; on the Earn list use **Add liquidity using this LP** to open a position with the same composition.
2. Watch **Status** — an out-of-range concentrated position stops earning swap fees.
3. Compare **Price** against your **Price range** before adding or withdrawing.
4. Track reserves and revenue to judge performance, and factor any protocol exit fee into your timing.
