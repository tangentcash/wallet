# Withdraw Lifecycle

A withdrawal moves an asset **from Tangent out to an external address**. Unlike deposits, withdrawals run through a request/response protocol with a built-in dispute path, because custody of the outgoing value must change hands safely.

## The flow

```mermaid
sequenceDiagram
    participant U as User
    participant B as Bridge (attester/participants)
    participant EXT as External chain
    U->>B: withdraw (destination, amount)
    B->>EXT: build + broadcast payout tx
    B-->>U: broadcast (reports external tx id)
    EXT->>B: payout confirmed
    B-->>U: attestate (confirms result)
    Note over U,B: if broadcast claims success but no tx found,<br/>after the window → anticast
```

1. **Withdraw** — the user submits a `withdraw` transaction: destination address on the external chain (plus memo/tag for memo chains), amount, and the vault's fee (paid in the destination chain's native token). This is a paid request.
2. **Broadcast** — the committee builds the payout, sends it on the external chain, and submits a `broadcast` transaction reporting the external transaction id or the failure.
3. **Attestation** — once the payout is confirmed, an `attestate` confirms the result and the burn is finalized.
4. **Anticast (dispute)** — if something is wrong, see below.

## Choosing the vault

In the app, when you send an external-chain asset the vault is chosen for you: among instances with enough liquidity **and** enough of your native balance to cover the fee, the **lowest fee rate** wins; if none qualify, the most liquid vault is used. This balances cost against the ability to actually complete the payout. See [Vaults page](../../app/05-bridges.md).

## Fees

The withdrawal fee is deducted by the vault signers and paid in the **destination chain's native token**. The fee is shown on the form before you confirm. The split between attester, participants and confirmers is described in [Bridges overview](index.md#revenue).

## Anticast

An **anticast** is a protest that re-mints the user's funds when a withdrawal goes wrong — specifically, when a `broadcast` reported success but no matching external transaction can be found, or another severe bridge error occurred.

```mermaid
flowchart TD
    A["broadcast says 'sent'"] --> B{External tx found?}
    B -- yes --> C[Normal: attestate confirms]
    B -- no, within window --> D[wait for confirmation]
    D --> E{attestate within 48h?}
    E -- yes --> C
    E -- no --> F["eligible: anticast<br/>re-mints funds to user"]
```

Key rules:

- Every withdrawal must be confirmed by an **`attestate`**.
- If no confirmation arrives within the **attestation confirmation window (48 hours by default)**, the user becomes eligible to file an anticast.
- The anticast re-mints the withdrawn funds back to the user, undoing the phantom burn — because the value never actually left.

!!! warning "Anticast is a safety valve, not a feature to plan on"
    Anticast exists to recover funds from broken broadcasts. It requires waiting out the time-lock. Healthy withdrawals are confirmed by attestation long before this.

## Time-locks and queues

Withdrawal requests enter the vault's **queue** (`bridge_queue`) and are processed by the committee. A request that hits its time-lock without payout is resolved on-chain through the vault's own rules (and, for a misbehaving participant, a [migration](index.md#participant-migration)). The app shows the exit in your transaction history once broadcast.

## Failure modes

| Situation | Outcome |
|-----------|---------|
| Not enough native balance to cover the vault fee | Vault is skipped during selection; no fee to lose |
| Committee participant at fault | `migrate` replaces them (quorum 2N+2/3) |
| Broadcast success but no external tx, past window | `anticast` re-mints funds |
| Request stuck past time-lock | Resolved on-chain via vault rules |

## See also

- [Deposit lifecycle](deposit-lifecycle.md)
- [Witness & attestation](witness-and-attestation.md)
- [Transaction types](../05-transactions/types.md)
- [Bridges overview](index.md)
