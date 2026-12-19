# Configuration
An example configuration file that includes all possible fields. Only the keys listed here are read; unknown keys are ignored.

!!! note "Example values are defaults"
    The JSON below is a complete illustrative file whose values are the built-in defaults for every field, so the field tables that follow list only the type and meaning. One thing to flag up front: out of the box only the consensus service runs (on `0.0.0.0`); **RPC and discovery are disabled and bound to `127.0.0.1`** — the example enables them and sets them to `0.0.0.0` explicitly.

```json
{
    "network": "mainnet",
    "known_nodes": [],
    "bootstrap_nodes": [
        "https://nds.tangent.cash"
    ],
    "consensus": {
        "address": "0.0.0.0",
        "port": 18418,
        "accounts": [],
        "max_inbound_connections": 64,
        "max_outbound_connections": 8,
        "inventory_timeout": 300000,
        "inventory_size": 32768,
        "aggregation_cooldown": 2000,
        "aggregation_attempts": 6,
        "coordination_attempts": 15,
        "reorganizable": false,
        "miner": true,
        "server": true,
        "logging": true
    },
    "rpc": {
        "address": "0.0.0.0",
        "port": 18419,
        "username": null,
        "password": null,
        "sandbox": true,
        "proxy": false,
        "server": false,
        "logging": true
    },
    "discovery": {
        "hostname": "selfhost",
        "address": "0.0.0.0",
        "port": 18420,
        "proxy": false,
        "server": false,
        "logging": true
    },
    "superchain": {
        "polling_frequency": 90000,
        "temporary_cache_size": 4096,
        "listener": false,
        "logging": true,
        "protocols": {
            "BTC": {
                "peers": [
                    {
                        "url": "http://admin:pass@127.0.0.1:8332",
                        "type": "std",
                        "headers": { "key": "value" },
                        "rps": 2
                    }
                ],
                "strategy": {
                    "batching": null,
                    "linker": false,
                    "tip": null
                }
            }
        }
    },
    "tcp": {
        "tls_trusted_peers": 100,
        "mbps_per_socket": 72,
        "keep_alive": 5000,
        "timeout": 30000
    },
    "storage": {
        "path": "./",
        "module_cache_path": null,
        "optimization": "speed",
        "checkpoint_size": 128,
        "max_tree_queue_size": 65536,
        "max_tree_vector_size": 48,
        "module_cache_size": 8192,
        "blob_cache_size": 268435456,
        "index_page_size": 65536,
        "index_cache_size": -65536,
        "flush_threads_ratio": 0.25,
        "compaction_threads_ratio": 0.25,
        "computation_threads_ratio": 0.00,
        "transaction_history": true,
        "logging": false
    },
    "logs": {
        "info": null,
        "error": null,
        "query": null,
        "archive_size": 8388608,
        "archive_repack_interval": 1800000,
        "control_logging": false
    }
}
```
## Basic Configuration

| Field | Type | Description |
|-------|------|-------------|
| `network` | `"mainnet"` \| `"testnet"` \| `"regtest"` | Consensus network type — `mainnet`, `testnet` for testing, `regtest` for a local regression chain. |
| `known_nodes` | `string[]` | Consensus nodes treated as always reachable, e.g. `tcp://127.0.0.1:18418`. |
| `bootstrap_nodes` | `string[]` | Discovery nodes used to find consensus peers on first connect. |

## Consensus Service Configuration

The consensus section defines how the node participates in achieving agreement on the state of the blockchain.

| Field | Type | Description |
|-------|------|-------------|
| `address` | `string` | IP address the consensus server binds to. |
| `port` | `number` | Port for the consensus server. |
| `accounts` | `string[]` | Account keys used by the node (secret keys or mnemonic phrases). If empty, a random account is created when none exists. |
| `max_inbound_connections` | `number` | Limit on incoming peer connections. |
| `max_outbound_connections` | `number` | Limit on outgoing peer connections. |
| `inventory_timeout` | `number` (ms) | Time-to-live for cached broadcast messages. |
| `inventory_size` | `number` | Size of the broadcast-message inventory cache. |
| `aggregation_cooldown` | `number` (ms) | Wait between MPC aggregation attempts. |
| `aggregation_attempts` | `number` | MPC aggregation attempts before giving up. |
| `coordination_attempts` | `number` | MPC coordination attempts before giving up. |
| `reorganizable` | `boolean` | Allow deep reorganizations that can stall the node for long periods. |
| `miner` | `boolean` | Produce blocks when an account participates in governance. |
| `server` | `boolean` | Enable the consensus server. |
| `logging` | `boolean` | Log consensus activity. |

## RPC Service Configuration

The RPC section defines how external applications can interact with the node.

