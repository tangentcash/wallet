# MPC: secp256k1 (ECDSA)

Distributed ECDSA over secp256k1. This is the hardest of the four schemes because **ECDSA's signing equation divides by the nonce**, so the participants' shares cannot simply be added — the protocol uses **Paillier homomorphic encryption** to multiply distributed secrets without revealing them.

_Overall MPC signature complexity: from **O(4n)**._

## Standard ECDSA reminder

A single-signer ECDSA signature on message hash \(m\) with key \(d\), nonce \(k\):

$$
R = G \cdot k, \qquad r = R_x, \qquad s = k^{-1}(m + r \cdot d)
$$

The \(k^{-1}\) term is the crux: with \(k = \sum_i k_i\) split among participants, computing \((\sum k_i)^{-1}\) distributedly is not a linear operation, which is why this scheme needs more work than the Schnorr/ed25519 variants.

## Protocol

### Round 1 — aggregate key and nonce

$$
P = \sum_{i} G \cdot d_i \qquad R = \sum_{i} G \cdot k_i
$$

Establishes the aggregated public key \(P\) and the nonce point \(R\). Its x-coordinate \(R_x\) becomes the \(r\) component of the final signature.

### Round 2 — homomorphic commitments

Each participant \(i\) generates a Paillier keypair \(P_i = k_p()\), then encrypts and broadcasts two values under \(P_i\):

$$
X_i = e_p(k_i,\; P_i) \qquad Y_i = e_p\!\big(m \cdot n^{-1} + R_x \cdot d_i,\; P_i\big)
$$

\(X_i\) hides the nonce share; \(Y_i\) hides the per-participant split of the ECDSA message-key term.

### Round 3 — multiply-and-add (blinded)

Each participant \(i\), holding a private masking scalar \(\gamma_i\), uses Paillier's additive homomorphism to multiply every other participant's ciphertexts by \(\gamma_i\) and subtract a fresh blinding beta, folding into each target's accumulator:

$$
\begin{aligned}
Xd_j &\leftarrow e_p\!\big(Xd_j + X_j \cdot \gamma_i - X\gamma_{ij},\; P_j\big) \\
Yd_j &\leftarrow e_p\!\big(Yd_j + Y_j \cdot \gamma_i - Y\gamma_{ij},\; P_j\big)
\end{aligned}
$$

The betas \(X\gamma_{ij}, Y\gamma_{ij}\) are private to their chooser and cancel once all shares are summed — they blind intermediate values without changing the final signature.

### Round 4 — decrypt and assemble

Each participant decrypts its own accumulated ciphertexts, recovers an additive share of the masked nonce product and message-key product, and adds back its beta sum:

$$
\begin{aligned}
X_i &= k_i \cdot \gamma_i + d_p(Xd_i, P_i) + \textstyle\sum(X\gamma_i) \\
Y_i &= (m \cdot n^{-1} + R_x \cdot d_i)\cdot \gamma_i + d_p(Yd_i, P_i) + \textstyle\sum(Y\gamma_i)
\end{aligned}
$$

The last participant computes the signature scalar:

$$
S = \frac{\sum Y}{\sum X}
$$

which reduces to \(s = (m + R_x \cdot d)/k\) — exactly standard ECDSA's \(s\), verifying against the aggregated key \(P\).

```mermaid
flowchart TD
    R1[Round 1: P, R] --> R2[Round 2: Paillier keys + encrypt Xi, Yi]
    R2 --> R3[Round 3: homomorphic mult by gamma_i, blind with betas]
    R3 --> R4[Round 4: decrypt, add back betas, S = sum Y / sum X]
```

## Definitions

- **P** — aggregated public key (additive aggregation of private keys).
- **R** — signature component 1, from the nonce shares.
- **S** — signature component 2, using the inverse of the aggregated masked nonce product.
- **G** — group generator.
- **m** — message hash scalar.
- **n** — number of participants.
- **k₁…ₙ / d₁…ₙ** — nonce / private-key share arrays.
- **Rₓ** — x-coordinate of \(R\), the ECDSA \(r\) component.
- **γᵢ** — participant \(i\)'s private masking scalar, blinding products during homomorphic computation.
- **Xγᵢⱼ / Yγᵢⱼ** — blinding beta factors from participant \(i\) to \(j\) (nonce / message-key product); added to one accumulator, subtracted from another, cancelling when summed.
- **Pᵢ** — participant \(i\)'s Paillier public key.
- **eₚ / dₚ** — Paillier encrypt / decrypt.
- **Xᵢ / Yᵢ** — encrypted per-participant contributions to the nonce / message-key product.

!!! warning "Nonce discipline"
    As with single-key ECDSA, nonce reuse across two signatures leaks the key. The MPC protocol distributes nonces but the same uniqueness requirement applies; each signing run uses fresh \(k_i\).

## See also

- [MPC overview](index.md)
- [secp256k1-Schnorr](secp256k1-schnorr.md) — the cheaper linear variant on the same curve
- [Signatures](../signatures.md)
