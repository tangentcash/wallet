# Witness & Attestation

A bridge's core problem: something happened on an **external** chain, and Tangent must learn about it in a way it can verify. The **witness** and **attestation** machinery is how off-chain facts become on-chain truth.

## Witness records

The witness subsystem records what the bridge observed on external chains. These are the state record families (see [State model](../03-state/index.md)):

| Record | Captures |
|--------|----------|
| `witness_asset` | The external-chain asset being bridged |
| `witness_transaction` | An observed off-chain transaction (id, block, …) |
| `witness_event` | A bridging event tied to a transaction hash |
| `witness_account` | An account's witness/binding addresses (by purpose) |
| `witness_program` | The witness program that verifies a chain's proofs |

Over RPC these are queryable directly — `getwitnesstransaction`, `getwitnessevent`, `getwitnessaccount…` — so a client can confirm exactly what the bridge recorded about a given off-chain transaction. See [RPC reference](../../node/services/03-rpc-reference.md).

## Witness account purposes

A `witness_account` is an address associated with an account for a bridging purpose. The purposes are:

- **`witness`** — the general witness address.
- **`router`** — the routing address used to route or withdraw assets.
- **`custodian`** — a custody-related address.
- **`bridge`** — the bridge/vault deposit address.

These map to the routing/vault-funding addresses shown in the app's [Vaults page](../../app/05-bridges.md).

## Attestation

An **attestation** (`attestate` transaction) is the on-chain proof of an off-chain transaction, attested by one or more validators. It carries the external transaction id, block number and related fields, and it is the transaction that **mints or burns** the bridged token according to bridge rules.

```mermaid
sequenceDiagram
    participant EXT as External chain
    participant ATT as Attester
    participant TAN as Tangent
    EXT->>ATT: transaction observed
    ATT->>TAN: attestate(tx id, block, ...)
    TAN->>TAN: verify against witness, mint/burn
    TAN-->>ATT: credit recorded
```

### Why attestations pay no fee

`attestate` is a **commitment transaction**: the attester's cost is the 900-TAN stake and the operation fee share, not a per-transaction fee. Commitment transactions are exempt from gas fees by design (see [Transactions](../05-transactions/index.md#two-categories)).

### Attestation consensus

An attestation is accepted on a **consensus threshold** of 70% (`attestation.consensus_threshold`) of the relevant attester set, and each operation observes between `min_per_transaction` (4) and `max_per_transaction` (32) confirmations from the external chain before it is trusted. If an attester misbehaves, the stake-penalty threshold (`attestation.stake_penalty_threshold` = 0.1) governs slashing.

!!! info "Confirmations are chain-specific"
    The number of external confirmations required and the confirmation window differ per chain (see [Chain adapters](chain-adapters.md)). The app surfaces an expected credit time per chain.

## Preattestations

Before an attestation is final, the mempool can carry **preattestations** — partial attestations not yet aggregated into a finalized `attestate`. Clients query them (`getmempoolpreattestations`, optionally filtered by transaction id, addresses or memo account) to show in-flight bridge activity before it settles on-chain.

## The confirmation window

Attestations run on a time budget: the **attestation confirmation window is 48 hours** (`attestation.confirmation_time`) by default. If a withdrawal's `broadcast` is not confirmed by an `attestate` within this window, the user becomes eligible to recover funds via an [anticast](withdraw-lifecycle.md#anticast).

## See also

- [Deposit lifecycle](deposit-lifecycle.md)
- [Withdraw lifecycle](withdraw-lifecycle.md)
- [Bridges overview](index.md)
- [Chain adapters](chain-adapters.md)
