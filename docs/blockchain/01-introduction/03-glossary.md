# Glossary

Terms used across the blockchain documentation, in one place.

## Consensus

**Block**
A sequential unit that groups transactions and commits the resulting state. Tangent targets one every 12 seconds.

**Committee**
The set of validators eligible to produce the next block, ordered by priority. If a higher-priority producer misses its slot, a lower-priority one may produce, at a higher difficulty cost.

**Coinbase**
The block reward minted to the producer, in TAN. See [Emission](../02-consensus/emission.md).

**Epoch**
A span of blocks (`epoch_length`, 500,000) used to step the coinbase decay.

**Genesis epoch**
The first 5,000 blocks, with an elevated coinbase and no producer collateral, to bootstrap security.

**Producer / Validator**
An account (running node software) that may create blocks once staked for block production.

**Priority**
A producer's position in the committee for a slot. Priority #1 is "unforkable"; later priorities carry a difficulty bump.

**Slot**
A block-production window used to measure average block time, congestion and the next minimum gas price.

**Sequential proof-of-work (sPoW)**
Proof-of-work via a Verifiable Delay Function that must be computed sequentially; it measures elapsed work rather than creating a winner-take-all lottery.

**VDF (Verifiable Delay Function)**
A function requiring many sequential steps to compute but little work to verify (Wesolowski's construction here). It gives blocks a monotone "time passed" proof.

## State

**Account**
An entity that can send transactions; also a small database holding balances, program storage and governance records.

**Address**
A Bech32M encoding of a 20-byte public-key hash, prefixed `tc`.

**Nonce**
A strictly increasing per-account counter that prevents replay.

**State root / Tx root / Receipt root**
Merkle **transition** commitments placed in the block header: each is a tree over the parent block's root for that field plus the entries this block added. The state root therefore records *how the state became what it is*, not the full live state — see [Merkle roots](../03-state/merkle-and-roots.md).

**Multiform / Uniform**
Generic account-storage shapes exposed by the RPC (a row/column-indexed record and a single indexed record). See [Wire Format](../10-wire-format.md).

## Execution

**Program**
A smart contract: an account with executable, immutable AngelScript code organized into functions.

**VM**
The virtual machine that runs program bytecode deterministically.

**Calldata**
The encoded function call and arguments attached to a transaction.

**Event log**
The ordered list of events a transaction emitted (transfers, fills, vault movements), used for auditing and indexing.

## Accounts & identities

**Routing address**
An address owned by your account used to route or withdraw bridged assets.

**Witness / Custodian account**
Auxiliary bridge-related identities attached to an account (purposes `witness`, `router`, `custodian`, `bridge`).

## Cross-chain

**Bridge / Vault**
An on-chain committee that custodies external-chain assets and settles deposits/withdrawals. (The app calls these *vaults*; the protocol layer calls them *bridges*.)

**Attester**
The role that runs an off-chain node, observes external-chain transactions and posts attestations into Tangent.

**Participant**
A staked member of a bridge committee holding a private key share.

**Attestation**
A transaction proving an off-chain transaction, used to mint/burn bridged tokens.

**Route / Bind**
A request/response pair to create and confirm an off-chain deposit address for an account.

**Withdraw / Broadcast**
A request to send on-chain tokens out to an external address, and the attester's response reporting the on-chain result.

**Anticast**
A protest that re-mints funds if a broadcast reported success but no matching external transaction exists (after a time-lock).

**Superchain**
The internal service that scans external blockchains and feeds relevant transactions to consensus.

## Cryptography

**MPC**
Multi-party computation: jointly signing (or key-genning) so no single member ever holds the full secret.

**DSA**
Digital signature algorithm. Tangent MPC-signs over secp256k1, secp256k1-Schnorr, ed25519 and ed25519-CLSAG.

**Paillier encryption**
Additively homomorphic encryption used in the distributed ECDSA protocol.

**Shamir Secret Sharing (SSS)**
Threshold secret splitting used for participant key shares and migration.

**Quorum**
The number of shares needed to reconstruct or migrate — \((2N + 2)/3\) of a committee.

## Economics

**Stake**
TAN locked to qualify for a governance role (production, participation, attestation).

**Slashing / Penalty**
Loss of stake or coinbase for failing a governance duty.
