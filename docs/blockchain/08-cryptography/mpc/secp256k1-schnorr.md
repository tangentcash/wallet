# MPC: secp256k1-Schnorr

Distributed Schnorr over secp256k1 — used for Bitcoin Taproot. Because Schnorr's signing equation is **linear** in the secrets, shares aggregate by simple addition: no homomorphic encryption is needed, so this is one of the two cheapest schemes.

_Overall MPC signature complexity: **O(2n)**._

## Standard Schnorr reminder

Single-signer Taproot-style Schnorr on message \(m\), key \(d\), nonce \(k\):

$$
R = G \cdot k, \qquad e = h_p(R \,\|\, P \,\|\, m), \qquad S = k + e \cdot d \cdot p
$$

The absence of an inverse means \(\sum_i (k_i + e \cdot d_i \cdot p) = (\sum k_i) + e(\sum d_i)p\) — the shares sum directly to the correct \(S\).

## Protocol

### Round 1 — aggregate key and nonce

$$
P = \sum_{i} G \cdot d_i \qquad R = \sum_{i} G \cdot k_i
$$

\(P\) is the additive aggregation of the private key shares; \(R\) the aggregation of the nonce shares, so each participant contributes uniquely to \(R\).

### Round 2 — assemble S

Each participant adds its nonce share to the product of the scheme hash, its private key share, and the y-coordinate parity \(p\). The last term carries an optional public-key tweak \(t\):

$$
S = \big(k_1 + h_p(R \,\|\, P \,\|\, m)\, d_1\, p\big) + \dots + \big(k_n + h_p(R \,\|\, P \,\|\, m)\,(d_n + t)\, p\big)
$$

Because every term is linear in a secret, the sum is the correct signature scalar; no participant learns another's \(d_i\).

## The Taproot tweak

The tweak \(t\) is a **Bitcoin-specific** option ensuring compliance with Taproot signatures, providing the privacy and security properties specific to that network. When no tweak applies, \(t = 0\) and the equation reduces to plain additive Schnorr.

```mermaid
flowchart LR
    R1[Round 1: P, R via summation] --> R2["Round 2: S = sum of (k_i + e·d_i·p), +t on last term"]
```

## Definitions

- **P** — aggregated public key (additive aggregation).
- **R** — signature component 1, from the nonce shares.
- **S** — signature component 2, incorporating the hash and parity.
- **G** — group generator.
- **p** — y-coordinate parity of \(P\) (1 if even, -1 if odd).
- **t** — public-key tweak scalar, or zero; added to the last term.
- **m** — message hash scalar.
- **n** — number of participants.
- **k₁…ₙ / d₁…ₙ** — nonce / private-key share arrays.
- **hₚ** — scheme-specific hash function.

!!! tip "Cheaper than ECDSA on the same curve"
    Where the external chain supports Schnorr (Taproot), signing is \(O(2n)\) versus ECDSA's \(O(4n)\) and needs no Paillier keys — see [secp256k1](secp256k1.md).

## See also

- [MPC overview](index.md)
- [ed25519](ed25519.md) — the same structure without the tweak
- [secp256k1](secp256k1.md) — the ECDSA variant
