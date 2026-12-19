# Architecture

This page maps the system from the ground up so the rest of the documentation has a place to hang. Each component links to its own detailed page.

## The stack

```mermaid
flowchart TD
    subgraph Consensus["Consensus & Blocks"]
        VDF[Sequential PoW / VDF]
        PO[PoS producer selection]
        BLK[Block production & fork resolution]
    end
    subgraph State["State"]
        ACC[Account mini-databases]
        ROOT[Merkle state / tx / receipt roots]
        ST[Storage engines: chain / mempool / superchain]
    end
    subgraph Exec["Execution"]
        VM[AngelScript VM]
        PRG[Immutable programs]
    end
    subgraph Cross["Cross-chain"]
        BR[Bridge committees]
        ATT[Attestations]
        SC[Superchain scanners]
    end
    subgraph Access["Access"]
        RPC[Validator RPC]
        WS[WebSocket subscriptions]
    end
    VDF --> BLK
    PO --> BLK
    BLK --> State
    BLK --> Exec
    Cross --> BLK
    BLK --> Access
```

## Core components

- **Consensus** — a hybrid of proof-of-stake producer selection and sequential proof-of-work (a Verifiable Delay Function) that gives the chain a fork-choice weight without committee communication. See [Consensus](../02-consensus/index.md).
- **State model** — every account is a small database; the whole state commits to a Merkle root every block so any node (or light client) can verify a value's inclusion. See [State](../03-state/index.md).
- **Execution** — programs are deterministic AngelScript compiled to bytecode, immutable once deployed. See [Programs](../06-programs/index.md).
- **Accounts & identities** — keys, addresses, nonces, and the extra routing/witness addresses used for bridging. See [Accounts](../04-accounts/index.md).
- **Transactions** — a typed, state-changing message that is itself a native contract; carries the gas model and emits an event log. See [Transactions](../05-transactions/index.md).
- **Bridge committees** — staked MPC groups that custody external assets and settle deposits/withdrawals through attestations. See [Bridges](../07-bridge/index.md).
- **Cryptography** — hashing, encodings, single-key signatures, and the multi-party computation that signs without any member holding the full key. See [Cryptography](../08-cryptography/index.md).
- **Wire format** — the canonical binary encoding and the JSON-RPC extensions (`$uint256`, `$asset256`, …) that carry it. See [Wire Format](../10-wire-format.md).

## One block, end to end

```mermaid
sequenceDiagram
    participant U as User
    participant M as Mempool
    participant P as Producer
    participant N as Peers
    U->>M: submit signed transaction
    M-->>N: gossip to neighbors
    P->>P: select transactions, run VM
    P->>P: evaluate VDF, compute roots
    P-->>N: propose block
    N->>N: verify signatures, roots, VDF
    N-->>U: state root updated (confirmation)
```

1. A user signs a typed transaction locally and broadcasts it.
2. The mempool relays it; a selected producer includes it in the next block.
3. The producer executes every transaction through the VM, accumulating balances, state changes and the event log.
4. Roots (transactions, receipts, state) and the VDF proof are placed in the block header.
5. Peers re-execute, verify the roots and the proof, and extend their best chain.

## Key parameters at a glance

The consensus-critical constants live in the node's policy configuration. These are the load-bearing ones (see the linked pages for the full treatment):

| Parameter | Value | Meaning |
|-----------|-------|---------|
| Target block time | 12 s | `policy.pow.time` |
| Max block gas | 40,000,000 | `policy.block_gas_limit` |
| Committee size | up to 12 | `policy.production.max_per_block` |
| Producer stake (min) | 12 TAN | `policy.production.min_stake_value` |
| Attestation stake (min) | 900 TAN | `policy.attestation.min_stake_value` |
| Participation stake (min) | 2,700 TAN | `policy.participation.min_stake_value` |
| Bridge committee size | 7–23 | `policy.participation.{min,max}_per_account` |
| Coinbase | 1.2 TAN (40 in genesis epoch) | `policy.emission.*` |
| Token | TAN | `policy.token` |

!!! note
    Values above are consensus defaults. Operators configure node behavior (ports, caches, peers) separately — see [Node Configuration](../../node/02-config.md).
