# Chain Adapters

External chains differ enormously — UTXO vs account models, different address formats, finality, transaction shapes. The **superchain** subsystem wraps each chain in a **scanner** that normalizes those differences and feeds relevant transactions to consensus. See the [Superchain service](../../node/services/05-superchain.md) for the operator view.

## What an adapter does

Each adapter:

- Connects to the chain through configured **peers** (RPC endpoints with optional headers and an RPS limit).
- **Scans blocks** continuously, detecting transactions relevant to bridges (deposits to vault addresses, confirmation of payouts).
- **Maintains chain-specific state** — for UTXO chains, a live **UTXO set** used to build payout transactions.
- **Notifies consensus** of off-chain transactions that concern on-chain bridges.
- **Assists in building payouts** — the outgoing half of a withdrawal.

```mermaid
flowchart LR
    subgraph Adapter
        SCAN[Block scanner] --> DET[Detect bridge-relevant txs]
        UTXO[UTXO set / account state] --> BUILD[Build payout tx]
    end
    PEERS[Chain RPC peers] --> SCAN
    PEERS --> BUILD
    DET --> CON[Consensus]
    BUILD --> EXT[External chain]
```

## UTXO vs account models

```mermaid
flowchart TD
    subgraph UTXO chains
        B1[Bitcoin] --- B2[Litecoin & variants]
    end
    subgraph Account chains
        E1[Ethereum & EVM] --- E2[Tron]
        S1[Solana] --- X1[Ripple XRP]
        L1[Stellar XLM] --- C1[Cardano]
        M1[Monero]
    end
```

- **UTXO chains** (Bitcoin family) — the adapter keeps an **Unspent Transaction Output set** so payouts can select inputs accurately. Deposit attribution is per-address (claim-based).
- **Account chains** (EVM, Tron, Solana, XRP, XLM, Cardano, …) — state is account-based; attribution often relies on a **memo/destination tag** or a registered sender.

These model differences are exactly why the [deposit routing policies](deposit-lifecycle.md#routing-policies) differ per chain.

## Scanning strategies

Each chain's `strategy` block tunes how the adapter walks the chain (see [Node Configuration](../../node/02-config.md#protocols)):

| Strategy | Effect |
|----------|--------|
| **batching** | Fetch more than one block per request, cutting request count |
| **linker** | Instead of every block, scan only blocks that certainly contain relevant transactions |
| **tip** | The starting height the scanner begins from |

### The linker trade-off

The **linker** strategy skips blocks that cannot contain a bridge transaction. This can be dramatically cheaper in requests/day — or dramatically worse, depending on how many bridge accounts are active and what kind they are.

It is supported on the **account-based chains where it pays off**: **EVM chains** (Ethereum and EVM-compatible networks, **including Tron**, which builds on the Ethereum translation), **Ripple (XRP)**, **Stellar (XLM)** and **Solana**. It is not available for UTXO chains (Bitcoin family) or for Cardano/Monero. Its benefit is workload-dependent: with few relevant accounts it skips most blocks and saves heavily; with many active bridge accounts it can fall below plain scanning (on Solana this was observed around ~150 active bridge accounts).

```mermaid
flowchart LR
    A[Plain scan] --> A1[Every block<br/>predictable cost]
    B[Linker scan] --> B1[Only relevant blocks<br/>great when sparse]
    B1 --> B2[Works on EVM incl. Tron,<br/>Ripple, Stellar, Solana]
```

!!! note "Linker is opt-in, account-chain only"
    Supported on EVM chains (incl. Tron), Ripple, Stellar and Solana; not on UTXO chains, Cardano or Monero. Enable it where it helps (sparse, account-based chains). For dense usage, plain scanning wins.

## Rate limiting and retries

To avoid hammering off-chain RPC nodes, adapters apply:

- **Client-side RPS limiting** per peer (`rps` on each peer).
- **Cyclic cooldown** between retries, so a temporarily unavailable peer is not overwhelmed by repeated attempts.

Combined with batching, this keeps a node's external-chain footprint modest and predictable.

## Finality and confirmations

Each chain has its own finality and confirmation expectations. The adapter observes confirmations, and the bridge credits or confirms only after the chain's required count — surfaced to users as the per-chain ETA and the "requires memo"/"very slow" flags in the [Vaults page](../../app/05-bridges.md).

## Adding a chain

A new chain is supported by adding a translation/scanner module behind the same superchain interface and listing it under `protocols` in the node config. The rest of the system — attestation, routing, app — consumes the normalized view, so a new adapter slots in without touching consensus.

## See also

- [Bridges overview](index.md)
- [Witness & attestation](witness-and-attestation.md)
- [Superchain service](../../node/services/05-superchain.md)
- [Node Configuration: protocols](../../node/02-config.md#protocols)
