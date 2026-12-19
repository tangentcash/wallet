# Gas & Fees

Fees in Tangent are market-priced and gas-based, with one distinctive feature: when the network is underused, **transactions can be free**.

## The gas model

A transaction is a sequence of operations, each costing **gas** — an abstract unit of execution work. The user sets two numbers:

- **Gas limit** — the maximum gas the transaction may consume. Too low and it fails; too high and you only risk over-committing (you still pay for what you use).
- **Gas price** — what one gas unit costs, in the gas asset.

$$
\text{fee} = \text{gas price} \times \text{gas used}
$$

Fees are **paid in native tokens of supported chains** — TAN for Tangent, BTC for Bitcoin, and so on — not only in the native gas of the executing chain. The transaction's **gas network** field says which token covers the fee.

## Block gas limit

| Setting (`policy`) | Value |
|--------------------|-------|
| `block_gas_limit` | 40,000,000 |
| `min_gas_price` (production) | 0.0000000001 |
| `zero_gas_price_size_limit` | 640 |

The block gas limit caps how much total execution a block can include, bounding block production time and state growth.

## Congestion and costless transactions

Congestion is tracked per slot. When utilization is low, **zero-gas transactions are accepted**; when the network is congested, nodes reject them and only fee-paying transactions are included.

The threshold is roughly **25% of the slot gas limit** (see [Consensus](../02-consensus/index.md#network-congestion)):

```mermaid
flowchart TD
    A[Submit tx] --> B{Slot utilization >= ~25%?}
    B -- no, quiet --> C[zero gas price accepted]
    B -- yes, busy --> D[zero gas price rejected<br/>must pay a fee]
    C --> E[mined]
    D --> E
```

This means at low demand you can send transactions for free, and fees rise automatically with competition rather than through a hard-coded minimum — a soft, market-driven floor. Commitment transactions are exempt (they never pay a fee).

## Fee estimation

Clients estimate gas price from recent activity at a chosen **percentile**: a higher percentile targets faster inclusion at a higher price, a lower one is cheaper but may wait. The RPC exposes this directly:

- `getgasprice(asset, percentile, mempool_only)` — from pending transactions.
- `getblockgaspricebynumber` / `getblockgaspricebyhash` — from an executed block.

The approve screen's fee control maps percentiles (from `Fastest` >95% down to `Slowest` >10%) to these estimates. See [Wallet: payment](../../app/09-payments.md).

## Asset price

To express fees in another asset (e.g. a fiat display), the RPC provides `getassetprice(from, to, percentile)` and block-level `getblockassetprice…`, both derived from the same pending-transaction distribution.

!!! tip "Limit vs used"
    You are charged for **gas used**, not the **gas limit**. Setting a generous limit protects you from a failed (under-estimated) transaction without costing extra when actual use is lower — but the limit still must fit within the block's remaining capacity.

## See also

- [Transactions](index.md)
- [Execution & Receipts](execution-and-receipts.md)
- [Consensus: congestion](../02-consensus/index.md#network-congestion)
- [RPC reference](../../node/services/03-rpc-reference.md)
