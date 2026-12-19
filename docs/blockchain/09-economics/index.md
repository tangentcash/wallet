# Economics

Tangent's token is **TAN**. This section covers how TAN enters circulation, where it flows, who stakes it, and how misbehavior is penalized. The detailed emission curve lives in [Consensus: Emission & penalties](../02-consensus/emission.md); here we assemble the whole economic picture.

## Where TAN comes from

New TAN enters the supply **only** through the block coinbase — there is no ongoing inflation mechanism beyond block rewards.

| Parameter | Value |
|-----------|-------|
| Coinbase (steady state) | 1.2 TAN per block |
| Decay | 1% per epoch (500,000 blocks), linear, floored at 0.0002 TAN |
| Genesis epoch | First 5,000 blocks pay 40 TAN/block, **no collateral required** |
| Target block time | 12 seconds |
| Terminal supply | 30,500,000 TAN at block ~80,500,000 (~year 2056) |
| Long-run annual inflation | ~0.0017% |

The linear decay with a hard floor means inflation trends toward zero rather than continuing indefinitely. See [Emission](../02-consensus/emission.md#the-coinbase-curve).

## Where TAN goes

```mermaid
flowchart TD
    CB[Block coinbase] --> V[Block producer]
    F[Transaction fees] --> V[Block producer]
    BF[Bridge withdrawal fees] --> AT[Coordinating attester ≥10%]
    BF --> PA[Participants 60% − network fees]
    BF --> CF[Confirming attesters remainder]
```

Three revenue sources:

1. **Block coinbase** — new TAN paid to the producer of each block.
2. **Transaction fees** — gas × fee-rate, paid to the block producer (and free when the network is underused — see [Gas & Fees](../05-transactions/gas-and-fees.md)).
3. **Bridge withdrawal fees** — split among the bridge committee (below).

## Who stakes

Every role that acts on the network locks TAN as collateral. Staking is the skin-in-the-game that makes misbehavior costly.

| Role | Minimum stake | Earns |
|------|---------------|-------|
| **Validator** | 12 TAN | coinbase + tx fees |
| **Attester** | 900 TAN | ≥10% of bridge fees |
| **Participant** | 2,700 TAN | 60% (minus network fees) of bridge fees |

!!! info "Minimums may decrease"
    Staking minimums are floors that the protocol may lower over time.

Details of each role and the fee split are in [Roles & Rewards](roles-and-rewards.md).

## Misbehavior costs

Producing, attesting and participating all lock TAN, and the same stake is exposed to penalty for failed duties. The [Penalty Framework](penalties-and-slashing.md) covers thresholds and mechanics.

## Congestion pricing

Fees are market-priced: under heavy use the fee-rate rises; under light use transactions can be **free**. This ties demand to cost rather than fixing a price. See [Gas & Fees](../05-transactions/gas-and-fees.md#congestion-and-costless-transactions).

## See also

- [Roles & Rewards](roles-and-rewards.md)
- [Penalties & Slashing](penalties-and-slashing.md)
- [Emission & penalties](../02-consensus/emission.md)
- [Bridges](../07-bridge/index.md) — the fee economy of cross-chain transfers
