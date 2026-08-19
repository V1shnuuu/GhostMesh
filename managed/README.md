# Managed Artifacts

Output of `npm run compile:managed`.

## What is committed here

- `CredentialRegistry.manifest.json` — contract name, SHA-256 of the Compact
  source, and `artifactStatus`.
- `CredentialRegistry.sourcehash` — the same hash, for quick diffing.

`artifactStatus` is the honest signal for what the rest of this directory holds:

| Value           | Meaning                                                                     |
|-----------------|-----------------------------------------------------------------------------|
| `source-only`   | `compactc` was not available. No circuits, keys or ZKIR exist.               |
| `compiled`      | `compactc` ran. `CredentialRegistry/` holds the real compiler output.        |

## What is not committed

`CredentialRegistry/` (the compiler output: `contract/`, `keys/`, `zkir/`) and its
published copy under `public/midnight/` are build products. They are large, network
specific, and regenerated from source, so they are gitignored.

## Producing real artifacts

1. Install the Compact toolchain — <https://docs.midnight.network/relnotes/compact>
2. `export COMPACT_HOME=/path/to/compact` (or put `compactc` on `PATH`)
3. `npm run compile:managed`

The script writes `managed/CredentialRegistry/` and copies `zkir/` and `keys/` to
`public/midnight/CredentialRegistry/`, which is where the browser's
`FetchZkConfigProvider` fetches them from at proving time.
