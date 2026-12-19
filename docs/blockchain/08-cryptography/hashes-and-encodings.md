# Hashes & Encodings

The low-level hashing and encoding primitives used across the protocol.

## Hash functions

The node's internal crypto library provides the standard set; each is used where its properties fit:

| Function | Output | Used for |
|----------|--------|----------|
| **SHA-256** | 32 bytes | First half of Hash160; general hashing |
| **RIPEMD-160** | 20 bytes | Second half of Hash160 (addresses) |
| **SHA-512** | 64 bytes | Key stretching contexts |
| **SHA-3 / Keccak** | variable | External-chain compatibility (e.g. EVM), CLSAG message hashing |
| **BLAKE2b** | variable | Fast general hashing where suited |
| **HMAC** | block-dependent | Message authentication, PBKDF2 core |
| **PBKDF2-HMAC** | derived | Mnemonic → seed stretching |

### Hash160

The account address digest is **Hash160** = RIPEMD-160(SHA-256(\(x\))) — the same construction used across the Bitcoin family. It maps a public key to a compact 20-byte identifier.

$$
\text{Hash160}(x) = \text{RIPEMD160}\big(\text{SHA256}(x)\big)
$$

See [Keys & addresses](../04-accounts/keys-and-addresses.md) for how this becomes an address.

## Encodings

### Bech32M

Addresses are encoded with **Bech32M**, a checksummed, case-insensitive encoding that resists typos and avoids visually ambiguous characters. Tangent uses the human-readable part `tc` with a network address version. See [address derivation](../04-accounts/keys-and-addresses.md#address-derivation).

Bech32 vs Bech32M: the `M` variant uses a different checksum constant, suitable for witness versions beyond v0. It produces a single string carrying hrp + data + checksum:

```
tc1 … <data> <6-char checksum>
```

### Hex and 0xhex

Raw byte values (hashes, signatures, ids) serialize as hex, and the RPC conventionally prefixes them with `0x` (`encode_0xhex`). This is the canonical form for `uint256` values on the wire.

### Base32 / Base58

Base32 supports the BIP-39 wordlist and related encodings; Base58-style encodings appear in compatibility paths for external chains (the node carries per-chain chain parameters such as Base58 address prefixes).

## Keys serialization

Account keys serialize with versioned prefixes:

| Item | Prefix | Version |
|------|--------|---------|
| Private key | `sec` | `0xF` |
| Public key | `pub` | `0xE` |
| Address | `tc` | `0x4` |

Public keys are stored **compressed**. See [Keys & addresses](../04-accounts/keys-and-addresses.md).

## BIP-39 recovery phrase

The recovery phrase is a **BIP-39** mnemonic encoding the account entropy, stretched via **PBKDF2-HMAC** into a seed from which keys are derived. This makes the root of an account portable and human-transcribable.

```mermaid
flowchart LR
    E[Entropy] -->|BIP-39| M["24-word mnemonic"]
    M -->|PBKDF2-HMAC| S[Seed]
    S --> D[Derived account keys]
```

!!! warning "Mnemonic = all derived keys"
    Because everything derives from the BIP-39 seed, the mnemonic is the master secret. Anyone holding it controls every account derived from it.

## The 256-bit asset id

Assets are identified by a 256-bit id, encoded on the wire through the `$asset256` JSON extension. See [Wire Format](../10-wire-format.md) for the handle form (`CHAIN`, `CHAIN:TOKEN:CONTRACT`).

## See also

- [Keys & addresses](../04-accounts/keys-and-addresses.md)
- [Signatures](signatures.md)
- [Wire Format](../10-wire-format.md)
