/**
 * Runtime configuration for the Midnight integration.
 *
 * Every value is read from `NEXT_PUBLIC_*` environment variables so the browser
 * bundle can see them. When a value is absent the app degrades to the clearly
 * labelled simulator in `./simulator` instead of pretending a live call happened.
 *
 * See `.env.example` for the full list and `docs/midnight-integration.md` for how
 * to obtain each value.
 */

import { NETWORK_CONFIGS, normalizeNetworkId, type NetworkId } from './networks';

/** Named Midnight network the dApp asks the wallet to connect to. */
export const NETWORK_ID: NetworkId = normalizeNetworkId(
  process.env.NEXT_PUBLIC_MIDNIGHT_NETWORK_ID
);

const NETWORK = NETWORK_CONFIGS[NETWORK_ID];

/** Address of the deployed `CredentialRegistry` contract, or `null` when not deployed. */
export const CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS || null;

/**
 * Indexer GraphQL endpoints. These are only fallbacks — a connected wallet reports
 * its own preferred endpoints via `getConfiguration()`/`serviceUriConfig()` and
 * those always win, because the user may have privacy reasons for their choice.
 */
export const FALLBACK_INDEXER_URI =
  process.env.NEXT_PUBLIC_MIDNIGHT_INDEXER_URI || NETWORK.indexer;
export const FALLBACK_INDEXER_WS_URI =
  process.env.NEXT_PUBLIC_MIDNIGHT_INDEXER_WS_URI || NETWORK.indexerWS;

/**
 * Local proof server. Proof generation is intentionally *not* a hosted service:
 * the prover sees the private witness, so it has to run on hardware the user
 * controls. The default is the standard localhost port used by
 * `midnightnetwork/proof-server`.
 */
export const FALLBACK_PROOF_SERVER_URI =
  process.env.NEXT_PUBLIC_MIDNIGHT_PROOF_SERVER_URI || NETWORK.proofServer;

/** Faucet for this network, shown in the UI when a wallet has no tNIGHT. */
export const FAUCET_URL = NETWORK.faucet;

/**
 * Base URL serving the `compact compile` output (`zkir/`, `keys/`). Defaults to
 * the artifacts published under `public/midnight/` by `npm run compile:managed`.
 */
export const ZK_CONFIG_BASE_URL =
  process.env.NEXT_PUBLIC_MIDNIGHT_ZK_CONFIG_BASE_URL || '/midnight/CredentialRegistry';

/** Private-state key under which this dApp stores its witness data. */
export const PRIVATE_STATE_ID = 'ciphernet-credential-registry';

/** Human-readable label for the network, used in the UI. */
export const NETWORK_LABEL = `Midnight ${NETWORK_ID}`;

/**
 * True when enough is configured for a live circuit call to even be attempted.
 * A missing contract address is the usual reason this is false.
 */
export function isLiveModeConfigured(): boolean {
  return CONTRACT_ADDRESS !== null;
}
