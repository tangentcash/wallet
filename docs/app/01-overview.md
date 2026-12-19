# Overview

Tangent Wallet is a non-custodial application for the Tangent blockchain. It keeps your keys on your device, talks to the network through public RPC servers you can replace at any time, and bundles a block explorer, a bridge (vault) interface, a decentralized exchange front-end and a transaction composer in a single app. The same interface runs as a Web app at [tangent.cash](https://tangent.cash) and as a desktop application.

## Security First

Wallet credentials are stored encrypted on the device, protected by a password. Signing always happens locally — even when you browse the explorer or the DEX, your key is never sent anywhere. A watch-only import lets you monitor balances and history without ever touching a private key.

The app keeps no accounts and runs no analytics. Two small preference cookies remember the public address you last browsed and your display currency so the server can pre-render personalized pages on the very first paint; both contain no secret material, expire after one year and can be deleted at any time.

## Navigation

The bottom bar carries three sections:

- **Home** — the trading desk: the market page with **Balance**, **Swap**, **Trade** and **Earn** tabs, the portfolio worth header and the cross-chain atomic swap booking flow.
- **Wallet** — your account page, the block explorer, vaults (bridges), the transaction approval screen and every explorer entity page (block, transaction, program, token).
- **More** — app settings and the legal pages.

## Home

The Home page is the wallet-and-market hub. The header chip opens the account sheet, shows the portfolio worth in your display currency with the 24h profit, and lets you refresh balances. The tabs cover account balances with open orders and positions (**Balance**), instant routed swaps (**Swap**), the searchable market list (**Trade**) and delegated liquidity vaults (**Earn**). Every tab is also a URL (`?view=wallet`, `?view=router`, `?view=atomic-router`, `?view=pairs`, `?view=delegated-pools`), so any state — including swap assets, amounts and slippage — is shareable. Without a connected wallet the page opens on the cross-chain **Atomic swap** flow.

![Home](./../assets/01-overview/1.png)

## Explorer

The global finder (magnifier on the account header) routes anything you paste: a Tangent address opens the account page, a number or block hash opens the block page, a program id (130-character hex) opens the program page, an asset handle (`CHAIN` or `CHAIN:TOKEN:CONTRACT_ADDRESS`, for example `TAN:USDC:M6Nb8…`) opens the token page, and anything else opens as a transaction. The explorer itself streams live **Blocks**, **Transactions** and **Vaults** feeds.

## Tokens

Every asset has a public **token page** showing its identity, holders count and whitelist verification status (`Verified`, `Unverified · not whitelisted`, `Fake`), the witness registration for bridged tokens and the native chain parameters for coins.

![Token page](./../assets/01-overview/6.png)

A token page: identity, holders, verification badge and the on-chain witness registration when it exists.

![Coin page](./../assets/01-overview/7.png)

A native coin page: the same identity block plus the external chain's consensus parameters.

## Payments

Every on-chain action is composed in a dialog — token transfers, account setup (block production, vault participation, attestations, vault allocation and migrations) and vault deposits/withdrawals — and lands on the **Approve** page for simulation, gas tuning and signing.

## Decentralized Exchange

The Home page is a full trading terminal on top of an on-chain order book and concentrated liquidity pools: price chart, depth chart, order maker, liquidity pools, market activity and an account view with open orders and positions. Cross-chain trades run through bookable **atomic swaps** that chain a deposit, an on-chain swap and a withdrawal into one tracked execution.

![Trading terminal](./../assets/01-overview/2.png)

## Vaults (Bridges)

Assets from external blockchains (Bitcoin, Ethereum, Tron, Ripple and others) move in and out through vaults run by on-chain participant committees. The Vaults page shows funding addresses for deposits, vault capacity and queues, and guides withdrawals back to the destination chain.

## Networks

Three networks are selectable at wallet setup: **Regtest** (a local development node), **Testnet** (public peers with test coins) and **Mainnet** (live production network). The active network is always visible in the account header.
