# Deposit Lifecycle

A deposit moves an asset **from an external chain into** a Tangent account. The exact steps depend on the chain's **routing policy**, but the shape is: get an address → send to it → attestation credits your account.

## The general flow

```mermaid
sequenceDiagram
    participant U as User
    participant B as Bridge (attester/participants)
    participant EXT as External chain
    U->>B: route (request deposit address)
    B-->>U: bind (address created)
    U->>EXT: send asset to that address
    EXT->>B: transaction observed
    B->>B: attestate (mint/credit)
    B-->>U: balance credited on Tangent
```

1. **Route** — the user requests a deposit address (a `route` transaction). The committee creates the off-chain address.
2. **Bind** — the committee confirms the created address (a `bind` transaction), associating it with the account.
3. **Fund** — the user sends the asset to that external address from any wallet.
4. **Attestation → credit** — the bridge observes the external transaction and `attestate`s it, crediting the user's Tangent balance after the chain's required confirmations.

The credit itself takes the vault's confirmation time (chain block time × required confirmations), shown in the app as the vault ETA.

## Routing policies

Not all chains deposit the same way. The vault's **routing policy** determines the steps:

| Policy | Chains | Deposit behavior |
|--------|--------|------------------|
| **memo** | XRP, XLM, … | Send to the vault address **and include your memo/destination tag** — without it the payment cannot be attributed to you. |
| **account (EVM-style)** | Ethereum & EVM chains | The main flow is **WalletConnect with memo**: pay from a connected wallet so the deposit is attributable without a claim step. Alternatively, register a **sender address** on-chain first. |
| **utxo** | Bitcoin, Litecoin, … | Claim a dedicated deposit address with one free on-chain transaction; it is yours forever. |

!!! warning "Memo is not optional"
    On memo-policy chains, sending without the memo/destination tag makes the deposit unattributable. The app shows the memo alongside the address and warns explicitly. See [Vaults page](../../app/05-bridges.md).

## Claiming a deposit address (account-policy chains)

On account-policy chains, deposits are credited **only from registered sender addresses** — transfers from anyone else are ignored. Two paths:

- **WalletConnect** — connect the wallet you will send *from*; the deposit carries your memo and needs no prior on-chain action, so a brand-new account can deposit without ever touching the chain directly.
- **Sender registration** — register the sending address with one small on-chain action; afterward the shared vault master address appears.

## Which vault serves your deposit

The deposit address you are shown is drawn from the chain's healthiest vaults. The app selects among the **highest-security** instances, then from the five least-filled of those, at **random** — spreading deposits across the committee rather than concentrating on one vault.

```mermaid
flowchart TD
    A[All vaults for the asset] --> B[Highest security level]
    B --> C[5 lowest-liquidity of those]
    C --> D[Random pick → your deposit address]
```

For **non-account-policy** networks, once you claim an address it stays associated with a specific vault and does not change. For **account-policy** networks there is no owned off-chain address, so the "best vault" is effectively chosen per operation and the master address shown can vary between page loads. See [Vaults page](../../app/05-bridges.md).

## Cost

Claims and route/bind are free to submit (commitment transactions). You pay the external chain's own fee to send the funds; Tangent credits the deposit without a separate inbound fee.

## See also

- [Withdraw lifecycle](withdraw-lifecycle.md)
- [Witness & attestation](witness-and-attestation.md)
- [Bridges overview](index.md)
- [Chain adapters](chain-adapters.md)
