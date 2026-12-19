# Node Operations

A Tangent node is a single executable, `tangentcash`, that bundles every protocol service into one process. This section is the operations guide: how to build and run a node, how to configure it, how to use the command-line tools, and what each service does.

!!! tip "Where to start"
    - **Just want a running node?** Follow [Install](01-install.md) (Docker quick start).
    - **Tuning or self-hosting?** Read [Configuration](02-config.md) for every field and its default.
    - **Developing smart contracts?** Use the sandbox: [CLI & Sandbox](03-control.md).
    - **Integrating via API?** Start at [RPC Service](services/02-rpc.md), then the [RPC reference](services/03-rpc-reference.md).

## What the node is

One binary runs up to four services:

```mermaid
flowchart TD
    N[tangentcash] --> C[Consensus<br/>P2P + block production]
    N --> R[RPC<br/>JSON-RPC 2.0 over HTTP/WS]
    N --> D[Discovery<br/>advertises nodes]
    N --> S[Superchain<br/>external-chain scanners]
    C --> DB[(Storage:<br/>index + blob)]
    S --> C
```

| Service | Port (default) | Off by default? | Role |
|---------|----------------|-----------------|------|
| **Consensus** | `18418` | no (`server: true`) | sync, validate, produce blocks, MPC/bridge coordination |
| **RPC** | `18419` | yes (`server: false`) | serve JSON-RPC to wallets, dApps, indexers |
| **Discovery** | `18420` | yes (`server: false`) | answer queries listing reachable nodes |
| **Superchain** | internal | follows config | scan external chains and feed bridges |

RPC and discovery bind to `127.0.0.1` unless you point them elsewhere; consensus binds `0.0.0.0` so the node is reachable for P2P. See [Configuration](02-config.md).

## Two run modes

- **Network node** — `tangentcash <config>` runs the services above until stopped.
- **Smart-contract sandbox** — `tangentcash cli <config>` opens an interactive virtual machine for compiling, calling and debugging programs offline. See [CLI & Sandbox](03-control.md).

## Node roles

Every node syncs and validates. A node only does more than that when its account is **enabled on-chain** and staked:

| Role | Needs | Produces |
|------|-------|----------|
| **Sync / RPC node** | none (default) | chain data, API |
| **Validator** | on-chain governance + stake ≥ 12 TAN | blocks (coinbase + fees) |
| **Attester** | on-chain setup + stake ≥ 900 TAN | bridge coordination (≥10% of fees) |
| **Participant** | on-chain setup + stake ≥ 2,700 TAN | bridge signing (60% of fees) |

A passive node needs at least one `bootstrap_nodes` entry to find peers; see [Install](01-install.md).

## In this section

| Page | Covers |
|------|--------|
| [Install](01-install.md) | Docker build & run, defaults, ports, keystore, verification |
| [Configuration](02-config.md) | every configuration field, default and meaning |
| [CLI & Sandbox](03-control.md) | the `tangentcash` CLI and the smart-contract sandbox |
| [Consensus Service](services/01-consensus.md) | the P2P consensus service |
| [RPC Service](services/02-rpc.md) | the JSON-RPC 2.0 server, transports, extensions |
| [RPC reference](services/03-rpc-reference.md) | full method catalogue |
| [Discovery Service](services/04-discovery.md) | the node-discovery HTTP endpoint |
| [Superchain Service](services/05-superchain.md) | external-chain scanning |

## See also

- [Blockchain Documentation](../blockchain/index.md) — how consensus, state and bridges work
- [Wallet App](../app/01-overview.md) — the client users interact with
