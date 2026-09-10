# CipherNet

![CI](https://github.com/V1shnuuu/CipherNet/actions/workflows/ci.yml/badge.svg)

> The Privacy Layer for Digital Trust.

## Live Demo

<https://cipher-net-eight.vercel.app/>

## Contract Address

| Network | Address |
|---------|---------|
| Preprod | **NOT YET DEPLOYED** — see the deploy runbook below |

> No `CredentialRegistry` contract has been deployed to Preprod yet, so there is
> no address to publish. An earlier revision of this README carried a
> placeholder hex string that was never a real deployment; it has been removed
> rather than left to mislead.
>
> Deploy with [Running against a live network](#running-against-a-live-network),
> then set `NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS` and paste the address into the
> table above. Nothing else in the code has to change — the same call path goes
> live the moment that variable is set.

## Project Status

**Prototype, wired to the real Midnight stack.**

| Piece | State |
|---|---|
| Compact contract (`contracts/CredentialRegistry.compact`) | Complete |
| Midnight.js SDK integration | Complete — real packages, real call path |
| Lace wallet connect / disconnect | Complete via `@midnight-ntwrk/dapp-connector-api` |
| Circuit calls from the frontend | Complete — `findDeployedContract` → `callTx.CIRCUIT()` |
| Local proof generation | Complete — proofs are built on the user's own proof server |
| Contract deployed to a public network | **Not yet.** No address is published. |

Because no contract address is published, the hosted demo runs in **simulation
mode** and says so on screen: every result carries a badge reading *"Simulated —
not on-chain"* with the reason. Set `NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS` and
the exact same code path issues live circuit calls — see
[Running against a live network](#running-against-a-live-network).

## What This Does

Organisations that verify credentials — degrees, medical licences, professional
certifications — normally receive the whole document in plaintext. CipherNet
replaces that with a zero-knowledge proof. The holder proves their credential is
registered and active; the verifier receives a boolean and nothing else.

## Privacy Model

- **Public:** the SHA-256 credential hash, the issuer digest, the issuance
  timestamp, and the active/revoked status.
- **Private:** the credential document, owner PII (name, ID numbers, grades), and
  the owner secret.
- **Proved without revealing:** that the holder possesses a document matching the
  registered hash — without disclosing the document or the owner secret to the
  network or the verifier.

## Privacy Claim

An on-chain observer sees a state verification event carrying the credential hash,
the issuer digest and the boolean result. They cannot see the credential contents,
the owner's identity, or any plaintext metadata; those never leave the user's
device. This is enforced by the `sealed ledger` declaration and the `disclose(...)`
boundaries in the [contract source](#-smart-contract-source-code-contractscredentialregistrycompact),
and asserted by `tests/contract-structure.test.ts`.

---

## Midnight.js SDK Integration

Every package below is a declared dependency in `package.json` and imported from
`lib/midnight/`. Full detail: [`docs/midnight-integration.md`](docs/midnight-integration.md).

| Package | Used in | For |
|---|---|---|
| `@midnight-ntwrk/dapp-connector-api` | `lib/midnight/connector.ts` | Wallet discovery, connect, sign, submit |
| `@midnight-ntwrk/midnight-js-contracts` | `lib/midnight/contract.ts` | `findDeployedContract`, `callTx.CIRCUIT()` |
| `@midnight-ntwrk/midnight-js-types` | `lib/midnight/providers.ts` | `MidnightProviders` interfaces |
| `@midnight-ntwrk/midnight-js-network-id` | `lib/midnight/providers.ts` | `setNetworkId` |
| `@midnight-ntwrk/midnight-js-indexer-public-data-provider` | `lib/midnight/providers.ts` | Ledger state + tx watching |
| `@midnight-ntwrk/midnight-js-http-client-proof-provider` | `lib/midnight/providers.ts` | Local proof server client |
| `@midnight-ntwrk/midnight-js-level-private-state-provider` | `lib/midnight/providers.ts` | Encrypted private state |
| `@midnight-ntwrk/midnight-js-fetch-zk-config-provider` | `lib/midnight/providers.ts` | ZKIR + proving/verifier keys |
| `@midnight-ntwrk/midnight-js-protocol` | `lib/midnight/providers.ts` | Ledger `Transaction` types |
| `@midnight-ntwrk/compact-runtime` | transitive | Compact execution runtime |

> `@midnight-ntwrk/midnight-js-network-provider` is **not a published npm package**
> (`npm view` returns 404). Its responsibilities are split across
> `midnight-js-network-id` (network selection) and
> `midnight-js-indexer-public-data-provider` (network data access) — both declared
> and used above.

---

## Workflows

### 1. Wallet connect / disconnect

```
User clicks "Connect"
        │
        ▼
detectWallets()            enumerate window.midnight (Lace injects as `mnLace`)
        │
        ▼
connectWallet(key)         v4:     api.connect(networkId) → ConnectedAPI
        │                  legacy: api.enable()           → wallet API
        ▼
hintUsage([...])           one permission prompt instead of several
        │
        ▼
getShieldedAddresses()     address, coin public key, encryption public key
getConfiguration()         indexer + proof server endpoints (wallet's preference wins)
        │
        ▼
network check              refuse if wallet network ≠ NEXT_PUBLIC_MIDNIGHT_NETWORK_ID
        │
        ▼
WalletSession              held in a ref; only the wallet key is persisted


User clicks "Disconnect"
        │
        ▼
clearProviders() + clearContract()      drop memoised providers and contract handle
localStorage.removeItem(lastWallet)     no silent reconnect on next visit
session ref → null                      nothing further is sent to the wallet
        │
        ▼
report whether the wallet still authorises this origin,
so the user knows to revoke it in the extension if they want to
```

The DApp Connector spec has no `disconnect` method — authorisation lives in the
wallet and only the user can revoke it. The dApp drops everything it holds; the UI
says exactly that rather than implying more.

### 2. Register a credential

```
Form (name, issuer, credential id, description)
        │
        ▼
deriveCredentialHashes()          SHA-256, in the browser
        │                         credentialHash = H("ciphernet:v1:ID:ISSUER:NAME")
        │                         issuerHash     = H(issuer)
        ▼
runRegisterCredential()
        │
        ▼
findDeployedContract(providers, { compiledContract, contractAddress, privateStateId })
        │
        ▼
callTx.registerCredential(credentialHash, issuer, timestamp)
        │
        ├─ 1. circuit executes locally against the compiled Compact artifacts
        ├─ 2. proofProvider → http://127.0.0.1:6300     ZK proof, on your machine
        ├─ 3. walletProvider.balanceTx → Lace           fees + balancing, user signs
        ├─ 4. midnightProvider.submitTx → Lace          relays the sealed transaction
        └─ 5. publicDataProvider                        watches the indexer to finality
        │
        ▼
{ txHash, blockHeight, mode: 'live' }
```

The document, the owner's PII and the owner secret never enter this path. Only the
three circuit arguments reach the ledger.

### 3. Verify a credential

```
Pick a registered credential (its issuer digest and timestamp are circuit inputs)
        │
        ▼
runVerifyCredential()
        │
        ▼
callTx.verifyCredential(credentialHash, issuer, timestamp) → Boolean
        │
        ├─ proof generated locally from the private witness
        └─ ledger records the hash, the issuer digest, and the boolean
        │
        ▼
Verifier sees:  ✓ VERIFIED        ← and nothing else
```

### 4. Execution mode

```
isLiveModeConfigured()?
        │
   yes ─┴─ no ──────────────────────────────────► simulate + label "not on-chain"
        │
        ▼
   try live circuit call
        │
        ├─ success ──────────────────────────────► mode: 'live', on-chain badge
        ├─ USER_REJECTED ────────────────────────► surface the error (never a fake success)
        └─ NO_ZK_ARTIFACTS / NO_PROOF_SERVER /
           NO_WALLET / NETWORK_MISMATCH ─────────► simulate + show the reason
```

Simulated results render a **"Simulated — not on-chain"** badge and their
transaction hash is labelled *Placeholder Transaction Hash*.

### 5. Build and CI

```
npm run compile:managed   compactc → managed/CredentialRegistry/
                          zkir + keys copied to public/midnight/
                          no compiler? → artifactStatus: "source-only", no fake artifacts
npm run verify:contract   asserts the public/private boundary in the Compact source
npm run lint              eslint
npm run typecheck         tsc --noEmit
npm test                  vitest — contract boundary + SDK wiring + crypto helpers
npm run build             next build + server tsc
```

`.github/workflows/ci.yml` runs all six on every push and PR to `main`.

---

## File Structure

```
CipherNet/
├── contracts/
│   └── CredentialRegistry.compact   Compact source: ledger state + 3 circuits
├── managed/                         compactc output + source-hash manifest
├── src/
│   ├── components/
│   │   ├── WalletConnect.tsx        wallet connect/disconnect UI
│   │   └── CircuitCall.tsx          circuit call button + result display
│   └── hooks/
│       └── useMidnight.ts           Midnight.js SDK hook
├── lib/
│   ├── midnight/                    SDK layer (connector, providers, contract)
│   └── wallet-provider.tsx          React context holding the wallet session
├── app/                             Next.js App Router routes
├── components/                      shared UI (execution-mode badge, layout)
├── tests/                           Vitest: privacy boundary + SDK wiring
├── public/
├── .github/workflows/ci.yml
├── README.md
├── package.json
└── next.config.mjs
```

The challenge spec lists `App.tsx` / `main.tsx` / `vite.config.ts`. This project
uses **Next.js**, which the spec allows in place of Vite; the App Router's `app/`
directory replaces `App.tsx` and `main.tsx`, and `next.config.mjs` replaces
`vite.config.ts`. The three spec-named modules — `WalletConnect.tsx`,
`CircuitCall.tsx` and `useMidnight.ts` — sit at the exact paths given.

## Networks

Endpoints match the official `create-mn-app` scaffolder. Note that network ids
are lowercase — `preprod`, not `Preprod`; the wallet reports the lowercase form
and a mismatch is refused at connect time.

| | preprod | preview |
|---|---|---|
| Indexer | `indexer.preprod.midnight.network/api/v4/graphql` | `indexer.preview.midnight.network/api/v4/graphql` |
| Node | `rpc.preprod.midnight.network` | `rpc.preview.midnight.network` |
| Proof server | `127.0.0.1:6300` (yours) | `127.0.0.1:6300` (yours) |
| Faucet | [nethermind.dev](https://midnight-tmnight-preprod.nethermind.dev) | [nethermind.dev](https://midnight-tmnight-preview.nethermind.dev) |

## Tech Stack

Compact (Midnight smart contract language) · Midnight.js · Next.js 15 (App
Router, React 19) · TypeScript · Tailwind CSS · Vitest.

## Prerequisites

- Node.js v22+
- [Lace wallet](https://www.lace.io/) with the Midnight extension, on **preprod**
- Docker (runs the local proof server)
- The Compact toolchain. It is **not an npm package** — install it with:

```bash
curl --proto '=https' --tlsv1.2 -LsSf   https://github.com/midnightntwrk/compact/releases/latest/download/compact-installer.sh | sh
compact --version
```

## Setup & Run Locally

```bash
git clone https://github.com/V1shnuuu/CipherNet.git
cd CipherNet
npm install
cp .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. Without further setup the app runs in simulation
mode and labels every result as such.

## Running against a live network

```bash
# 1. Compile the circuits (needs the `compact` toolchain from Prerequisites)
npm run compile:managed

# 2. Start the local proof server. Proving sees your private witness, so it runs
#    on your machine — never a shared host.
npm run proof-server

# 3. Deploy to Preprod. On first run this generates a wallet, prints its 24-word
#    recovery phrase, and waits while you fund the address from the faucet:
#    https://midnight-tmnight-preprod.nethermind.dev
npm run deploy:preprod

npm run dev
```

`deploy:preprod` writes the contract address into `.env.local` and the Contract
Address table above automatically, so the two cannot drift apart. To set an
address obtained some other way:

```bash
npm run set:contract -- PASTE_ADDRESS_HERE
```

To reuse an existing wallet instead of generating one, set
`MIDNIGHT_WALLET_MNEMONIC` (your Lace recovery phrase) or `MIDNIGHT_WALLET_SEED`
before deploying.

Connect Lace on the matching network and the badge on every result switches from
*Simulated* to *On-chain*.

## Run Tests

```bash
npm test
```

22 tests across three suites: the Compact privacy boundary, the Midnight.js SDK
wiring, and the credential hashing helpers.

## Product Proposal

See [PROPOSAL.md](PROPOSAL.md).

## Demo Video

**[PLACEHOLDER — re-recording against the current build]**

The [previous recording](https://drive.google.com/file/d/1qSTCJ1zUBWI6814CqAIUMZOS4XBFF3aY/view?usp=sharing)
predates the Midnight.js rewiring: it shows the old mock-backed flow, without the
wallet picker or the execution-mode badges. It is kept here only for history and
does not represent the code in this repository.

---

## 📜 Smart Contract Source Code (`contracts/CredentialRegistry.compact`)

```compact
pragma language_version >= 0.23.0;

import CompactStandardLibrary;

export enum CredentialStatus {
  ACTIVE,
  REVOKED
}

export struct CredentialRecord {
  issuer: Bytes<32>,
  timestamp: Uint<64>,
  status: CredentialStatus
}

// PUBLIC LEDGER STATE ONLY.
// The credential document, owner secret, witness nonce, plaintext metadata, and
// issuer signature must stay in the TypeScript driver/client witness flow.
export sealed ledger credentialRecords: Map<Bytes<32>, CredentialRecord>;

export circuit registerCredential(
  credentialHash: Bytes<32>,
  issuer: Bytes<32>,
  timestamp: Uint<64>
): [] {
  assert(!credentialRecords.member(credentialHash), "Credential already registered");

  credentialRecords.insert(
    disclose(credentialHash),
    CredentialRecord {
      issuer: disclose(issuer),
      timestamp: disclose(timestamp),
      status: CredentialStatus.ACTIVE
    }
  );
}

export circuit verifyCredential(
  credentialHash: Bytes<32>,
  issuer: Bytes<32>,
  timestamp: Uint<64>
): Boolean {
  assert(credentialRecords.member(credentialHash), "Credential is not registered");

  const record = credentialRecords.lookup(credentialHash);
  return record.status == CredentialStatus.ACTIVE &&
    record.issuer == issuer &&
    record.timestamp == timestamp;
}

export circuit isCredentialActive(credentialHash: Bytes<32>): Boolean {
  assert(credentialRecords.member(credentialHash), "Credential is not registered");

  return credentialRecords.lookup(credentialHash).status == CredentialStatus.ACTIVE;
}
```

---

## 🗺️ Roadmap

- **Phase 1 (current):** Foundation — contract, wallet integration, registration
  and verification against live circuits.
- **Phase 2:** Issuer Console — organisation onboarding, managed issuance,
  revocation controls.
- **Phase 3:** Proof Automation — advanced circuits, proof composition,
  policy-driven disclosure.
- **Phase 4:** Enterprise Network — multi-tenant governance, role-based access,
  cross-chain verification.

---

<div align="center">
  <p>Built with privacy by design for the <strong>Midnight Moonshots Accelerator</strong>.</p>
</div>
