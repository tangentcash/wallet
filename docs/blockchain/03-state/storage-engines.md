# Storage Engines

The node splits persistence across purpose-built stores. Understanding the split explains the [node configuration](../../node/02-config.md) knobs and why the node needs both an index store and a blob store.

## The two backends

```mermaid
flowchart LR
    subgraph Node
        IDX[Index store<br/>SQLite]
        BLOB[Blob store<br/>RocksDB]
        CACHE[Module cache<br/>compiled VM bytecode]
    end
    IDX --> Q[queries: by account,<br/>by range, indexes]
    BLOB --> R[bulk objects:<br/>blocks, raw data]
    CACHE --> VM[program execution]
```

- **SQLite (index store)** — relational indexes and queryable state: account lookups, transaction indexes, the structured tables the RPC filters over. Configuration maps to SQLite's own settings: `storage.index_page_size` (`page_size`) and `storage.index_cache_size` (`cache_size`).
- **RocksDB (blob store)** — a log-structured key-value store for large objects and hot caches. Tuned by `storage.blob_cache_size` (LRU cache), `storage.flush_threads_ratio` and `storage.compaction_threads_ratio` (RocksDB background threads).
- **Module cache** — compiled VM bytecode for programs, so a hot contract is not recompiled. Controlled by `storage.module_cache_path` and `storage.module_cache_size`.

## The three state stores

Consensus state is managed through three cooperating storage layers, each with its own engine and schema:

| Store | File | Holds |
|-------|------|-------|
| **Chain state** | `storage/chainstate.*` | Blocks and finalized state; transaction application and commit |
| **Mempool state** | `storage/mempoolstate.*` | Pending transactions, node/p2p bookkeeping, the encrypted keystore |
| **Superchain state** | `storage/superchainstate.*` | External-chain scan caches (block/linker data, UTXO views) |

Multi-store transactions commit atomically across the index connections (`multi_tx_begin` / `multi_tx_commit` / `multi_tx_rollback`), so a block either fully applies or not at all.

## Integrity vs speed

The `storage.optimization` setting chooses a posture:

- **`speed`** (default) — favors throughput.
- **`safety`** — a very conservative durability mode for nodes that prioritize integrity over performance.

Related durability/shape knobs:

| Setting | Role |
|---------|------|
| `checkpoint_size` | Max reorg depth before deep reorg |
| `max_tree_queue_size` | Tree cache queue size (affects JSON parse perf vs memory) |
| `max_tree_vector_size` | Element capacity in the tree queue cache |
| `transaction_history` | Build the account-transaction index (query all txs for an account) |
| `computation_threads_ratio` | Scheduler compute-thread ratio; 0 allocates independently of RocksDB |

## What lives where

```mermaid
flowchart TD
    A[Ingest block] --> B{index it?}
    B -->|accounts, tx index| IDX[SQLite index]
    B -->|raw block, blobs| BL[RocksDB blob]
    A --> C{program hot?}
    C -->|yes| MC[Module cache]
    A --> D[update chain state]
```

- **Index store**: everything the RPC answers by *query* — account transactions (`gettransactionsbyowner`), ranges, filtered multiform scans. Disabling `transaction_history` shrinks writes at the cost of losing the account-tx index.
- **Blob store**: raw blocks and objects fetched whole (`getrawblockbyhash`) and the caches that back them.
- **Superchain store**: the external-chain scanning state described in [Bridge chain adapters](../07-bridge/chain-adapters.md) — block batching, linker data, and (for UTXO chains) the maintained UTXO set.

!!! warning "Disk choice matters"
    Blob and index stores hit the disk hard during sync and compaction. The `speed` posture plus generous `blob_cache_size` helps sync throughput; switch to `safety` where durability outweighs speed. See [Node Configuration](../../node/02-config.md) for all storage fields.

## See also

- [State model](index.md) and [Merkle roots](merkle-and-roots.md)
- [Storage configuration](../../node/02-config.md#storage-configuration)
- [Superchain service](../../node/services/05-superchain.md)
