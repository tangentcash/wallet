# Multi-Party Computation

**MPC** lets a bridge committee jointly sign (and jointly generate keys) so that the signing key **never exists whole anywhere**. Each participant contributes a share; a valid signature emerges from the protocol without any member learning another's share or the full key.

This is the cryptographic core of the [Bridges](../../07-bridge/index.md) security model.

## Why MPC, not multisig

A multisig address requires multiple on-chain signatures and exposes the fact that it is a committee. MPC produces a signature that is **indistinguishable from a single-key signature** on the external chain:

| | Multisig | MPC |
|---|----------|-----|
| On-chain footprint | N keys + script | One normal signature |
| Privacy | Committee visible | Indistinguishable from one signer |
| Full key ever assembled | No, but N sigs needed | Never |

## The common skeleton

All four schemes share a high-level structure:

```mermaid
sequenceDiagram
    participant P1 as Participant 1
    participant P2 as Participant 2
    participant Pn as Participant n
    Note over P1,Pn: Round 1 — aggregate key & nonce
    P1->>Pn: P = G·d₁ + … + G·dₙ ,  R = G·k₁ + … + G·kₙ
    Note over P1,Pn: Round 2..3 — combine shares
    P1->>Pn: contribute signature shares
    Note over P1,Pn: Final — assemble S
    Pn-->>P1: signature (R, S)
```

1. **Key aggregation** — the group public key is the sum of per-participant contributions, \(P = \sum_i G \cdot d_i\).
2. **Nonce aggregation** — the nonce point is \(R = \sum_i G \cdot k_i\).
3. **Response assembly** — the scalar \(S\) combines everyone's share so the result verifies against \(P\) like a single-key signature.

The differences between schemes are how round 2/3 combine shares — simple addition for the linear schemes, homomorphic encryption for ECDSA, and a specialized ring loop for CLSAG.

## The four schemes

| Scheme | Curve / use | Signing complexity | Key idea |
|--------|-------------|--------------------|----------|
| [secp256k1 (ECDSA)](secp256k1.md) | Bitcoin legacy, many chains | from **O(4n)** | ECDSA's nonce inverse forces **Paillier** homomorphic encryption |
| [secp256k1-Schnorr](secp256k1-schnorr.md) | Bitcoin Taproot | **O(2n)** | Additive aggregation + optional Taproot tweak |
| [ed25519](ed25519.md) | Solana, ed25519 chains | **O(2n)** | Additive aggregation, no tweak |
| [ed25519-CLSAG](ed25519-clsag.md) | Monero | **O(4n)** | Ring signature with a key-image prepass |

The **linear schemes** (Schnorr, ed25519) are cheap — \(O(2n)\) — because their signing equation is linear in the secrets, so shares add directly. **ECDSA** is harder — \(O(4n)\) — because its equation divides by the nonce sum, which cannot be linearly aggregated; it needs homomorphic encryption. **CLSAG** is the most involved, adding ring-signature machinery.

!!! info "What the O(...) figure actually counts"
    The complexity is **not** the number of protocol rounds. It is the **total number of distributed MPC state-machine transitions** performed to produce one signature across the \(n\) participants. As it happens, this figure equals the **total number of network communications** between participants for that signature — with one caveat: it excludes the extra forwarding hops incurred for **NAT-gated peers**, whose messages must be relayed through other participants (those peers add hops, not state-machine transitions).

## Notation

Shared across the scheme pages:

- \(G\) — group generator; \(n\) — number of participants.
- \(d_i\) / \(d_{1..n}\) — participant private key shares; \(k_i\) — nonce shares.
- \(P\) — aggregated public key; \(R\) — aggregated nonce point; \(S\) — signature scalar.
- \(h_p\) / \(H_s\) — scheme hash-to-point / hash-to-scalar functions; \(e_p / d_p\) — Paillier encrypt/decrypt.
- `+…+` and `·…·` mark that a computation **continues in another participant's environment** (the MPC boundary).

!!! info "Threshold vs N-of-N"
    Signing uses the full committee's shares (N-of-N participation in the protocol). The Shamir threshold \((2N+2)/3\) governs **share reconstruction and migration**, not per-signature participation. See [Bridges: participant migration](../../07-bridge/index.md#participant-migration).

## See also

- [Bridges](../../07-bridge/index.md) — the economic/security wrapper
- [Signatures](../signatures.md) — single-key baseline
- [Hashes & encodings](../hashes-and-encodings.md)
