# VDF & Difficulty

Sequential proof-of-work in Tangent is realized with a **Verifiable Delay Function**. This page explains what a VDF does for the chain, how difficulty is set and adjusted, and how the network recovers if a committee disappears.

## What the VDF proves

A VDF is a function that needs **many sequential steps** to evaluate but is **cheap to verify**. Tangent uses a **Wesolowski-style** construction over a group of unknown order:

$$
\pi : \quad y = x^{2^T} \bmod N, \qquad e \approx \frac{2^{T'}}{r}
$$

Computing \(y\) requires \(T\) sequential squarings and cannot be parallelized; a witness \(\pi\) lets any node check the result in a handful of multiplications. The result is a monotone, non-backdatable "this much sequential time has elapsed" statement embedded in each block.

### Why not classic PoW?

Traditional proof-of-work creates a **lottery**: whoever has the most hashing hardware and luck finds a nonce first. A VDF has **no luck factor** — everyone doing the work reaches the same value at the same time. So it is useless as a competitive mining race, which is exactly the point:

```mermaid
flowchart LR
    A[Classic PoW] --> A1[Winner-take-all lottery<br/>hardware races]
    B[VDF sPoW] --> B1[Uniform elapsed-time proof<br/>no race, no luck]
```

Instead the VDF supplies a **reliable chain weight**: to rewrite a history of blocks you must redo the sequential work for each one, which cannot be short-circuited or parallelized. This is the weakness pure proof-of-stake has (a rich attacker can fork cheaply) that sPoW closes.

## Difficulty

Difficulty is the VDF work target encoded in a block header. It controls how hard each block is to produce and is the substrate the priority and recovery rules multiply into.

| Setting (`policy.pow`) | Value | Role |
|------------------------|-------|------|
| `difficulty` | 2048 | Baseline difficulty |
| `adjustment_time` | 120,000 ms | Window over which difficulty adapts |
| `max_increase` | 2.00 | Max upward step per adjustment |
| `max_decrease` | 0.50 | Max downward step per adjustment |
| `bump_per_priority` | 1.3625 | Multiplier per committee priority rank |
| `bump_outside_priority` | 60.0 | Multiplier for recovery blocks |
| `time` | 12,000 ms | Target block time |

Difficulty **adjusts toward the 12-second target** over each `adjustment_time` window, but never by more than 2x up or 0.5x down in a single step. This bounds how fast the chain can react, preventing difficulty shocks from a sudden hash-rate change or a stall.

### Priority weighting

A producer ranked below the slot leader must produce a harder block. The effective difficulty scales by `bump_per_priority` for each rank step:

$$
d_{\text{effective}} = d \cdot 1.3625^{\,\text{priority} - 1}
$$

So a priority-#3 producer shows about \(1.3625^2 \approx 1.86\times\) the work of a priority-#1 producer. This is what makes late blocks *possible but strictly weaker*, protecting the high-priority chain.

## Recovery blocks

If **the entire committee for a slot is unavailable**, the chain could stall. To prevent that, **any node** may produce a **recovery block** — but at a steep cost:

- Recovery difficulty is the current difficulty multiplied by `bump_outside_priority` (**60**), giving a **minimum recovery time of about 12 minutes** (60 × 12 s).
- A recovery block has the **lowest possible priority**, so the moment a legitimately-selected producer appears, its block replaces the recovery block.

```mermaid
sequenceDiagram
    participant C as Committee (slot)
    participant A as Any node
    participant N as Network
    C--xN: no block (committee down)
    A->>N: recovery block (difficulty x60, ~12 min)
    N->>N: accept as liveness fallback (lowest priority)
    C->>N: selected producer returns, proposes
    N->>N: valid committee block replaces recovery block
```

Recovery blocks therefore provide **liveness** without compromising **safety**: they keep the chain moving under a full-committee outage, yet are always superseded by a properly-selected block.

!!! note "Security trade-off"
    The 60x bump makes recovery blocks expensive enough that they are a last resort, not an everyday path. They exist to guarantee the chain cannot be frozen simply because a slot's committee is offline.

## See also

- [Consensus overview](index.md)
- [Emission & penalties](emission.md)
- [State & roots](../03-state/index.md)
- [Node Operations](../../node/01-install.md)
