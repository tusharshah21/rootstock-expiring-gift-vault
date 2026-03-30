# Expiring Gift Vault (State Machine)

A primitives-first Rootstock smart contract project that models **time-constrained value transfer** with strict state transitions.

## Project Overview

`ExpiringGiftVault` lets a sender lock funds for a recipient until an expiry timestamp.

Only two terminal outcomes are possible:

1. Recipient claims funds **before** expiry
2. Sender refunds funds **at or after** expiry

This demonstrates blockchain primitives directly:
- **State**: per-gift stored values + transition flags
- **Time**: `block.timestamp` gates valid transitions

## System Design

Each gift is represented by:

- `sender` (address)
- `recipient` (address)
- `amount` (uint256)
- `expiry` (uint256 timestamp)
- `claimed` (bool)
- `refunded` (bool)

### Interaction Flow (Mermaid)

```mermaid
flowchart TD
  A["Sender creates gift\nmsg.value > 0, expiry > now"] --> B["Gift Active"]
  B -->|"Recipient claims\nrecipient && now < expiry"| C["Claimed (Terminal)"]
  B -->|"Sender refunds\nsender && now >= expiry"| D["Refunded (Terminal)"]
```

### State Machine (Mermaid)

```mermaid
stateDiagram-v2
  [*] --> Active: createGift(value > 0, expiry > now)
  Active --> Claimed: claimGift by recipient && now < expiry
  Active --> Refunded: refundGift by sender && now >= expiry
  Claimed --> [*]
  Refunded --> [*]
```

Terminal states are mutually exclusive, and no further transitions are allowed once claimed or refunded.

### Rules and Constraints

- Gift creation requires positive value and future expiry
- Only recipient may claim
- Claim must happen strictly before expiry (`now < expiry`)
- Only sender may refund
- Refund may happen at or after expiry (`now >= expiry`) to avoid a dead zone
- Sender may update recipient before expiry while gift is still active
- Claim/refund can execute once only
- Reentrancy is mitigated with:
  - checks-effects-interactions pattern
  - `nonReentrant` lock modifier

### Reviewer-Driven Improvements

- **Boundary gap removed**: no timestamp dead-zone at `now == expiry`.
- **Recipient correction added**: `updateRecipient(giftId, newRecipient)` allows sender to fix a wrong recipient before expiry.
- **Documented operational constraints**:
  - If payout addresses are contracts that reject native token transfers, payouts can revert.
  - `block.timestamp` is used intentionally; small miner-time drift is acceptable for this use case.

## Project Structure

```text
contracts/
  ExpiringGiftVault.sol

test/
  ExpiringGiftVault.test.js

scripts/
  deploy.js

hardhat.config.js
package.json
README.md
```

## Setup & Local Run

1. Install dependencies
2. Compile contracts
3. Run tests

Use:

- `npm install`
- `npm run compile`
- `npm test`

## Test Coverage Summary

Implemented tests include:

### Happy Paths
- Create gift
- Claim before expiry
- Refund after expiry

### Failure Cases
- Claim after expiry fails
- Refund before expiry fails
- Non-recipient claim fails
- Non-sender refund fails
- Double claim/refund fails

### Edge Cases
- Exact expiry boundary behavior
- Zero value gift rejected
- Multiple gifts remain independent

All tests assert both state transitions and balance outcomes.

## Deploy to Rootstock Testnet

### 1) Configure Environment

Copy `.env.example` to `.env` and set:

- `ROOTSTOCK_TESTNET_RPC_URL`
- `PRIVATE_KEY`
- (optional) explorer values for verification

### 2) Deploy

- `npm run deploy:testnet`

This prints the deployed contract address.

### 3) Verify on Rootstock Explorer

Using the deployed address:

- `npm run verify:testnet -- <DEPLOYED_CONTRACT_ADDRESS>`

Default explorer endpoints are configured for Rootstock Testnet Blockscout:
- Browser: `https://rootstock-testnet.blockscout.com`
- API: `https://rootstock-testnet.blockscout.com/api`

## Why This Design Demonstrates Primitives

This system focuses on deterministic on-chain behavior over UI:

- A minimal but expressive state machine
- Timestamp-gated transitions
- Strict role authorization (`sender` vs `recipient`)
- Immutable transaction history through events

It is intentionally simple, auditable, and easy to reason about — ideal for a Rootcamp capstone centered on core blockchain primitives.
