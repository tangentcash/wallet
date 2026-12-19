# Blockchain Documentation

This is the reference for how the **Tangent** blockchain works — its consensus, state model, accounts, transactions, programs, bridges, cryptography and economics. It is written for engineers, auditors and node operators who want to understand the system from first principles.

!!! tip "Where to start"
    New to Tangent? Read [Motivation](01-introduction/01-motivation.md) for *why*, then [Architecture](01-introduction/02-architecture.md) for *how it fits together*. Keep [Glossary](01-introduction/03-glossary.md) open as a reference. Operators should head to the [Node guide](../node/01-install.md); app users to the [Wallet App](../app/01-overview.md).

## The stack

```mermaid
flowchart TD
    subgraph Consensus layer
        A[Consensus: PoS + sPoW]
        B[VDF / difficulty]
        C[Emission]
    end
    subgraph Data layer
        S[State model]
        M[Merkle roots]
        E[Storage engines]
    end
    subgraph Application layer
        AC[Accounts]
        TX[Transactions]
        P[Programs]
    end
    subgraph Interop & trust
        BR[Bridges]
        CR[Cryptography / MPC]
    end
    ECO[Economics] --- A
    ECO --- BR
    WF[Wire format] --- TX
    A --> S --> TX --> P
    BR --> CR
```

## Sections

| # | Section | What it covers |
|---|---------|----------------|
| 01 | [Introduction](01-introduction/01-motivation.md) | Motivation, architecture, glossary |
| 02 | [Consensus](02-consensus/index.md) | PoS + sequential-PoW, VDF & difficulty, emission |
| 03 | [State](03-state/index.md) | State model, Merkle roots & proofs, storage engines |
| 04 | [Accounts](04-accounts/index.md) | Account structure, keys & addresses |
| 05 | [Transactions](05-transactions/index.md) | Anatomy, gas & fees, execution & receipts, types |
| 06 | [Programs](06-programs/index.md) | Smart contracts (the VM), ABI & addons |
| 07 | [Bridges](07-bridge/index.md) | Vault committees, witness & attestation, deposit/withdraw lifecycles, chain adapters |
| 08 | [Cryptography](08-cryptography/index.md) | Hashes & encodings, signatures, MPC (4 DSA schemes) |
| 09 | [Economics](09-economics/index.md) | Emission summary, roles & rewards, penalties & slashing |
| 10 | [Wire Format](10-wire-format.md) | Transport, number encoding, the asset handle |

## One-paragraph summary

Tangent is a **decentralized cross-chain smart-contract execution layer**. Blocks finalize every ~12 seconds under a hybrid of proof-of-stake committee selection and a sequential proof-of-work (a Wesolowski VDF) that gives the chain tamper-evident weight without validators needing to talk to each other. State is a deterministic state machine secured by Merkle roots, stored across an index store and a blob store. Accounts are secp256k1 keypairs with Bech32M `tc…` addresses. Transactions are typed, gas-priced (and free under low congestion), and executed into auditable receipts. **Bridges** — MPC committees of attesters and participants — custody external-chain assets and settle deposits and withdrawals across Bitcoin, Ethereum, Solana, Monero and others, without any single member ever holding a whole key. New TAN enters only via the decaying block coinbase, trending toward zero inflation.

## See also

- [Node Operations](../node/01-install.md) — run and configure a node
- [Wallet App](../app/01-overview.md) — use the app
- [Glossary](01-introduction/03-glossary.md) — terms used throughout
