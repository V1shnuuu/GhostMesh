# CipherNet Architecture

Four trust boundaries, ordered by how much they are allowed to see.

## 1. Browser — Next.js frontend

Registration and verification UX. This is also where the sensitive material lives
and stays: the credential document, owner PII and the owner secret are never sent
anywhere. `lib/midnight/hash.ts` reduces them to a 32-byte digest before anything
crosses a boundary.

## 2. Browser — Midnight.js integration (`lib/midnight/`)

Assembles the six providers Midnight.js needs and drives the circuit calls:

```
connector.ts   window.midnight  →  WalletSession       (DApp Connector API)
providers.ts   WalletSession    →  MidnightProviders   (six providers)
contract.ts    providers        →  callTx.<circuit>()  (findDeployedContract)
```

Runs entirely in the browser. It never has a server component, which is what makes
the "the proof is generated locally" claim structural rather than a promise.

## 3. Local — proof server

`midnightnetwork/proof-server` on `127.0.0.1:6300`. It receives the private
witness, so it has to be a process the user runs. `lib/midnight/config.ts` defaults
to loopback and `providers.ts` fails with `NO_PROOF_SERVER` rather than silently
falling back to a remote prover.

## 4. Network — Compact contract + indexer

`contracts/CredentialRegistry.compact` holds one `sealed ledger` map from
credential hash to `{ issuer, timestamp, status }`. The `disclose(...)` calls mark
the only three values that may reach it. The indexer is read-only public data.

## Supporting pieces

- `server/` — Express utilities for local development and health checks. Not on the
  credential path; it never sees credential data.
- `managed/` — `compactc` output plus a manifest recording the contract source hash
  and whether real artifacts exist (`artifactStatus`).
- `public/midnight/` — the ZKIR and proving/verifier keys the browser fetches at
  proving time.

## Why the split holds

The public ledger stays small and auditable — a hash, a digest, a timestamp, a
status. Everything that would identify a person stays on their device, and the only
component that ever sees the witness is one they run themselves.

See [`midnight-integration.md`](midnight-integration.md) for the call-by-call
detail.
