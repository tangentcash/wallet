# State Model

Tangent is best understood not as a ledger but as a **distributed state machine**: a global data structure that transitions deterministically from one block to the next. This page describes the shape of that state.

## Accounts as mini-databases

The unit of state is the **account**. Each account is a small database that can hold several kinds of data:

- **Asset balances** — how much of each asset the account holds, with locked/reserve accounting.
- **Program storage** — named, structured storage belonging to a smart contract attached to the account.
- **Governance records** — block-production, participation and attestation records.
- **A nonce** — a strictly increasing counter preventing replay.

There is no separate "contract address space": a program *is* an account with executable code, and its storage lives in the same account database.

```mermaid
classDiagram
    class Account {
        nonce
        balances[]
        program?
        storage (uniform/multiform)
        governance records
    }
    class Balance { asset, value, locked, reserve }
    class Program { bytecode, code hash }
    class Governance { production, participation, attestations }
    Account "1" --> "*" Balance
    Account "1" --> "0..1" Program
    Account "1" --> "*" Governance
```

## State records

The on-chain state is composed of typed records, each addressable by account and a row/column key. The main families:

| Family | Records | Holds |
|--------|---------|-------|
| **Account** | `account_balance`, `account_nonce`, `account_program`, `account_uniform`, `account_multiform` | balances, counter, program binding, generic storage |
| **Validator** | `validator_production`, `validator_participation`, `validator_attestation` (+ reward variants) | governance roles and accrued rewards |
| **Bridge** | `bridge_instance`, `bridge_balance`, `bridge_account`, `bridge_queue`, `bridge_ref` | vault instances, balances, accounts, queues |
| **Witness** | `witness_account`, `witness_asset`, `witness_event`, `witness_transaction`, `witness_program` | cross-chain observation records |

Two generic shapes expose arbitrary account storage over RPC:

- **Uniform** — a single record keyed by one index.
- **Multiform** — a record addressed by a column *and* a row (a small table inside the account).

See [Wire Format](../10-wire-format.md) for how these are encoded and [the RPC reference](../../node/services/03-rpc-reference.md) for the `getaccountmultiform` / `getaccountuniform` family.

## State transitions

A block applies an ordered sequence of transactions. Each transaction is validated (signature, nonce, gas) and executed, producing state changes and a receipt. Applying the block's transactions in order to the prior state root yields the new state root — deterministically, on every node.

```mermaid
flowchart LR
    A[State root N] -->|tx 1| B[intermediate]
    B -->|tx 2| C[intermediate]
    C -->|tx k| D[State root N+1]
    D --> E[commit roots to block header]
```

Because execution is deterministic, any node that replays the same transactions over the same prior state reaches the same new root. That is what makes [Merkle roots](merkle-and-roots.md) meaningful: they let a node (or a light client) confirm it agrees with the network about a single value without trusting a peer.

## World state root

Beyond the per-block state root, the node can compute a **world state root** — a Merkle tree over all live world-state hashes. This supports inclusion proofs for arbitrary live state (`proveworldstatehash`) and is an auditing/verification aid rather than part of per-block finality. These are administrative RPC operations (full storage scans).

!!! info "Immutability within a block"
    Within a single block, transactions apply in a fixed order and cannot observe each other's results out of turn. Cross-block, only the committed root is visible to peers until they re-execute and agree.

## See also

- [Merkle roots & proofs](merkle-and-roots.md)
- [Storage engines](storage-engines.md)
- [Accounts](../04-accounts/index.md)
- [Transactions & execution](../05-transactions/index.md)
