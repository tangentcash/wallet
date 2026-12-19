# Consensus

Tangent finalizes blocks with a **hybrid of proof-of-stake and sequential proof-of-work**: staking decides *who* may produce a block, and a verifiable delay function proves *that time has passed* so the chain gains a tamper-evident weight without validators ever having to talk to each other.

This section covers:

- **This page** — the producer model, committee, priority and the two halves of the hybrid.
- **[VDF & difficulty](vdf-and-difficulty.md)** — the sequential proof, difficulty adjustment, and recovery blocks.
- **[Emission](emission.md)** — the coinbase curve, the genesis epoch, and penalties.

## Why a hybrid

Proof-of-stake alone bases security entirely on economic weight, which can be attacked through long-range forks and stake manipulation. Proof-of-work alone wastes energy and creates a hardware lottery. Tangent takes the useful half of each:

| Concern | Provided by |
|---------|-------------|
| Who can produce, economic skin-in-the-game | **PoS** (staked producers, committee priority) |
| A monotone, cheaply-verifiable notion of elapsed time | **sPoW** (VDF proof in the header) |
| Fork-choice weight that can't be backdated | VDF-derived chain work |

The key property is that **validators do not communicate to produce**. A producer builds on what it has, runs the VDF, and proposes. Safety comes from staking and priority ordering; the VDF supplies an honest "clock" that makes rewriting history require redoing sequential work.

## Producer selection and the committee

- An account enables **block production** with a setup transaction and a stake of at least **12 TAN** (`production.min_stake_value`).
- For each slot the protocol forms a **committee of up to 12 producers** (`production.max_per_block`). Producers do not coordinate; they independently attempt to produce, and the chain accepts the highest-priority valid block.
- A committee is effectively "a tiny group of randomly-selected miners, each of whom takes over if the one above them fails to produce in reasonable time."

### Priority

Priority is a producer's rank for the slot.

- Priority **#1** ("unforkable") blocks have instant finality.
- Lower priorities are still valid but must carry a **higher difficulty**. The header difficulty is multiplied by `bump_per_priority` (**1.3625**) per rank step, so late producers must show proportionally more work. This prevents a low-priority block from silently replacing a high-priority one.

```mermaid
flowchart TD
    S[Slot begins] --> P1{Priority #1 produces?}
    P1 -- yes --> F1[Block accepted, unforkable]
    P1 -- no --> P2[Priority #2 may produce<br/>difficulty x1.3625]
    P2 --> P3[Priority #3 ...<br/>x1.3625 again]
    P3 --> C{Whole committee absent?}
    C -- yes --> R[Anyone may produce a<br/>recovery block, 60x difficulty]
```

## Network congestion

Each block tracks how full the slot was. Congestion is computed against the slot gas limit:

$$
\text{congested} \iff \frac{\text{slot gas use}}{\text{slot gas limit} / 10^6} > 250{,}000
$$

i.e. roughly **25% slot utilization**. When the chain is congested, nodes refuse **zero-gas** transactions and only include fee-paying ones; when utilization falls back below the threshold, costless transactions are accepted again. See [Gas & Fees](../05-transactions/gas-and-fees.md).

## Fork and re-org resolution

As blocks arrive, a node resolves competing branches by accumulated work, not wall-clock arrival order. The block carrying more total work (VDF work plus the gas/priority weighting) wins. Deep reorganizations that could stall a node are opt-in (`consensus.reorganizable` in node config) and off by default.

## Finality in practice

- A **priority-#1 block** is unforkable and gives effective instant finality.
- Other blocks gain finality as more blocks accumulate on top (confirmations), because orphaning them would require redoing their sequential work and producing a heavier alternative.

!!! warning "What finality is not"
    Finality here is economic-plus-work security, not an absolute guarantee. The [recovery-block](vdf-and-difficulty.md#recovery-blocks) path exists precisely for the case where the whole committee for a slot is unavailable.

## See also

- [VDF & difficulty](vdf-and-difficulty.md)
- [Emission & penalties](emission.md)
- [State & roots](../03-state/index.md) — what a block commits to
- [Node Operations](../../node/01-install.md) — running a producer
