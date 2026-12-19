# MPC: ed25519-CLSAG

Distributed **CLSAG** (Concise Linkable Spontaneous Anonymous Group) signatures over ed25519 — used for Monero. CLSAG is a **ring signature**: the signer is hidden among a ring of decoys, and a **key image** makes double-spending detectable without revealing which member signed. Adding MPC on top makes this the most involved of the four schemes.

_Overall MPC signature complexity: **O(4n)**._

## What makes CLSAG different

Unlike the linear schemes, CLSAG is a ring signature with:

- a **ring** of public keys (the real spender plus decoys), hiding which one signed;
- a **key image** \(I\) that links all spendings of the same key, exposing double-spends;
- a challenge chain that walks the ring.

MPC distributes the **real** signer's secret among \(n\) participants. The protocol deviates from naive aggregation in a specific way: key images must be aggregated **before** the ring is built, because the message hash that binds the signature depends on them.

## Protocol

### Round 1 — aggregate spend key

$$
P_s = \sum_{i} G \cdot d_i
$$

The aggregated public spend key from the participants' shares.

### Round 2 — key-image prepass

Compute the hash-to-point of the real output key \(K_t\), then aggregate the key image:

$$
H = H_p(K_t), \qquad I = \sum_{i} H \cdot d_i \;+\; H \cdot d_s
$$

!!! info "Why the prepass comes first"
    In standard CLSAG the key image is produced during ring generation. Here it must be aggregated **upfront**, because the challenge message hash \(m\) incorporates the key images — the state machine cannot advance to the commitment phase until \(I\) is established. This is the core deviation of the MPC design.

### Round 3 — aggregate ring and walk the challenge chain

Aggregate the view key and nonce commitments:

$$
P_v = G \cdot H_s(P_s), \qquad A_h = \sum_{i} H \cdot a_i, \qquad A_g = \sum_{i} G \cdot a_i
$$

Derive the auxiliary values for the real input:

$$
\begin{aligned}
z &= r - r', & D &= H \cdot z, & D_t &= D / 8 \\
m &= H_s(\text{tx\_prefix\_hash} \,\|\, \text{rctsig\_base\_hash} \,\|\, \text{rctsig\_prunable\_hash})
\end{aligned}
$$

Aggregation coefficients weight each key in the proof:

$$
\begin{aligned}
\mu_P &= H_s(\text{"CLSAG\_agg\_0"} \,\|\, K_1 \ldots K_{n-1} \,\|\, C_1 \ldots C_{n-1} \,\|\, I \,\|\, D_t \,\|\, C') \\
\mu_C &= H_s(\text{"CLSAG\_agg\_1"} \,\|\, K_1 \ldots K_{n-1} \,\|\, C_1 \ldots C_{n-1} \,\|\, I \,\|\, D_t \,\|\, C')
\end{aligned}
$$

Initialize the challenge and walk the ring, recomputing it at each step until returning to the start:

$$
c = H_s(\text{"CLSAG\_round"} \,\|\, K_1 \ldots K_{n-1} \,\|\, C_1 \ldots C_{n-1} \,\|\, C' \,\|\, m \,\|\, A_g \,\|\, A_h)
$$

```
i = t + 1 mod n
c₁ = [i = 0]·c + [i ≠ 0]·c₁
while i ≠ t:
    Hᵢ = Hₚ(Kᵢ)
    zᵢ = Cᵢ − C'
    Lᵢ = G·sᵢ + Kᵢ·(c·μP) + zᵢ·(c·μC)
    Rᵢ = Hᵢ·sᵢ + I·(c·μP) + D·(c·μC)
    c  = Hₛ("CLSAG_round" ‖ K₁…Kₙ₋₁ ‖ C₁…Cₙ₋₁ ‖ C' ‖ m ‖ Lᵢ ‖ Rᵢ)
    c₁ = [i = 0]·c + [i ≠ 0]·c₁
    i  = t + 1 mod n
```

### Round 4 — collaborative response scalar

The real signer's response \(s_t\) is assembled collaboratively so no single participant can forge it:

$$
s_t = -c \cdot (\mu_P \cdot d_s + \mu_C \cdot z) \;+\; \sum_{i}\big(a_i - c \cdot \mu_P \cdot d_i\big)
$$

```mermaid
flowchart TD
    A[Round 1: aggregate spend key Ps] --> B[Round 2: key-image prepass H, I]
    B --> C[Round 3: aggregate ring Pv/Ah/Ag, coefficients muP/muC]
    C --> D[walk ring: recompute c at each step]
    D --> E[Round 4: collaborative s_t from all shares]
```

### Why the structure is what it is

1. **Key-image prepass** — linkability must exist before the message hash binds the signature, so key images are aggregated first.
2. **Public aggregation** — combine spend keys, derived view keys, and nonce commitments into one ring binding every participant cryptographically.
3. **Challenge generation** — the last participant computes \(\mu_P, \mu_C\), then the global challenge \(c\) binds every contribution to this exact transaction.
4. **Sequential loop** — computing \(L_i, R_i\) depends only on public challenges, commitments and initial masks, so a single node (the last participant) runs the loop locally — no real-time collaboration or extra communication needed for those values.
5. **Collaborative response** — \(s_t\) begins from public values and every participant adds its share; the valid signature exists only once all additive shares combine.

## Definitions

- **m** — CLSAG message hash.
- **G** — group generator.
- **dₛ** — derivation scalar of the true input.
- **dₙ** — participant private key shares.
- **Kₙ** — output public key point array.
- **t** — index of the true spender in the ring.
- **Aₕ / A₉** — aggregated points (H-times-nonces / public key of nonces).
- **z** — commitment mask difference; **r**, **r'** — true spender's mask and pseudo-out mask.
- **D** — image of \(z\); **Dₜ** — \(D/8\), the CLSAG output point \(d\).
- **Cₙ** — commitment mask scalar array; **C'** — pseudo-output commitment of the true input.
- **Pₛ / Pᵥ** — aggregated public spend / view key.
- **H** — hash-to-point of \(K_t\).
- **I** — key image of the true input.
- **aₙ** — participant nonce scalar array.
- **c₁** — set to \(c\) when \(i = 0\), CLSAG output scalar \(c_1\).
- **sₙ** — response scalars, all random except \(s_t\).
- **μP / μC** — public-key / commitment aggregation coefficients.
- **c** — challenge scalar.
- **Hₛ / Hₚ** — hash-to-scalar / hash-to-point functions.

!!! note "Keccak and ring sizes"
    Monero's CLSAG uses Keccak-derived hashing; ring and mixin sizes follow the external chain's current rules, which the superchain adapter tracks. The MPC layer does not change those rules — it only distributes the real signer's secret.

## See also

- [MPC overview](index.md)
- [ed25519](ed25519.md)
- [Chain adapters](../../07-bridge/chain-adapters.md) — Monero support
