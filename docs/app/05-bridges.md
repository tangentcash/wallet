# Vaults & Bridges

Assets from external blockchains enter and leave Tangent through **vaults** — on-chain bridge committees that hold the custody and pay out withdrawals. The receive desk (`/receive`) is where deposits are claimed; the *Receive* action on the Home page, the account page and an asset's popup opens it for the right network automatically. Sending — both on-chain transfers and cross-chain withdrawals — is composed on the approval page (`/approve?compose=send`), opened from the *Send* action; the composed transaction flows straight into the same review-and-sign screen.

The page carries the focused network in the URL — `?asset=<id>` (a hex id or a handle; `0x0` is the native TAN) — so any state is shareable and undoable through browser history.

## Choosing a network

The page opens with a list of every supported external chain plus the native TAN, sorted alphabetically. Pick one and the receive panel for that chain appears; a *Change network* link under the confirmation hint returns to the list. No chain is preselected.

![Vaults: select a network first](./../assets/05-bridges/1.png)

## Receiving

The receive panel adapts to the selected chain:

- **Native TAN** — shows your own Tangent account address directly. There is no vault for the native coin; send straight to your address.
- **Memo chains** (XRP, XLM, …) — shows a vault funding address **and** your memo/destination tag. Send both; without the memo a payment cannot be attributed to you.
- **Other external chains** — press **Claim deposit address** to reserve an address with *one free on-chain transaction*, then it is yours forever and deposits credit automatically after the chain's confirmations.
- **Account-policy chains** (EVM-style) — the main flow is **WalletConnect**: connect the wallet you will send *from* and pay with your memo, which credits your account with no claim step and no on-chain action — a brand-new account can deposit without ever touching the chain directly. The fallback link (*No WalletConnect? Add a sender address*) registers the sender address on-chain with one small transaction, after which the shared vault master address is shown; deposits to it are credited **only** from registered sender addresses.

Each chain row notes the expected confirmation window (chain block time × required confirmations) and flags chains that are very slow or need a memo. Active vaults for an asset can also be browsed read-only on the explorer's Vaults feed (`/explorer?view=vaults`), where each card shows the vault hash, its address on the external chain, committee size, withdrawal fee, queue length and total value locked.

![Vaults in receive mode](./../assets/05-bridges/2.png)

The deposit address you are shown comes from the chain's healthiest vaults: among the highest-security instances the app picks from the five least-filled ones at random, spreading deposits across the committee.

## Sending

Sending lives in the **Send** dialog — opened from the account page, the wallet's *Send* action or an asset's popup (with that asset preselected). It routes the transfer by the destination you type, so there is nothing to switch:

- A **Tangent address** (or more than one payment row, or a TAN-based asset) is an ordinary **on-chain transfer** to another Tangent account — the same flow as *Transfer & actions*.
- A single **external-chain address** with a foreign asset becomes a **vault withdrawal**: the vault is chosen for you (among instances with enough liquidity and enough of your native balance to cover the fee, the **lowest fee rate** wins; if none qualify, the most liquid vault is used), the fee row shows the fixed **vault fee** or a relayer **quote** to pick from, and after signing the request enters the vault queue — the committee pays out to your external address and the exit appears in your transaction history.

![Vaults in send mode](./../assets/05-bridges/3.png)

## When a Vault Misbehaves

If a vault's relay transaction failed because of a specific participant, the network participation composer (*Staking → Migrations*) lets vault members submit a migration that swaps the faulty member out so the vault can continue. Withdrawal requests that hit their time-lock without payout are resolved on-chain through the vault's own rules.
