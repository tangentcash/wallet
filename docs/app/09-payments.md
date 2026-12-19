# Transfers & Signing

Every transaction the network understands is composed in a dedicated dialog and finished on the **Approve** page. There is no single "payment screen" anymore — the composer that fits the action opens where you need it, and all of them converge on the same review-and-sign flow.

## Composers

### Transfer

The transfer dialog sends tokens to one or more accounts in a single transaction. It opens from the account page and from any *Send* action.

- **From** — the asset the transaction is paid from. This choice also decides which native token covers the network fee, so it must be an asset whose chain can pay gas.
- **Account** — the recipient address. Double-check it: the address decides where the tokens go.
- **Value** — the amount of the selected asset to send. Quick chips set `25%`, `50%` or `Remaining` — the latter fills the field with whatever balance is left after the other recipients and the fee, leaving nothing behind.

![Transfer form](./../assets/09-payments/1.png)

The `+` button appends another recipient block; `-` removes it. Every recipient gets its own address and value fields, and the `Remaining` chip accounts for the amounts already allocated to the others, so batch payouts of an exact total are a single transaction.

![Multiple recipients](./../assets/09-payments/4.png)

### Account Setup

The account setup composer is opened from *Data → Modify account data* on the account page and has five sections — **Production**, **Participation**, **Attestations**, **Vaults**, **Migrations**. Every control defaults to *unchanged*, so a setup transaction only alters what you explicitly touch, and multiple changes batch into one transaction.

- **Production** — `ENABLE`/`DISABLE` block production; enabling adds a **production stake** field — the TAN staked to qualify for producer duties and rewards.
- **Participation** — the same pattern for bridge committee membership: enable it and specify the **allocation** (with a `Full` shortcut to stake the whole balance).
- **Attestations** — add a per-blockchain attestation subwindow to set the attestation stake (and optional fee parameters) for attesting that chain's vault operations, or unlock a previous attestation to release the stake with its rewards.
- **Vaults** — *allocate a vault* for a chosen blockchain: set the **security level** — the number of participants required to run the vault — and the withdrawal **fee rate** in the chain's native token. Subwindows can be cancelled before review.
- **Migrations** — when a vault's relay transaction failed because of a specific participant, add a migration subwindow: enter the **failed transaction hash** and the **participant to replace**; the migration swaps the faulty member out so the vault can continue.

### Vault Deposits and Withdrawals

Claim-address registration and withdrawals reuse dedicated dialogs — see the [Bridges page](05-bridges.md).

## Approve page

Every composer ends here: the transaction is packed into the page URL, decoded, simulated and signed. The Approve page also stands alone — paste a pre-built transaction (hex) or load it from a file, and it becomes reviewable and signable, with the paying asset from the file replaced by the asset you select, so approvals always align with the balances you actually hold.

### Review and Simulate

**Review action** validates and simulates the transaction first: the view updates with the simulation results — executed events, derived fields and the final fee — before anything is signed, so the summary reflects the real outcome. Context notes supplied by the caller are displayed above the form. Locked or watch-only wallets stop at a clear warning instead.

### Advanced Mode (PRO)

The PRO toggle in the header switches the form to advanced mode: custom **account nonce**, custom **gas price**, custom **gas limit** and a live **fee estimate**. Leaving fields on `Auto` lets the app estimate them at review time based on current network conditions.

![Advanced mode](./../assets/09-payments/10.png)

The `Auto` button on the fee opens a percentile menu — from `Fastest` (>95%) down to `Slowest` (>10%): higher percentiles mean faster inclusion, but a higher price.

When the custom gas ceiling approaches the transferred value the page warns that the fee could eat a large share of the payment.

### Sign and Broadcast

Confirming prompts for the wallet password, signs locally and broadcasts to the P2P network. The success view — **Transaction sent!** — shows the accepted transaction with its internal sub-transactions, and *Back to work* returns where you came from.

### Tips

- Verify every address before reviewing; transactions cannot be reversed.
- Use `Remaining` deliberately — it drains the balance, including what you might want for future fees.
- Only approve external transaction files from sources you control — you are signing raw intent.
- Stakes lock funds: size block production, participation and attestation stakes deliberately — higher stakes earn more but stay locked.