| Field | Type | Description |
|-------|------|-------------|
| `address` | `string` | IP address the RPC server binds to. |
| `port` | `number` | Port for the RPC server. |
| `username` | `string` \| `null` | Authorization username, when authentication is enabled. |
| `password` | `string` \| `null` | Authorization password, when authentication is enabled. |
| `sandbox` | `boolean` | Restrict administrative RPC methods. |
| `proxy` | `boolean` | Trust forwarding headers (node sits behind a reverse proxy). |
| `server` | `boolean` | Enable the RPC server. |
| `logging` | `boolean` | Log RPC activity. |

## Discovery Service Configuration

The discovery section relates to node discovery on the network.

| Field | Type | Description |
|-------|------|-------------|
| `hostname` | `string` | Hostname advertised to peers. `selfhost` resolves to the address a request arrived on. |
| `address` | `string` | IP address the discovery server binds to. |
| `port` | `number` | Port for the discovery server. |
| `proxy` | `boolean` | Treat incoming discovery requests as proxied. |
| `server` | `boolean` | Enable the discovery server. |
| `logging` | `boolean` | Log discovery activity. |

## Superchain Service Configuration

The superchain section relates to interactions with other blockchains.

| Field | Type | Description |
|-------|------|-------------|
| `polling_frequency` | `number` (ms) | Frequency of polling external chains for new blocks. |
| `temporary_cache_size` | `number` | Capacity of the transient block-scanning cache. |
| `listener` | `boolean` | Enable superchain listeners managed by a consensus server. |
| `logging` | `boolean` | Log superchain activity. |

### Protocols

Each supported blockchain is configured under `protocols.<ASSET>` (for example `protocols.BTC`):

| Field | Type | Description |
|-------|------|-------------|
| `peers` | `{ url, type?, headers?, rps? }[]` | Off-chain relay endpoints. `url` is required; `type` selects the endpoint kind (empty = standard); `headers` is an optional header map; `rps` is a requests-per-second limiter. |
| `strategy.batching` | `number` \| `null` | Fetch more than one block per request to cut request count. |
| `strategy.linker` | `boolean` \| `null` | Scan only blocks that certainly contain a relevant transaction, instead of block-by-block. Much cheaper — or much worse — depending on active bridge accounts. Account-based chains only: EVM (including Tron), Ripple, Stellar, Solana — not UTXO chains, Cardano or Monero. With many active bridge accounts it can fall below plain scanning (~150 on Solana). |
| `strategy.tip` | `number` \| `null` | Initial chain height the scanner starts from. `null` clears any explicit start. |

## TCP Configuration

The TCP section configures low-level network settings.

| Field | Type | Description |
|-------|------|-------------|
| `tls_trusted_peers` | `number` | Number of TLS trusted peers. |
| `mbps_per_socket` | `number` (mbps) | Maximum bandwidth per socket, download side only. |
| `keep_alive` | `number` (ms) | Keep-alive interval for TCP connections. |
| `timeout` | `number` (ms) | General timeout for TCP operations. |

## Storage Configuration

The storage section defines how data is stored and managed.

| Field | Type | Description |
|-------|------|-------------|
| `path` | `string` | Base path for all storage files. |
| `module_cache_path` | `string` \| `null` | Cache path for compiled VM bytecode. |
| `optimization` | `"speed"` \| `"safety"` | Integrity vs performance; `safety` is very conservative. |
| `checkpoint_size` | `number` | Max reorganization depth (blocks) before deep reorg is required. |
| `max_tree_queue_size` | `number` | Tree cache queue size — strongly affects JSON parser performance and memory (inverse correlation). |
| `max_tree_vector_size` | `number` | Capacity of each element in the tree queue cache. |
| `module_cache_size` | `number` | Module cache size. |
| `blob_cache_size` | `number` (bytes) | RocksDB LRU cache size. |
| `index_page_size` | `number` | SQLite `page_size`. |
| `index_cache_size` | `number` | SQLite `cache_size`. |
| `flush_threads_ratio` | `number` | RocksDB thread ratio for flushing. |
| `compaction_threads_ratio` | `number` | RocksDB thread ratio for compaction. |
| `computation_threads_ratio` | `number` | Scheduler thread ratio for computation; `0` allocates threads independently of RocksDB's thread count. |
| `transaction_history` | `boolean` | Index account transaction history (all transactions relevant to an account, including inside rollups). |
| `logging` | `boolean` | Log storage activity. |

## Logs Configuration

The logs section configures logging behavior.

| Field | Type | Description |
|-------|------|-------------|
| `info` | `string` \| `null` | File path for info-level logs. |
| `error` | `string` \| `null` | File path for error-level logs. |
| `query` | `string` \| `null` | File path for query-level logs. |
| `archive_size` | `number` (bytes) | Minimum log file size eligible to be packed into a historic log. |
| `archive_repack_interval` | `number` (ms) | Interval for repacking log files into a historic log. |
| `control_logging` | `boolean` | Enable control logging of internal tasks. |

## Keystore

The validator keystore (account signing keys and peer secrets) is **not** configured through this file. It is encrypted with a password supplied at startup — either piped on stdin or entered at the interactive prompt — rather than stored in `node.json`.
