# Account

The account page (`/account`, or `/account/<address>` for any other account) shows the selected account's balance, its addresses, on-chain participation records and a live transaction feed.

## Header

The chip in the top-left carries the account avatar, the shortened address and — when the signing key is not loaded — a `LOCKED` badge. Clicking it opens the account sheet:

- A list of all accounts on this device; switching happens instantly (`full control` for keys you hold, `watch control` for watch-only entries). The *next unused key* row derives the following account of the current seed.
- **Unlock / Lock wallet account** — load the key for signing, or drop it from memory; on a device without a wallet the row becomes *Create or import a wallet*.
- **Show verified assets / Show unverified assets** — hide or show assets outside the verified list.
- **Copy my address**.
- **Import or watch account** — when browsing someone else's page, import it as watch-only.
- **Display asset** — the currency every price in the app is quoted in (fiat currencies and major coins). The choice is remembered per device and used by the server to pre-render prices.

The magnifier on the right opens the global finder: addresses, blocks, transactions, programs and asset handles all route to their page. Below the header sits the account summary — total worth in the display currency with the 24-hour change, and a refresh control that re-pulls balances on demand.

![Account sheet](./../assets/06-account/2.png)

## Main Tabs

### Address

The Address tab lists the addresses that identify you on each chain:

- **Network address** — your Tangent account address.
- **Routing address** (green) — additional addresses owned by your account, used to route or withdraw assets.
- **Vault funding address** (blue `VAULT` badge) — deposit addresses owned by bridge vaults; sending here credits your Tangent account after confirmations. Chains that require a memo/destination tag (XRP, XLM…) show it alongside.

Clicking a row opens the address with its QR code, purpose and a copy button; the view also lets you jump between your addresses.

![Address list](./../assets/06-account/1.png)

The address list: one row per identity group, badged by purpose.

![Address QR view](./../assets/06-account/3.png)

A single address: scannable QR, variant selector and one-tap copy.

Assets that bridge through a vault show a `VAULTS` button that opens the Vaults view for that blockchain.

### Balance

The Balance tab lists every asset with a balance: icon, name, amount, fiat value and provenance badges (`verified`, `bridged`). The percentage under the amount is the **unlocked share** — the part of your total holding not locked by orders, pools or stakes; hovering the row reveals the locked and reserve values.

![Balance tab](./../assets/06-account/4.png)

The filter button switches the list between all assets and a per-network view.

### Data

The Data tab reports the account's on-chain roles:

- **Block production** — production status, the block it was set in, the staked amount and accumulated rewards.
- **Vault participation** — committee membership: `ACTIVE`/`OFFLINE`, the activation block and the participation stake.
- **Vault attestation** — one card per attested blockchain with its status, block and stake.

An account without contracts, production or vault records shows a clean *No on-chain data* state. The **Staking** action on the balance tab opens the network participation composer (production, participation, attestations, vault allocation, migrations — see the [Payment Page](09-payments.md)).

![Data tab](./../assets/06-account/7.png)

## Transaction List

Below the tabs is the account's transaction feed — everything that affected the account, whether you sent it or not. Pending (mempool) transactions appear first, before finalized ones. Each entry is collapsed to the net balance changes of your account; clicking it expands the full transaction element with status, block, confirmations, gas and calldata (see the [Transaction page](07-transaction.md)).
