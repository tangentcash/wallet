# Signatures

This page covers the **single-key** signature scheme that secures ordinary accounts and transactions. Committee (distributed) signing is covered in [MPC](mpc/index.md).

## Account signing: secp256k1 ECDSA

Every Tangent account is a **secp256k1** keypair. A transaction is signed with the account's private key and verified against the public key that hashes to the account address.

$$
P = G \cdot d \qquad \sigma = \text{ECDSA}_{\text{sec}}(\text{Hash}(m),\, d)
$$

### Deterministic nonces

Signing uses **RFC-6979** deterministic nonces: the nonce is derived from the key and message rather than a random source, so signing is repeatable and immune to the catastrophic nonce-reuse failures that have broken real wallets.

### Recoverable signatures

Tangent uses **recoverable ECDSA**. The signature carries enough information to recover the public key that produced it:

$$
\text{recover}(m, \sigma) \rightarrow P
$$

This is why the network does not trust a "sender" field — it derives the payer from the signature itself. The sender cannot be forged. See [Transactions](../05-transactions/index.md#the-sender-cannot-be-forged).

```mermaid
flowchart LR
    M[Transaction] -->|sign| SIG["recoverable sig<br/>+ recovery id"]
    SIG -->|recover| P[Public key]
    P -->|Hash160| A["tc… address"]
    A -->|matches payer| OK[valid]
```

## Signature normalization

Before verification, signatures are normalized to the canonical (low-\(s\)) form. This removes signature malleability: two byte-strings cannot claim the same signature, keeping transaction hashes stable.

## Key material

| Item | Prefix | Notes |
|------|--------|-------|
| Private key | `sec` (v`0xF`) | signs; custody |
| Public key | `pub` (v`0xE`) | compressed; verifies |
| Address | `tc` (v`0x4`) | Hash160 of the public key, Bech32M |

Serialization and derivation are detailed in [Keys & addresses](../04-accounts/keys-and-addresses.md).

## Where else signatures appear

- **Block producer proof** — each block is signed by its producer; the producer identity is recovered from that signature. See [Consensus](../02-consensus/index.md).
- **Bridge committee signatures** — external-chain payouts are signed by an MPC committee, not a single key. See [MPC](mpc/index.md).

!!! note "Different curves for different chains"
    The **account** curve is secp256k1. Bridge committees sign on whatever curve the external chain uses (secp256k1, ed25519, …) — handled by the matching MPC scheme, not by the account key.

## See also

- [Keys & addresses](../04-accounts/keys-and-addresses.md)
- [MPC](mpc/index.md) — distributed signatures
- [Hashes & encodings](hashes-and-encodings.md)
