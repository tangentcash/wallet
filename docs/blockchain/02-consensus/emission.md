# Emission & Penalties

Tangent's native token is **TAN**. New TAN enters circulation only through the **coinbase** (block reward); the emission curve is linear-with-decay and hard-floored, so inflation trends toward zero rather than continuing indefinitely.

## The coinbase curve

The block reward is set per epoch. `epoch = block_number / epoch_length`, where `epoch_length = 500,000`:

$$
\text{coinbase}(\text{block}) = \max\!\big(\; 1.2 \cdot (1 - 0.01 \cdot \text{epoch}),\;\; 0.0002 \;\big)
$$

| Quantity | Value | Source (`policy.emission`) |
|----------|-------|----------------------------|
| Base coinbase | 1.2 TAN | `coinbase_value` |
| Decay per epoch | 1% | `decay_rate` |
| Epoch length | 500,000 blocks | `epoch_length` |
| Minimum coinbase | 0.0002 TAN | `min_coinbase_value` |
| Genesis coinbase | 40 TAN | `genesis_coinbase_value` |
| Genesis epoch length | 5,000 blocks | `genesis_epoch_length` |

The first epochs pay 1.2, then step down by 1% each epoch — 1.188, 1.176, 1.152, 1.14 … — until the formula would dip below **0.0002**, at which point the reward **floors** and stays flat. This keeps producing marginally profitable forever while capping annual inflation at roughly **0.0017%**.

!!! note "Reading the curve"
    The decay is **linear** (a fixed 1%-of-base subtraction per epoch), not exponential. The reward descends evenly and then flattens at the 0.0002 floor — reached around epoch 100.

## Genesis epoch

The **first 5,000 blocks** are a special bootstrap period:

- Coinbase is elevated to **40 TAN per block** to attract operators before the network has security.
- No producer collateral is required to participate.

After block 5,000 the normal curve and the producer-stake requirement take over.

## Total supply

Accounting for the genesis-epoch mint and the decaying tail, the protocol reaches a **circulating supply of about 30,500,000 TAN around block 80,500,000** (roughly the year 2056 at the 12-second target). There is no fixed pre-mine event in this model — supply comes from coinbase accrual over time.

## Rewards beyond coinbase

Producers also earn **transaction fees** collected in a block. Governance roles earn separate reward streams recorded on-chain:

| Role | Reward source | Stake (min) |
|------|---------------|-------------|
| Producer | Coinbase + block fees | 12 TAN |
| Attester | Share of bridge fees | 900 TAN |
| Participant | Share of bridge fees | 2,700 TAN |

Reward balances are queryable per account and asset (see the [RPC reference](../../node/services/03-rpc-reference.md): `getvalidatorproductionrewards`, `getvalidatorattestationrewards`, `getvalidatorparticipationrewards`). See [Economics](../09-economics/index.md) for the full fee-split model.

## Penalties

Governance roles are backed by stake and can be penalized for failing duties:

- **Producers** that neglect duties forgo their coinbase (and block fees), and can lose staked TAN — high-priority validators face penalties up to their coinbase reward plus collected TAN fees.
- **Attesters** and **participants** have stake-penalty thresholds (`attestation.stake_penalty_threshold` = 0.1, `participation.stake_penalty_threshold` = 0.15) governing how much stake can be slashed for misbehavior.

!!! warning "Stakes lock funds"
    Producing, attesting and participating all lock TAN. Size stakes deliberately — higher stakes earn more but stay locked and are exposed to slashing for failed duties.

## See also

- [Consensus overview](index.md) and [VDF & difficulty](vdf-and-difficulty.md)
- [Economics](../09-economics/index.md) — role incentives and fee splits
- [Transactions: gas & fees](../05-transactions/gas-and-fees.md)
