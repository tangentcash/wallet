# Transaction Types

Tangent has **twelve** concrete transaction types. Each is a native contract with its own validity rules. They fall into three families: **core**, **governance**, and **bridge**.

## Catalogue at a glance

| Type | Family | Paid? | Purpose |
|------|--------|-------|---------|
| `transfer` | core | fee | Move assets to one or more accounts |
| `deploy` | core | fee | Create and initialize a program account |
| `call` | core | fee | Invoke a function on an existing program |
| `rollup` | core | fee | Bundle multiple transactions into one |
| `setup` | governance | fee | Configure governance roles (production/participation/attestation/allocation/migration) |
| `attestate` | bridge | free | Prove an off-chain transaction (mint/burn) |
| `route` | bridge | fee | Request an off-chain deposit address |
| `bind` | bridge | free | Confirm an off-chain deposit address was created |
| `withdraw` | bridge | fee | Request payout to an external address |
| `broadcast` | bridge | free | Report the external-chain result of a withdrawal |
| `anticast` | bridge | free | Re-mint funds when a broadcast has no matching external tx |
| `migrate` | bridge | fee | Replace a faulty bridge participant |

```mermaid
flowchart TD
    subgraph Core
        transfer; deploy; call; rollup
    end
    subgraph Governance
        setup
    end
    subgraph Bridge["Bridge (request → response)"]
        route --> bind
        withdraw --> broadcast --> anticast
        attestate
        migrate
    end
```

## Core transactions

### transfer

Moves assets to **one or more** destination accounts in a single transaction. Multiple recipients share one fee and one nonce, which makes batch payouts efficient. The source asset also determines which native token can cover the network fee. See [Wallet: transfer](../../app/09-payments.md#transfer).

### deploy

Creates a **program account** and runs its initialization function with the supplied calldata. Deploys do not move assets — they set up and initialize a contract. See [Programs](../06-programs/index.md).

### call

Invokes a function on an existing program with predefined arguments — the general-purpose entry point for contract interaction (trading, liquidity, governance actions).

### rollup

Bundles multiple transactions into one on-chain action. A rollup can, for example, pay fees from one account while transferring assets from another, atomically, without extra deployments. See [Execution & Receipts](execution-and-receipts.md#sub-transactions-and-rollups).

## Governance transactions

### setup

Configures an account's governance participation. One setup transaction can batch several changes, each defaulting to *unchanged*:

- enable/disable **block production** (+ production stake)
- enable/disable **bridge participation** (+ allocation)
- add/remove **attestation** stakes per chain
- **allocate a vault** (security level, fee rate)
- request a **migration** (see below)

See [Wallet: account setup](../../app/09-payments.md#account-setup) for the UI side and [Bridges](../07-bridge/index.md) for the roles.

## Bridge transactions

Bridge operations pair a **paid request** from a user with **free commitment responses** from vault/attester roles. The full lifecycle is on [Deposit lifecycle](../07-bridge/deposit-lifecycle.md) and [Withdraw lifecycle](../07-bridge/withdraw-lifecycle.md); the type semantics:

### route

A request to a bridge to **generate an off-chain deposit address** for the account, so it can be funded from another blockchain.

### bind

The committee's **response to a route**, confirming the off-chain address it created.

### withdraw

A request to move on-chain tokens to an **external address** on another chain — starts a payout.

### broadcast

The **response to a withdraw**, reporting whether the external transaction was sent or failed.

### attestate

A **proof of an off-chain transaction**, attested by one or more validators, carrying the external transaction id, block number and related fields. This is the type that **mints or burns** bridged tokens per the bridge rules.

### anticast

A **protest** that re-mints funds when a `broadcast` claimed success but no matching external transaction exists (or a severe bridge error). Possible only after a time-lock: all withdrawals must be confirmed by an `attestate`; if none arrives within the **attestation confirmation window (48 hours by default)**, the user may recover through an anticast.

### migrate

Replaces a **faulty bridge participant** when a relay transaction failed because of a specific member, using a withdrawal-failure proof. Migration needs a quorum of participants — see [Bridges: participant migration](../07-bridge/index.md#participant-migration).

!!! info "Requests pay, commitments don't"
    `route`, `withdraw`, `migrate` are user requests and pay fees. `bind`, `broadcast`, `anticast`, `attestate` are protocol/validator commitments and are free — their cost is the staked role, not a per-tx fee.

## See also

- [Transactions overview](index.md)
- [Bridges](../07-bridge/index.md) — deposit/withdraw lifecycles
- [Programs](../06-programs/index.md) — deploy/call targets
- [RPC reference](../../node/services/03-rpc-reference.md)
