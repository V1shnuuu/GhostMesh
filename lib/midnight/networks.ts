/**
 * Midnight network endpoints.
 *
 * These values match the official `create-mn-app` scaffolder (v0.5.1), which is
 * the authority on what each network's services are. Two details matter and are
 * easy to get wrong:
 *
 *   - Network ids are **lowercase** (`preprod`, not `Preprod`). The wallet
 *     reports the lowercase form, and the connect flow compares them literally,
 *     so a capitalised value fails with NETWORK_MISMATCH.
 *   - The indexer path is `/api/v4/graphql`. Earlier revisions of this file
 *     pointed at `/api/v1/` on a `testnet.` host, which no longer resolves.
 *
 * Shared deliberately between the browser (`./config`) and the Node deploy
 * script, so the frontend and the deployment can never disagree about which
 * chain they are talking to.
 */

export type NetworkId = 'undeployed' | 'preview' | 'preprod';

export const NETWORK_IDS: readonly NetworkId[] = ['undeployed', 'preview', 'preprod'];

export interface NetworkConfig {
  readonly networkId: NetworkId;
  readonly indexer: string;
  readonly indexerWS: string;
  readonly node: string;
  /** Proving sees the private witness, so this is always a host the user runs. */
  readonly proofServer: string;
  readonly faucet: string | null;
}

export const NETWORK_CONFIGS: Record<NetworkId, NetworkConfig> = {
  undeployed: {
    networkId: 'undeployed',
    indexer: 'http://127.0.0.1:8088/api/v4/graphql',
    indexerWS: 'ws://127.0.0.1:8088/api/v4/graphql/ws',
    node: 'ws://127.0.0.1:9944',
    proofServer: 'http://127.0.0.1:6300',
    faucet: null,
  },
  preview: {
    networkId: 'preview',
    indexer: 'https://indexer.preview.midnight.network/api/v4/graphql',
    indexerWS: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
    node: 'https://rpc.preview.midnight.network',
    proofServer: 'http://127.0.0.1:6300',
    faucet: 'https://midnight-tmnight-preview.nethermind.dev',
  },
  preprod: {
    networkId: 'preprod',
    indexer: 'https://indexer.preprod.midnight.network/api/v4/graphql',
    indexerWS: 'wss://indexer.preprod.midnight.network/api/v4/graphql/ws',
    node: 'https://rpc.preprod.midnight.network',
    proofServer: 'http://127.0.0.1:6300',
    faucet: 'https://midnight-tmnight-preprod.nethermind.dev',
  },
};

export function isNetworkId(value: unknown): value is NetworkId {
  return typeof value === 'string' && (NETWORK_IDS as readonly string[]).includes(value);
}

/**
 * Normalises whatever is configured into a known network id.
 *
 * Accepts the capitalised spellings people naturally write ("Preprod",
 * "TestNet") rather than failing on them, because the cost of guessing wrong
 * here is a confusing NETWORK_MISMATCH at connect time.
 */
export function normalizeNetworkId(value: string | undefined, fallback: NetworkId = 'preprod'): NetworkId {
  if (!value) return fallback;
  const lower = value.trim().toLowerCase();
  if (isNetworkId(lower)) return lower;
  // "testnet" was the pre-Preprod name for the public test network.
  if (lower === 'testnet') return 'preprod';
  return fallback;
}
