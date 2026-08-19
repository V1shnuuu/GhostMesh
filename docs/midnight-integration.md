# Midnight Integration

How CipherNet talks to Midnight: which packages, which files, and what has to be
running for a circuit call to actually reach the ledger.

## Packages

All from the public npm registry, pinned in `package.json`:

| Package | Role in CipherNet |
|---|---|
| `@midnight-ntwrk/dapp-connector-api` | Wallet discovery, connect, balance, sign, submit. Typed against `window.midnight`. |
| `@midnight-ntwrk/midnight-js-contracts` | `findDeployedContract`, `callTx.<circuit>()` — the actual circuit invocation. |
| `@midnight-ntwrk/midnight-js-types` | `MidnightProviders` and the provider interfaces implemented in `lib/midnight/providers.ts`. |
| `@midnight-ntwrk/midnight-js-network-id` | `setNetworkId` — scopes address and key encodings to the connected network. |
| `@midnight-ntwrk/midnight-js-indexer-public-data-provider` | Reads ledger state and watches transactions over the indexer's GraphQL API. |
| `@midnight-ntwrk/midnight-js-http-client-proof-provider` | Talks to the local proof server. |
| `@midnight-ntwrk/midnight-js-level-private-state-provider` | Encrypted IndexedDB store for witness/private state. |
| `@midnight-ntwrk/midnight-js-fetch-zk-config-provider` | Fetches `compactc`'s ZKIR and proving/verifier keys over HTTP. |
| `@midnight-ntwrk/midnight-js-protocol` | Ledger and Compact runtime types (`Transaction`, `ContractState`, …). |
| `@midnight-ntwrk/midnight-js-utils` | `toHex`/`fromHex` for the wallet transaction boundary. |
| `@midnight-ntwrk/compact-runtime` | Compact execution runtime the compiled contract binds to. |

> **On `@midnight-ntwrk/midnight-js-network-provider`:** that package name is not
> published to npm (`npm view` returns 404). Its two responsibilities are covered
> by `@midnight-ntwrk/midnight-js-network-id` (network selection) and
> `@midnight-ntwrk/midnight-js-indexer-public-data-provider` (network data access),
> both of which are declared and used above.

## Source map

```
lib/midnight/
  config.ts       env-driven configuration; isLiveModeConfigured()
  errors.ts       MidnightError + the codes the UI branches on
  connector.ts    window.midnight → WalletSession (v4 and legacy connector shapes)
  providers.ts    WalletSession → MidnightProviders (the six providers)
  contract.ts     findDeployedContract + callTx.registerCredential/verifyCredential
  hash.ts         SHA-256 helpers; canonical credential preimage
  simulator.ts    offline stand-in, used only when a prerequisite is missing
  index.ts        runRegisterCredential / runVerifyCredential — what the UI calls
```

## Wallet connect / disconnect

`connectWallet()` in `lib/midnight/connector.ts` enumerates `window.midnight`,
prefers Lace (`mnLace` / `io.lace`), and normalises two API generations:

- **4.x** — `connect(networkId)` → `ConnectedAPI`; addresses from
  `getShieldedAddresses()`, endpoints from `getConfiguration()`, and
  `hintUsage([...])` up front so the wallet asks for every permission in one prompt.
- **Lace beta** — `enable()` → wallet API; addresses from `state()`, endpoints
  from `serviceUriConfig()`.

The connected network is compared against `NEXT_PUBLIC_MIDNIGHT_NETWORK_ID` and a
mismatch is refused rather than silently accepted.

**Disconnect** is real but bounded by the spec: the DApp Connector has no
`disconnect` method — authorisation is granted by the wallet to the origin, and
only the user can revoke it in the extension. `disconnect()` in
`lib/wallet-provider.tsx` therefore drops everything the dApp holds — the
`ConnectedAPI` handle, the memoised providers, the cached contract handle and the
persisted wallet key — then reports whether the wallet still authorises the origin
so the user knows to revoke it there if they want to. Nothing further is sent to
the wallet, and a reload starts disconnected.

## Circuit call path

`app/register/page.tsx` and `app/verify/page.tsx` call
`runRegisterCredential` / `runVerifyCredential`. Both end up in
`lib/midnight/contract.ts`:

```
callTx.registerCredential(credentialHash, issuer, timestamp)
  1. compiled contract executes the circuit locally
  2. proofProvider proves it on http://127.0.0.1:6300  ← your machine
  3. walletProvider.balanceTx  → Lace pays fees and balances
  4. midnightProvider.submitTx → Lace relays the sealed transaction
  5. publicDataProvider watches the indexer until it is finalized
```

Proof generation is local by construction: the prover receives the private
witness, so the proof server has to be one the user runs. `config.ts` defaults it
to `127.0.0.1:6300` and never to a hosted endpoint.

## Prerequisites for a live call

| Requirement | How to satisfy it | Failure code |
|---|---|---|
| Midnight wallet | Install Lace with the Midnight extension | `NO_WALLET` |
| Matching network | Wallet on `NEXT_PUBLIC_MIDNIGHT_NETWORK_ID` | `NETWORK_MISMATCH` |
| Compiled artifacts | `npm run compile:managed` with `compactc` installed | `NO_ZK_ARTIFACTS` |
| Proof server | `npm run proof-server` | `NO_PROOF_SERVER` |
| Deployed contract | `npm run deploy:preview`, then set `NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS` | `NO_CONTRACT_ADDRESS` |

## Simulation fallback

When a prerequisite is missing, `lib/midnight/index.ts` falls back to
`simulator.ts` and returns `mode: 'simulated'` plus the reason. Every surface that
renders a result also renders `<ExecutionModeBadge />`, which reads
**"Simulated — not on-chain"** with the reason underneath. A simulated transaction
hash is labelled *Placeholder Transaction Hash*.

Two deliberate exceptions to the fallback: a user declining a wallet prompt
(`USER_REJECTED`) surfaces as an error rather than a simulated success, and the
landing-page walkthrough is always labelled an illustration.

`tests/midnight-integration.test.ts` fails the build if the SDK stops being
imported, if a page reverts to a mock, or if the mode tagging is removed.
