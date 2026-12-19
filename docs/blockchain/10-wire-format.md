# Wire Format

How values are represented on the RPC boundary: the transport, number encoding, and the packed **asset handle** that identifies every asset with a single 256-bit id.

## Transport

The RPC is **JSON-RPC 2.0** over a **WebSocket** connection (with an HTTP fetch path for one-shot calls). A request carries the standard `jsonrpc: "2.0"`, a method name, and positional params; responses carry a result or an error.

```mermaid
sequenceDiagram
    participant SDK
    participant Node
    SDK->>Node: {jsonrpc:"2.0", method, params:[…]}
    Node-->>SDK: {jsonrpc:"2.0", result} or {error}
    Note over SDK,Node: subscriptions push event frames<br/>over the same socket
```

Calls identify assets by their **handle** string (see below), e.g. `calltransaction` and `estimatebridgefee` take `asset.handle` as a leading param.

## Numbers: 0xhex

Tangent works in 256-bit integers, which exceed IEEE-754 double and even JavaScript's safe-integer range. On the wire they serialize as **`0x`-prefixed hexadecimal**:

| Type | Encoding |
|------|----------|
| `uint256` | `0x…` (up to 64 hex digits) |
| `uint128` | `0x…` |
| byte blobs | `0x…` |

The SDK distinguishes a hex value from a plain number by the `0x` prefix: a string beginning with `0x` is treated as a large/encoded quantity (revived into a `BigNumber`), while other numeric strings are parsed in base-10. This is why amounts, supplies and balances arrive as `BigNumber`, never as JS `number` — avoiding silent precision loss.

!!! warning "Never parse amounts as floats"
    Asset amounts can need far more precision than a double provides. Always keep them as `BigNumber`/`Uint256` from the wire until display formatting.

## The asset id

Every asset — native TAN, an external coin, or a token on an external chain — is identified by a single **256-bit id** (`Chain.size.ASSETID` = 32 bytes). The id is human-readable-ish because it **packs an ASCII handle into its own bytes**.

### Handle grammar

```
<chain>:<symbol>:<hash>
```

| Segment | Max length | Source |
|---------|-----------|--------|
| **chain** | 8 chars | blockchain name, truncated (empty for the native chain) |
| **symbol** | 11 chars | token symbol, sanitized to printable ASCII; falls back to a hash if empty |
| **hash** | rest of 32 bytes | `atca160ascii(contract ?? token)` |

The native token is the **zero** asset id and its handle is just the policy token name (`TAN`).

```mermaid
flowchart LR
    N["0x0 (zero id)"] --> TAN["handle: TAN"]
    B["BTC"] --> BH["handle: BTC"]
    E["USDC on ETH"] --> EH["handle: ETHEREUM:USDC:<hash>"]
```

### How the id is built

1. Build the handle string `chain:symbol:hash` (chain dropped for native).
2. Right-align the handle's ASCII bytes into the low end of a 32-byte buffer.
3. Interpret the buffer as a `uint256` — that is the asset id.

Decoding reverses it: strip leading zero bytes, read the remaining bytes as ASCII, and if the result starts with `:` prepend the native token name. Because the bytes are stored in the id itself, the id is self-describing: **no lookup table is needed** to recover `chain`, `symbol` and `hash` from a raw id.

### The `atca160ascii` hash

The `hash` segment (and the symbol fallback) comes from **`atca160ascii`**:

- SHA-1 over the contract address (hex-decoded first if it is hex-encoded, else the raw string);
- the 160-bit digest is base64-url encoded, then `-` and `_` are stripped.

The result is a compact URL-safe ASCII string that deterministically stands in for arbitrary-length token symbols and contract addresses that won't fit the fixed byte budget.

!!! note "Handles are truncated, ids are canonical"
    The symbol is capped at 11 printable characters and the chain at 8. Two distinct long symbols collide on their truncated form, which the trailing hash disambiguates. The **256-bit id is the canonical key** — the handle is its readable projection.

## Addresses & keys

Accounts, signatures and keys use their versioned, prefixed encodings:

| Item | On the wire |
|------|-------------|
| Address | `tc…` (Bech32M) |
| Public key | `pub…` |
| Private key | `sec…` (never sent over RPC) |
| Hashes / ids | `0x…` |

See [Keys & addresses](04-accounts/keys-and-addresses.md) and [Hashes & encodings](08-cryptography/hashes-and-encodings.md).

## A note on ids vs handles in the app

The application keys maps by `asset.handle` (e.g. `balances[address][asset.handle]`), because handles are stable, readable strings and the natural object key. The 256-bit id remains the protocol-level identifier. See [RPC reference](../node/services/03-rpc-reference.md) for the full method catalogue.

## See also

- [RPC reference](../node/services/03-rpc-reference.md)
- [Hashes & encodings](08-cryptography/hashes-and-encodings.md)
- [Transactions](05-transactions/index.md)
