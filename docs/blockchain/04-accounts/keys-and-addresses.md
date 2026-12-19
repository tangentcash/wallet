# Keys & Addresses

Accounts are controlled by a **secp256k1** keypair. This page traces the path from a recovery phrase to a spendable `tc…` address.

## The key hierarchy

```mermaid
flowchart LR
    E[Entropy] --> M[Mnemonic<br/>BIP-39]
    M --> S[Seed<br/>PBKDF2-HMAC]
    S --> D[Derived keys<br/>per account]
    D --> SK[Private key]
    SK --> PK[Public key<br/>compressed]
    PK --> H[Hash160]
    H --> A[Bech32M address]
```

- **Mnemonic (recovery phrase)** — a BIP-39 word list encoding the account entropy. It is the human-portable root of everything; recover it and you recover every derived key.
- **Seed** — the mnemonic stretched with PBKDF2-HMAC into a binary seed.
- **Private key** — a secp256k1 scalar derived from the seed. Possession = custody.
- **Public key** — the group element \(P = G \cdot d\), stored **compressed**.

## Private key

The private key signs transactions and proves control of the account. It is serialized with the account key prefixes and a version byte:

| Item | Prefix / version |
|------|------------------|
| Private key | `sec` (version `0xF`) |
| Public key | `pub` (version `0xE`) |

Signing uses recoverable ECDSA (RFC-6979 deterministic nonces), which is why the network can recover the sender's public key from a signature alone — the payer can never be forged.

## Public key

The public key is derived from the private key over secp256k1 and serialized **compressed** (a single x-coordinate plus parity). It is safe to share and is what verifies signatures.

## Address derivation

The address is a short, checksummed encoding of the public key:

1. **Hash** — run the compressed public key through **Hash160** (RIPEMD-160 of SHA-256) to get a 20-byte digest.
2. **Encode** — encode those bytes with **Bech32M** using the Tangent human-readable part `tc` and the network's address version (`0x4`).

$$
\text{address} = \text{Bech32M}_{\texttt{tc}}\big(\text{RIPEMD160}(\text{SHA256}(P_{\text{compressed}}))\big)
$$

```mermaid
flowchart LR
    PK[Compressed pubkey] -->|"SHA-256"| A[32 bytes]
    A -->|"RIPEMD-160"| B[20 bytes]
    B -->|Bech32M, hrp=tc| C["tc1… address"]
```

The result is a `tc…` string (Bech32M, all case-insensitive with a checksum). Mainnet addresses begin with `tc`; the import/validation layer checks the prefix against the selected network.

!!! info "Why Bech32M"
    Bech32M gives a compact, checksummed, case-insensitive encoding that detects typos and accidental corruption better than a plain hex string, and avoids ambiguous characters.

## Networks

Address parameters follow the active network (`mainnet`, `testnet`, `regtest`), so an address is only valid on the chain whose prefix it encodes. See [Node Configuration](../../node/02-config.md) for network selection.

## Key operations in practice

- A wallet encrypts the private key with a device password and stores it locally; signing never sends the key anywhere.
- **Watch-only** setups store only the public key or address: balances and history are visible, signing is impossible.
- Multiple accounts are derived from one mnemonic; the "next key" is simply the next derived index.

!!! warning "The mnemonic is the root"
    Anyone with the recovery phrase controls every account derived from it. It is the single point of failure — store it offline and never share it.

## See also

- [Accounts](index.md)
- [Cryptography: signatures](../08-cryptography/signatures.md)
- [Cryptography: hashes & encodings](../08-cryptography/hashes-and-encodings.md)
