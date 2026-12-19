# Roles & Rewards

Four roles earn TAN on Tangent. Each stakes collateral and is compensated from a specific revenue source.

## Validator

Validators create blocks and maintain consensus order.

- **Stake:** ≥ **12 TAN**.
- **Selection:** a randomly selected committee of up to **12 validators**, weighted by stake, eligible to produce the next block. They don't communicate — each is a fallback if the higher-priority validator fails to produce in time. See [Committee](../02-consensus/index.md#producer-selection-and-the-committee).
- **Earns:** block coinbase (1.2 TAN, decaying) plus the transaction fees in the block.
- **Genesis:** the first 5,000 blocks require no collateral and pay 40 TAN each, bootstrapping early participation.

Priority within an epoch is fixed: lower-priority validators cannot replace higher-priority blocks, and producing out of priority order requires proportionally harder work. This prevents a low-priority validator from cheaply overtaking the intended producer.

## Attester

Attesters run the off-chain bridge coordination.

- **Stake:** ≥ **900 TAN**.
- **Job:** operate an off-chain node, post bridge transactions into Tangent, and mediate participant communication in a zero-knowledge way (participants never talk directly — the attester relays using asymmetric encryption).
- **Selection per operation:** the coordinating attester is chosen for the **lowest fee requirement**; if a bridge's fee is too low, no attester may accept the job. A fresh random attester is chosen for each distinct operation.
- **Earns:** at least **10%** of the bridge operation fee.

## Participant

Participants hold the private-key shares that make up the bridge's MPC signing power.

- **Stake:** ≥ **2,700 TAN** (the largest stake — they guard the most sensitive material).
- **Selection:** randomly assigned into one or more bridges; group size is set by the attester at bridge creation, **7 to 23** participants.
- **Earns:** **60%** of the bridge fee (minus network fees), split among the participants who signed the transaction.

The higher stake reflects the higher trust requirement: participants store key shares, so compromise would be catastrophic — hence the larger bond and the random, shuffled assignment.

## Confirming attesters

Attesters other than the coordinator who submit the **confirmation** transaction for a bridge operation receive **the remainder** of the bridge fee after the coordinating attester's and participants' shares.

## The bridge fee split

```mermaid
flowchart TD
    FEE[Bridge withdrawal fee] --> A["Coordinating attester<br/>≥ 10%"]
    FEE --> P["Signing participants<br/>60% − network fees"]
    FEE --> C["Confirming attesters<br/>remainder"]
```

Attesters set the withdrawal fee in the destination chain's native token when the bridge is created. The split aligns incentives: the coordinator is paid for organizing, participants for signing, confirmers for verifying. See [Bridges](../07-bridge/index.md).

## Stake summary

| Role | Min stake | Revenue | Sensitivity |
|------|-----------|---------|-------------|
| Validator | 12 TAN | coinbase + tx fees | block production |
| Attester | 900 TAN | ≥10% bridge fee | coordination |
| Participant | 2,700 TAN | 60% bridge fee | **key shares** |
| Confirming attesters | — | remainder | confirmation |

!!! note "Stake size trades off with exposure"
    Higher stakes earn more but stay locked and are exposed to slashing for failed duties. Size positions deliberately. See [Penalties & Slashing](penalties-and-slashing.md).

## See also

- [Economics overview](index.md)
- [Penalties & Slashing](penalties-and-slashing.md)
- [Consensus](../02-consensus/index.md)
- [Bridges](../07-bridge/index.md)
