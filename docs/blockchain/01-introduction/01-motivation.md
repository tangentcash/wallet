# Motivation

Tangent is a **decentralized cross-chain smart-contract execution layer**: a layer-1 blockchain whose purpose is to let programmable and non-programmable chains participate in the same decentralized-finance ecosystem without trusting an intermediary.

This page explains *why* the protocol exists. For *how* it works, see [Architecture](02-architecture.md).

## The fragmentation problem

DeFi matured from experiments into real financial infrastructure, and a protocol's security is only as strong as the chain it settles on. But chains are not interchangeable:

- **Programmable chains** (EVM-family and similar) host rich smart contracts but fragment liquidity across many incompatible environments, each with its own standards, execution model and security assumptions.
- **Non-programmable chains** (Bitcoin and other UTXO networks, and several account chains with limited scripting) hold the majority of crypto's value and security budget, yet cannot host DeFi logic at all. They are effectively walled off.

The result is a system where most capital sits on chains that cannot use it, and most applications sit on chains that cannot reach that capital.

## Why existing bridges fall short

The obvious bridge is an external service that locks assets on one chain and mints a claim on another. The weaknesses are structural:

- **Custodial or multisig trust.** A set of operators holds the keys. Users trust their honesty and their availability.
- **Weak guarantees.** Light-client or optimistic schemes can be sound but still require users to monitor for fraud, and most deployed bridges do not provide them.
- **Single points of failure.** A bridge contract, an off-chain relayer or a signing quorum is a target, and history shows these get exploited.

Each of these reintroduces exactly the trust that DeFi was supposed to remove.

## The Tangent approach

Tangent sits *between* chains as its own consensus layer, acting as glue:

```mermaid
flowchart LR
    BTC[Bitcoin] --- V1[Vault committee]
    ETH[Ethereum] --- V2[Vault committee]
    SOL[Solana] --- V3[Vault committee]
    V1 --- TAN
    V2 --- TAN
    V3 --- TAN
    TAN{{Tangent L1}}
    TAN --- DEX[On-chain DEX<br/>order book + pools]
    TAN --- P[Smart contracts]
```

- **A neutral settlement layer.** Assets from external chains enter through on-chain vault committees and become first-class Tangent assets. From there they can be swapped, traded and used by contracts — even though their home chain cannot run any.
- **Committee custody, not single-operator custody.** Vaults are MPC groups with staked economic commitments, not a trusted third party. See [Bridges](../07-bridge/index.md) and [MPC](../08-cryptography/mpc/index.md).
- **A standardized execution environment.** One deterministic VM replaces the "N incompatible standards" problem: cross-chain logic is written once against Tangent's model.

## Design priorities

The protocol makes deliberate trade-offs, in this order:

1. **Decentralization and security over throughput.** Consensus is designed so no small set of operators can freeze or steal bridged value.
2. **Strong, on-chain guarantees over convenience.** Bridge operations settle through attestations and commitments recorded on-chain, not off-chain promises.
3. **Verifiability over opacity.** Every block exposes its roots, proofs and event log; programs are deployed as inspectable (compressed) source.

!!! abstract "In one sentence"
    Tangent is the trust-minimized middle layer that lets value from non-programmable blockchains reach programmable DeFi, using staked MPC vault committees and a single deterministic execution environment instead of custodial bridges.

## Where to go next

- New here → [Architecture](02-architecture.md) for the big picture.
- Building a node → [Node Operations](../../node/01-install.md).
- Using the app → [Wallet App](../../app/01-overview.md).
- Terms → [Glossary](03-glossary.md).
