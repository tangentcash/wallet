# Accounts

An **account** is the entity that acts on the Tangent blockchain: it holds assets, can own a program, carries governance roles, and is controlled by whoever holds the corresponding private key.

## What an account contains

Every account is a small database (see [State Model](../03-state/index.md)):

- **Asset balances** — amounts per asset, with locked/reserve accounting.
- **A nonce** — a strictly increasing counter that makes each transaction unique and prevents replay.
- **An optional program** — executable, immutable code (see [Programs](../06-programs/index.md)).
- **Named program storage** — structured data owned by that program.
- **Governance records** — block production, bridge participation, attestations.

Cryptocurrency is never "stored in" an account the way cash is stored in a wallet. The account is a slot in the shared ledger state; the private key is what authorizes changing it. Every node keeps a copy of the ledger, so custody means control of the key, not possession of a file.

## Why accounts, not just balances

Tangent models accounts as state machines rather than a flat UTXO set because cross-chain DeFi needs persistent, addressable state:

- A market's order book lives in a program account's storage across many transactions.
- A bridge committee's instance state (members, security level, fee rate) is a record on an account.
- A user's governance participation is a record attached to their account.

## Nonce and replay protection

Each account carries a **nonce**. A transaction specifies the nonce it consumes; the account's nonce must advance monotonically, so the same signed transaction cannot be executed twice.

```mermaid
sequenceDiagram
    participant U as Sender
    participant N as Node
    U->>N: tx nonce = 5
    N->>N: account nonce == 5 ? ok, becomes 6
    U->>N: same tx, nonce = 5 (replay)
    N--xN: reject, nonce already spent
```

The nonce also lets you batch: several transactions queued locally take consecutive nonces and apply in order. See [Transactions: anatomy](../05-transactions/index.md).

## Identities beyond the address

An account can be reached through several identities depending on the context. The address in this section is the **network address** (the account itself). Bridging introduces additional identities owned by or associated with the account — routing addresses and witness accounts — described in [Bridges](../07-bridge/index.md).

## See also

- [Keys & addresses](keys-and-addresses.md) — how accounts are derived
- [State model](../03-state/index.md)
- [Transactions](../05-transactions/index.md)
