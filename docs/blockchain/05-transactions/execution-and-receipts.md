# Execution & Receipts

Execution turns a validated transaction into state changes and an auditable record. This page follows one transaction from submission to receipt.

## Pipeline

```mermaid
flowchart TD
    S[Submit] --> V{Validate}
    V -->|signature| V1[recover sender]
    V -->|nonce| V2[matches next nonce]
    V -->|gas limit| V3[fits block + declared limit]
    V1 & V2 & V3 --> E[Execute type + calldata]
    E --> G[Charge gas used]
    G --> RC[Receipt + event log]
    RC --> RT[folded into state / tx / receipt roots]
```

1. **Validation** — recover the sender from the signature, check the nonce, and confirm the gas limit is sane. A failure here rejects the transaction before execution.
2. **Execution** — the type-specific body runs (a transfer moves balances; a call enters the VM; a setup updates governance; a bridge request records state). Each step consumes gas.
3. **Charging** — gas used is deducted from the paying asset at the gas price.
4. **Receipt** — the transaction produces a receipt capturing the outcome and the **event log**.

## Finalized vs reverted

- **Finalized** — executed successfully; the receipt records state changes, gas used and the fee paid.
- **Reverted** — execution failed partway. Gas consumed up to the failure is still charged (work happened); state changes are rolled back, and the failure reason is recorded.
- **In mempool** — accepted and relayed, not yet in a block.

## Event logs

Every transaction emits an **event log**: an ordered list of events describing what happened — transfers, order fills, vault movements, state notices. Together with the calldata it makes a transaction fully auditable: an indexer reconstructs market activity, balance deltas and bridge events purely from logs.

| Log consumers use events for | Example event |
|------------------------------|---------------|
| Balance/history views | transfer credits/debits |
| DEX indexer | order fills, pushes, pulls |
| Bridge tracking | deposit/withdraw movements |

The DEX's live feeds (trades, book updates) are derived from these emitted events; see [Exchange: trading](../../app/exchange/06-trading.md).

## Receipts and the receipt root

A block collects all its receipts into the **receipt root** (a Merkle commitment). A consumer can prove a specific transaction's receipt against the block header without trusting the node that served it. See [Merkle Roots](../03-state/merkle-and-roots.md).

## Sub-transactions and rollups

A **rollup** transaction bundles several transactions into one execution. The rollup produces its own receipt plus receipts for the internal (sub-)transactions, and the internal transactions are indexed separately when `storage.transaction_history` is on, so an account's full activity — including transactions inside rollups — remains queryable.

```mermaid
flowchart LR
    R[Rollup tx] --> t1[sub-tx 1]
    R --> t2[sub-tx 2]
    R --> t3[sub-tx 3]
    t1 --> R1[receipt]
    t2 --> R2[receipt]
    t3 --> R3[receipt]
    R --> RR[rollup receipt]
```

This is what lets a rollup pay fees from one account while transferring assets from another, as one atomic on-chain action.

!!! note "Determinism"
    Because execution is deterministic, every node that re-runs the same transactions over the same state produces identical receipts and the same receipt root. Disagreement means a bug or an invalid block, never a race.

## See also

- [Transactions](index.md) and [Gas & Fees](gas-and-fees.md)
- [Merkle roots](../03-state/merkle-and-roots.md)
- [Transaction page (app)](../../app/07-transaction.md) — how receipts are shown to users
