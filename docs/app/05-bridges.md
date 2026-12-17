# Vaults Page

Assets from external blockchains enter and leave Tangent through **vaults** — on-chain bridge committees that hold the custody and pay out withdrawals. The Vaults page (`/vault`) is the bridge desk; the *Top-up* and withdraw actions on the Home page and the account page open it for the right asset automatically.

## Modes

The page works in two directions, switchable at the top and encoded in the URL (`?direction=receive` / `?direction=send`):

- **Receive** — get bridged assets into your Tangent account.
- **Send** — withdraw assets back to the external blockchain.

Pick the blockchain in the selector to scope the page to one external chain — Bitcoin, Ethereum, Tron, Ripple, Litecoin, Cardano and the rest of the supported networks. Active vaults for an asset can also be browsed read-only on the explorer's Vaults feed (`/explorer?view=vaults`), where each card shows the vault hash, its address on the external chain, committee size, withdrawal fee, queue length and total value locked.

![Vaults: select a network first](./../assets/05-bridges/1.png)

## Receiving

Each asset row carries the address to send to. There are two kinds:

- **Vault funding address** (blue `VAULT` badge) — deposit addresses owned by the bridge vaults; sending here credits your Tangent account after the chain's confirmations. Chains that require a memo/destination tag (XRP, XLM…) show it alongside.
- **Routing address** (green) — additional addresses owned by your account, used to route or withdraw assets.

Claims are free to submit on-chain, but the credit itself takes the vault's confirmation time (chain block time × required confirmations, shown as the vault ETA).

![Vaults in receive mode](./../assets/05-bridges/2.png)

### Registering a Claim Address

The register action on a vault opens the **Pay** composer in register mode: provide an address you own on the external chain (for example your `ETH sender address`). Registering it up front lets you re-claim funds to your own address and enables direct sends through the vault.

## Sending

Withdrawals are composed in the **Withdraw** dialog, reached from the asset's row in *Send* mode:

![Vaults in send mode](./../assets/05-bridges/3.png)

- **Destination address** — your address on the external blockchain (memo/destination tag fields appear for chains that need them, such as XRP or XLM).
- **Amount** — how much to withdraw, with a `MAX` shortcut.
- **Vault fee** — the fee deducted by the vault signers, paid in the native token of the destination blockchain (shown on the form before you confirm).

Review the transaction, sign with your password, and the request enters the vault queue; the committee pays out to your external address, and the exit appears in your transaction history.

## When a Vault Misbehaves

If a vault's relay transaction failed because of a specific participant, the account data composer (*Data → Modify account data → Migrations*) lets vault members submit a migration that swaps the faulty member out so the vault can continue. Withdrawal requests that hit their time-lock without payout are resolved on-chain through the vault's own rules.
