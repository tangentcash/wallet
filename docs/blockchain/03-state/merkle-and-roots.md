# Merkle Roots & Proofs

Every block commits to its contents with Merkle roots. This is what lets the network — and light clients — verify a specific transaction, receipt or state value without re-downloading or re-executing everything.

## The three roots

The block header carries three Merkle roots. Each is a **transition** commitment: a Merkle tree whose first leaf is the *parent block's* root for that same field, followed by the entries this block added. So a header root commits to *"the previous root + what changed here"*, not to a set assembled from scratch:

$$
\text{root}_N = \text{Merkle}\big(\text{root}_{N-1},\; e_1,\; e_2, \dots, e_k\big)
$$

| Root | Commits to the transition into… | Header field |
|------|--------------------------------|--------------|
| **Transaction root** | this block's transactions — parent tx root + new tx hashes | `transaction_root` |
| **Receipt root** | this block's receipts — parent receipt root + new receipt hashes | `receipt_root` |
| **State root** | the **world-state transition** — parent state root + this block's state changes | `state_root` |

!!! important "State root ≠ world state root"
    The header's `state_root` is a **world state transition root**: it records *how the state root became what it is now* — the parent state root chained with the state changes this block applied. It is **not** a Merkle tree over the entire live world state. A root over **all live world-state hashes** is a separate, on-demand computation — see [State root vs. world state root](#state-root-vs-world-state-root).

```mermaid
flowchart TD
    subgraph Block
        PTX[parent transaction_root] -->|leaf 0| TR[transaction_root]
        TXs[Tx 1..n] --> TR
        PR[parent receipt_root] -->|leaf 0| RR[receipt_root]
        RCs[Receipts] --> RR
        PSR[parent state_root] -->|leaf 0| SR[state_root]
        ST[State changes] --> SR
    end
    TR --> H[Block header]
    RR --> H
    SR --> H
    H --> P[Producer proof / signature]
```

## Merkle inclusion

A Merkle tree commits to a set with a single hash. To prove an item belongs, you provide a **branch path** (the sibling hashes along the route from the leaf to the root); anyone can recompute the root from item + path and compare.

The node maintains the transaction, receipt and state trees for a block and exposes lookups by leaf hash — `find_transaction`, `find_receipt`, `find_state` — returning the branch path. Over RPC these correspond to the `getblockproofbynumber` / `getblockproofbyhash` operations, which can include transaction, receipt and state proofs on demand.

```mermaid
flowchart LR
    L["Leaf (tx hash)"] --> A[hash w/ sibling]
    A --> B[hash w/ sibling]
    B --> R[root]
    S1[sibling] -.-> A
    S2[sibling] -.-> B
    R -->|compare| HDR[root in header]
```

## Why three separate roots

Keeping transactions, receipts and state in separate trees lets a consumer prove exactly the fact it needs:

- **Did my transaction get in?** Prove inclusion in that block's transaction root.
- **What did it do?** Fetch and prove the receipt against that block's receipt root.
- **What changed in state?** Prove a state-change entry against that block's state (transition) root.
- **What is my balance right now?** That is a *live* fact, so prove a live state hash under the **world state root** — see below.

A consumer that only cares about one of these never needs the other trees, and vice versa.

## State root vs. world state root

Two different roots are easy to conflate:

| | Header **state root** | **World state root** |
|---|----------------------|----------------------|
| Is a tree over | `parent state_root` + this block's state-change hashes | **all live world-state hashes** |
| Records | *how the state became what it is now* (the transition) | *what the entire state is right now* |
| Computed | once per block, part of finality | **on demand**, by a full storage scan |
| Cost | O(changes in this block) | O(every live state entry) — expensive |
| Exposed via | block header / `getblock…` | `worldstateroot`, `buildworldstateroot`, `proveworldstatehash` |

Because each header root chains the parent root, walking the chain of header state roots from genesis replays every transition. The **live** set at a given height is the result of applying those transitions; a full-scan **world state root** collapses that live set into a single commitment, used for auditing and for inclusion proofs of arbitrary live state (`proveworldstatehash`). It is an auditing/verification aid, not part of per-block finality.

!!! note "Transition count"
    The block also carries `transition_count` — the number of state changes it applied — which is the count of state-change leaves folded into the state root.

## Chain weight and absolute work

Separate from the Merkle roots, the header carries **absolute work** — the cumulative sequential work of the chain through this block. Fork choice compares absolute work, not block height or arrival time. Because the work comes from the [VDF](../02-consensus/vdf-and-difficulty.md), an attacker rewriting history must redo sequential work block after block; a heavier alternative is required to win.

!!! note "Checkpoints"
    The header also tracks a **checkpoint** (`block_checkpoint`, `checkpoint_block_number`). Checkpoints bound how far the node reorganizes by default; deep reorgs past the checkpoint are the opt-in `consensus.reorganizable` behavior. See [Node Configuration](../../node/02-config.md).

## Light-client implications

A light client that trusts a recent header can verify any claim the roots cover by checking a branch path:

1. Trust a header (its producer proof + accumulated work).
2. Receive a value plus its Merkle branch.
3. Recompute the relevant root and compare to the header.

No trust in the serving node is required — the root is the authority.

## See also

- [State model](index.md)
- [Consensus](../02-consensus/index.md) — how roots are agreed
- [Storage engines](storage-engines.md) — where the data lives
- [RPC reference](../../node/services/03-rpc-reference.md) — proof operations
