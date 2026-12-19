# Cryptography

This section describes the cryptographic primitives Tangent uses: hashing and encodings, single-key signatures, and the multi-party computation (MPC) protocols that let a bridge committee sign without any member ever holding the whole key.

- **[Hashes & Encodings](hashes-and-encodings.md)** — the hash functions and address/key encodings.
- **[Signatures](signatures.md)** — the account signature scheme (recoverable ECDSA).
- **[MPC](mpc/index.md)** — distributed signing across a committee, one page per scheme:
  - [secp256k1 (ECDSA)](mpc/secp256k1.md)
  - [secp256k1-Schnorr](mpc/secp256k1-schnorr.md)
  - [ed25519](mpc/ed25519.md)
  - [ed25519-CLSAG](mpc/ed25519-clsag.md)

## How the pieces fit

```mermaid
flowchart TD
    subgraph Account crypto
        H1[Hash160] --> BE[Bech32M address]
        EC[secp256k1 ECDSA] --> SG[recoverable signature]
    end
    subgraph Bridge crypto
        MPC[MPC over<br/>secp256k1 / schnorr /<br/>ed25519 / clsag] --> VS[committee signatures]
        SSS[Shamir Secret Sharing] --> SH[key shares]
        PAI[Paillier encryption] --> MPC
        VDF[Wesolowski VDF] --> CH[chain weight]
    end
    SG --> TX[transactions]
    VS --> EXT[external chains]
```

| Primitive | Where it's used |
|-----------|-----------------|
| SHA-256, RIPEMD-160 | Address derivation (Hash160) |
| Bech32M | Address encoding |
| BIP-39, PBKDF2-HMAC | Recovery phrase → seed |
| secp256k1 ECDSA | Account transaction signatures |
| Wesolowski VDF | [Sequential proof-of-work](../02-consensus/vdf-and-difficulty.md) |
| MPC (4 DSA schemes) | Bridge committee signing |
| Paillier encryption | Distributed ECDSA (secp256k1 MPC) |
| Shamir Secret Sharing | Participant shares and [migration](../07-bridge/index.md#participant-migration) |

## Which scheme for which chain

Different external chains use different signature algorithms, so the MPC layer implements four:

| External chain | Signature scheme | MPC page |
|----------------|------------------|----------|
| Bitcoin (legacy), many EVM-compatible | secp256k1 ECDSA | [secp256k1](mpc/secp256k1.md) |
| Bitcoin (Taproot) | secp256k1-Schnorr | [Schnorr](mpc/secp256k1-schnorr.md) |
| Solana, generic ed25519 chains | ed25519 | [ed25519](mpc/ed25519.md) |
| Monero | ed25519-CLSAG | [ed25519-CLSAG](mpc/ed25519-clsag.md) |

## A note on notation

Across the MPC pages, the algorithm listings use a small shared notation:

- \(G\) — the group generator (base point).
- \(d_i\), \(k_i\) — participant \(i\)'s private key share and nonce share.
- \(P\), \(R\), \(S\) — aggregated public key, nonce point and signature scalar.
- The composition markers `+…+` and `·…·` indicate that a computation **continues in another participant's environment**, marking the collaborative (MPC) boundary.

!!! info "Reference, not implementation"
    These pages describe the protocol design. The reference implementation lives in the node's `policy/compositions` module. The math here is for understanding and auditing intent, not a spec to hand-code from without the node's tests.

## See also

- [Bridges](../07-bridge/index.md) — where MPC signing is used
- [Keys & addresses](../04-accounts/keys-and-addresses.md) — the single-key side
- [VDF](../02-consensus/vdf-and-difficulty.md) — the consensus use of crypto
