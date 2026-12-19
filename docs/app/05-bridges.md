# Vaults & Bridges

Assets from external blockchains enter and leave Tangent through **vaults** — on-chain bridge committees that hold the custody and pay out withdrawals. The Vaults page (`/vault`) is the bridge desk; the *Top-up* and *Send* actions on the Home page and the account page open it for the right asset automatically.

The page carries the direction and asset in the URL — `?direction=receive` / `?direction=send` and `?asset=<id>` (a hex id or a handle; `0x0` is the native TAN) — so any state is shareable and undoable through browser history.

## The combined control

A single pill at the top looks like a segmented **Top-up / Send** switch but behaves as two different controls:

- **Top-up** (left) is a **network dropdown**. It lists every supported external chain plus the native TAN, sorted alphabetically; pick one and the page switches into receive mode scoped to that chain. A *No network* row clears the selection back to the empty *Select a network* state.
- **Send** (right) is a **mode switch** into withdrawal mode.

No chain is preselected — the page opens with no network until you choose one from the Top-up dropdown.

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

In **Send** mode the page lists everything you can move out **across all chains at once** — every asset with a positive balance, native coins and bridged tokens alike, grouped by chain — so you never have to pick a network first. When nothing is sendable, the list falls back to zero-balance native-coin rows (BTC, ETH and the rest) so you can see what would appear once funded.

Clicking an asset row opens the right composer for that asset:

- **External-chain asset** → the **Withdraw** dialog: a **destination address** on the external blockchain (memo/destination-tag fields appear for memo chains), an **amount** with a `MAX` shortcut, and the **vault fee** deducted by the signers (paid in the destination chain's native token, shown before you confirm). The vault is chosen for you: among instances with enough liquidity and enough of your native balance to cover the fee, the **lowest fee rate** wins; if none qualify, the most liquid vault is used. Sign with your password and the request enters the vault queue; the committee pays out to your external address and the exit appears in your transaction history.

  ![Vaults in send mode](./../assets/05-bridges/3.png)

- **TAN-based asset** → the **Pay** transfer composer with that asset preselected. These are ordinary on-chain transfers to another Tangent account, not bridge withdrawals, so they use the same flow as *Transfer & actions*.

## When a Vault Misbehaves

If a vault's relay transaction failed because of a specific participant, the account data composer (*Data → Modify account data → Migrations*) lets vault members submit a migration that swaps the faulty member out so the vault can continue. Withdrawal requests that hit their time-lock without payout are resolved on-chain through the vault's own rules.
