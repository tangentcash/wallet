# Wallet Setup

The wallet gate handles creation, import and unlock. It is the first screen you see on a fresh install — tangent.cash opens directly into it — and returns whenever the stored wallet must be unlocked. Additional wallets are added later through the settings page.

## Network Selection

The network pill at the top of the card switches the target network before keys are created or imported:

- **Regtest** — a private local node used for development and testing.
- **Testnet** — a public test network with the same rules as Mainnet, but with valueless coins (currently listed as unavailable).
- **Mainnet** — the live production network (marked *LIVE*).

Address prefixes follow the network: Mainnet addresses start with `tc`, and the import field validates against the selected network's prefixes.

![Network selection](./../assets/03-setup/2.png)

## Wallet Generation

1. **Password** — the page defaults to creating a new wallet. Choose a password (at least 6 characters) that encrypts the wallet keys on this device.
2. **Recovery Phrase** — a 24-word mnemonic is generated automatically. It is shown later under *More → Backup wallet → Reveal recovery phrase*; save the words in the exact order, they are the only way to recover funds if the device is lost. The password itself cannot be recovered.
3. **Create wallet** — the wallet activates immediately.

![Wallet creation](./../assets/03-setup/1.png)

## Wallet Import

Press *Import wallet* to bring existing credentials on board. A single field accepts everything and detects the type as you paste:

- **Recovery phrase** — a 24-word mnemonic (full read-write control).
- **Private key** — a single account secret key (full read-write control).
- **Public key** — monitor and compose, no signing.
- **Address** — read-only mode: balances and history only.
- **Wallet file** — a `.json` wallet file exported from this app, loaded through the file picker.

Each detected type shows a short hint of the control it grants. After pasting, set the device password that encrypts the imported credentials and press the import button.

![Import form](./../assets/03-setup/4.png)

## Unlock

On a device that already holds a wallet the gate shows **Welcome back**: enter the password to unlock the signing key. *Add or import a wallet →* switches to the creation/import forms without unlocking.

## Adding Another Wallet

*More → Switch wallet → Add wallet* (or the *next unused key* row in the account sheet) derives or imports an additional wallet next to the current one; switching between stored wallets is instant.

## Wallet Reset

Resetting follows the same flow as generation: destroy the current wallet (*More → Destroy wallet*) and create or import a new one from this page. On-chain funds are untouched as long as you still hold the recovery phrase.
