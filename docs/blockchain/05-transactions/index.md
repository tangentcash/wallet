# Transactions

A **transaction** is a state-changing action initiated by an account (a human-controlled key), as opposed to a smart contract calling itself. This section covers the anatomy, the fee/gas model, execution and receipts, and the full type catalogue.

- **[This page](index.md)** — structure and the normal-vs-commitment split.
- **[Gas & Fees](gas-and-fees.md)** — how fees are priced and the costless-transaction window.
- **[Execution & Receipts](execution-and-receipts.md)** — validation, execution, event logs.
- **[Transaction Types](types.md)** — the twelve concrete types.

## Anatomy

Every transaction carries a common envelope plus a type-specific body:

| Field | Purpose |
|-------|---------|
| **Nonce** | Per-account counter; consumed on execution, prevents replay |
| **Paying account / asset** | Which account signs and which asset pays the fee |
| **Gas network** | Which chain's token pays the fee (may differ for bridged assets) |
| **Gas price** | Price per gas unit, in the gas asset |
| **Gas limit** | Ceiling on gas consumption |
| **Message / calldata** | The type-specific payload (transfer, call, setup, …) |
| **Signature** | Recoverable ECDSA signature; identifies the sender |

The transaction is itself a native contract with strict validity rules: even a "call" is expressed as code the VM validates and runs.

```mermaid
flowchart LR
    H[Envelope<br/>nonce · gas · signature] --> B[Body<br/>type-specific calldata]
    B --> E[Validation]
    E --> X[Execution]
    X --> R[Receipt + event log]
```

## The sender cannot be forged

Signatures are **recoverable ECDSA**: the network derives the sender's public key from the signature itself. There is no "from" field to spoof — whoever signed is, provably, the payer.

## Two categories

Tangent splits transactions into **normal** and **commitment** transactions.

### Normal transactions

Standard operations a user performs — transfers, deploys, calls, rollups, setup, and the bridge requests (route, withdraw, migrate). They pay fees and follow the gas model.

### Commitment transactions

Governance and bridge-protocol responses, produced largely by validators and attesters. They have stricter validity requirements and **pay no fee**. Examples:

- **attestate** — proves an off-chain transaction (mints/burns bridged tokens).
- **bind** — responds to a **route**, confirming an off-chain deposit address.
- **broadcast** — responds to a **withdraw**, reporting the external-chain result.
- **anticast** — a protest that re-mints funds when a broadcast has no matching external transaction.

A typical bridge flow pairs a normal request with one or more commitment responses:

```mermaid
sequenceDiagram
    participant U as User (normal, paid)
    participant V as Vault/Attester (commitment, free)
    U->>V: withdraw request
    V->>V: pay out on external chain
    V-->>U: broadcast (reports external tx)
    V-->>U: attestate (confirms result)
```

## Why "every transaction is a contract"

Modeling each transaction as a small native contract with explicit validity rules means the same VM that runs user programs also validates the transaction envelope. There is one execution and validation story, not a privileged side-channel, which keeps the security surface uniform. See [Execution & Receipts](execution-and-receipts.md).

## See also

- [Gas & Fees](gas-and-fees.md)
- [Transaction Types](types.md)
- [Programs](../06-programs/index.md)
- [Bridges](../07-bridge/index.md) — where commitment txs originate
