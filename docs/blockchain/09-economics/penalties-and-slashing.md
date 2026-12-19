# Penalties & Slashing

Staking only secures the network if misbehavior costs something. Tangent penalizes failed duties by forfeiting rewards and, in some cases, a bounded share of stake.

## Why penalties exist

Every role that acts — validators, attesters, participants — locks TAN. The stake is what gives the protocol leverage to punish neglect or malice. Without a penalty, a stake is just a deposit.

## Validator penalties

The producer slot is a duty, not just an opportunity.

- A validator that **neglects its slot** forgoes that block's coinbase and fees — the opportunity is simply lost.
- **High-priority** validators face the strongest penalty: **forfeiture equal to their coinbase reward plus any TAN fees** they would have earned, when they fail their duties.
- Because producing out of priority order requires harder work, a validator also cannot cheaply skip and catch up.

The design targets the *most-favored* validators hardest: the further up the committee you are, the more you had to lose by not producing.

## Attester & participant penalties

For bridge roles, penalties are **threshold-bounded** — a fraction of stake is at risk, not the whole stake.

| Role | Stake penalty threshold |
|------|-------------------------|
| Attester | `attestation.stake_penalty_threshold` = **0.1** |
| Participant | `participation.stake_penalty_threshold` = **0.15** |

A misbehaving attester risks up to **10%** of its stake; a misbehaving participant up to **15%**. The participant threshold is higher because participant failures (key-share misbehavior) are more dangerous to custody. These thresholds govern *how much* stake is slashed; the conditions that trigger them are attestation failures and protocol violations during bridge operations. See [Witness & attestation](../07-bridge/witness-and-attestation.md).

## Failure vs. malice

Not every penalty is punishment for wrongdoing. Some are economic consequences of unavailability:

```mermaid
flowchart TD
    MISS[Role duty not performed] --> Q{Why?}
    Q -->|unavailability| L[forgone rewards;<br/>priority penalty]
    Q -->|malicious attestation / key misuse| S[stake slash<br/>bounded by threshold]
    Q -->|committee fully unavailable| R[recovery block path]
```

- **Unavailability** — mainly lost rewards and priority-based penalties.
- **Malicious behavior** (false attestations, key-share abuse) — stake slashing up to the threshold.
- **Committee unavailable** — not a penalty path but a recovery one (below).

## Network recovery

If an entire committee becomes unavailable, the network is not stuck: **any node** can produce a **recovery block**, but it must meet a difficulty **60×** the current level, enforcing a minimum recovery time of ~12 minutes. Recovery blocks carry the **lowest priority** and can be replaced by the properly selected validator once it appears. This is an anti-halt safety valve, not a reward opportunity. See [Consensus](../02-consensus/index.md).

!!! note "Anticast is the user-side safety valve"
    On the bridge side, a user whose withdrawal is mis-handled recovers funds via **anticast** rather than through slashing. See [Withdraw lifecycle](../07-bridge/withdraw-lifecycle.md#anticast).

## Design intent

The penalty structure is deliberately asymmetric:

- **Reward loss first, stake loss second** — most failures cost opportunity, not principal.
- **Bounded slashing** — thresholds (10%/15%) cap downside, keeping staking viable.
- **Sensitivity-scaled** — the role holding the most dangerous secret (participant key shares) carries the highest stake *and* the highest slash threshold.

## See also

- [Economics overview](index.md)
- [Roles & Rewards](roles-and-rewards.md)
- [Emission & penalties](../02-consensus/emission.md)
- [Consensus](../02-consensus/index.md)
