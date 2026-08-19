# Deployment Notes

## Local checklist

1. `npm install`
2. `cp .env.example .env.local`
3. `npm run compile:managed` — writes the manifest, and the real circuits/keys when
   `compactc` is available. Without the compiler it records
   `artifactStatus: "source-only"` and produces no artifacts.
4. `npm run lint && npm run typecheck && npm test && npm run build`

## Simulation mode (default)

With `NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS` empty the app still runs end to end,
but every result is tagged `mode: 'simulated'` and rendered with a
*"Simulated — not on-chain"* badge. This is the state the hosted demo is in.

## Going live

1. **Compile.** Install the [Compact toolchain](https://docs.midnight.network/relnotes/compact),
   set `COMPACT_HOME`, run `npm run compile:managed`. The script copies `zkir/`
   and `keys/` to `public/midnight/CredentialRegistry/` so the browser's
   `FetchZkConfigProvider` can fetch them.
2. **Start a proof server.** `npm run proof-server`. Proving reads the private
   witness, so this must run on hardware the user controls — never point
   `NEXT_PUBLIC_MIDNIGHT_PROOF_SERVER_URI` at a shared host.
3. **Deploy the contract.** `npm run deploy:preview` runs the preflight (artifacts,
   proof server, deployer seed, indexer) and prints the Midnight CLI command. It
   does not print an address it did not obtain.
4. **Configure the frontend.** Put the deployed address in
   `NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS` and the network in
   `NEXT_PUBLIC_MIDNIGHT_NETWORK_ID`.
5. **Verify.** Connect Lace on the matching network and register a credential. The
   badge switches from *Simulated* to *On-chain* and the transaction hash becomes
   a real one.

## Environment variables

See [`.env.example`](../.env.example) for the full annotated list. The browser
needs the `NEXT_PUBLIC_*` set; the deployment scripts read the unprefixed ones.

Note that a connected wallet reports its own preferred indexer and proof-server
endpoints, and those take precedence over the configured fallbacks — the user may
have privacy reasons for their choice.

## Evidence to capture for a submission

- `npm run compile:managed` output showing `artifactStatus=compiled`.
- The deployment log with the contract address.
- A screenshot of a registration or verification carrying the **On-chain** badge.
