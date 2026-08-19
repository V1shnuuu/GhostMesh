'use client';

/**
 * Assembles the six providers Midnight.js needs to build, prove, balance and
 * submit a contract transaction:
 *
 *   publicDataProvider   → indexer GraphQL (ledger state + tx watching)
 *   zkConfigProvider     → the `compactc` output (zkir + prover/verifier keys)
 *   proofProvider        → the *local* proof server; proofs never leave the device
 *   privateStateProvider → encrypted IndexedDB holding witness data
 *   walletProvider       → Lace balances and pays fees for the transaction
 *   midnightProvider     → Lace relays the sealed transaction to the network
 *
 * The Midnight runtime packages carry WebAssembly and touch IndexedDB, so they
 * are imported dynamically from inside the async factory. That keeps them out of
 * the server render and out of the initial JS payload — they load the first time
 * the user actually runs a circuit.
 */

import type { MidnightProviders } from '@midnight-ntwrk/midnight-js-types';

import { PRIVATE_STATE_ID, ZK_CONFIG_BASE_URL } from './config';
import type { WalletSession } from './connector';
import { MidnightError } from './errors';

export type CredentialRegistryProviders = MidnightProviders<string, string, unknown>;

let cache: { address: string; providers: CredentialRegistryProviders } | null = null;

/**
 * Builds (and memoises per wallet address) the provider set for the session.
 *
 * @throws MidnightError NO_PROOF_SERVER when the local prover is unreachable.
 */
export async function buildProviders(
  session: WalletSession
): Promise<CredentialRegistryProviders> {
  if (cache?.address === session.address) return cache.providers;

  const [
    { indexerPublicDataProvider },
    { httpClientProofProvider },
    { levelPrivateStateProvider },
    { FetchZkConfigProvider },
    { setNetworkId },
    { toHex, fromHex },
    ledger,
  ] = await Promise.all([
    import('@midnight-ntwrk/midnight-js-indexer-public-data-provider'),
    import('@midnight-ntwrk/midnight-js-http-client-proof-provider'),
    import('@midnight-ntwrk/midnight-js-level-private-state-provider'),
    import('@midnight-ntwrk/midnight-js-fetch-zk-config-provider'),
    import('@midnight-ntwrk/midnight-js-network-id'),
    import('@midnight-ntwrk/midnight-js-utils'),
    import('@midnight-ntwrk/midnight-js-protocol/ledger'),
  ]);

  // Address and key encodings are network-scoped; every provider below reads this.
  setNetworkId(session.networkId);

  await assertProofServerReachable(session.serviceUris.proofServerUri);

  const zkConfigProvider = new FetchZkConfigProvider<string>(ZK_CONFIG_BASE_URL);

  const providers: CredentialRegistryProviders = {
    publicDataProvider: indexerPublicDataProvider(
      session.serviceUris.indexerUri,
      session.serviceUris.indexerWsUri
    ),
    zkConfigProvider,
    proofProvider: httpClientProofProvider(session.serviceUris.proofServerUri, zkConfigProvider),
    privateStateProvider: levelPrivateStateProvider<string, unknown>({
      accountId: session.address,
      privateStoragePasswordProvider: () => derivePrivateStatePassword(session),
    }),

    walletProvider: {
      getCoinPublicKey: () => session.coinPublicKey,
      getEncryptionPublicKey: () => session.encryptionPublicKey,
      async balanceTx(tx) {
        const balanced = await session.balanceTx(toHex(tx.serialize()));
        return ledger.Transaction.deserialize(
          'signature',
          'proof',
          'binding',
          fromHex(balanced)
        );
      },
    },

    midnightProvider: {
      async submitTx(tx) {
        const reported = await session.submitTx(toHex(tx.serialize()));
        // v4 wallets resolve `submitTransaction` to void, so fall back to the
        // transaction's own identifier for watching.
        return reported ?? tx.identifiers()[0];
      },
    },
  };

  cache = { address: session.address, providers };
  return providers;
}

/** Drops memoised providers. Call on disconnect so nothing survives the session. */
export function clearProviders(): void {
  cache = null;
}

/**
 * The proof server holds the private witness while proving, so it has to be one
 * the user runs. A missing one is by far the most common local-setup failure —
 * check it early and say so plainly.
 */
async function assertProofServerReachable(url: string): Promise<void> {
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) return;
  } catch {
    // fall through to the shared error below
  }
  throw new MidnightError(
    'NO_PROOF_SERVER',
    `No proof server at ${url}. Start one with:\n` +
      '  docker run -p 6300:6300 midnightnetwork/proof-server -- \\\n' +
      '    "midnight-proof-server --network testnet"'
  );
}

/* ------------------------------------------------------------------------- *
 * Private-state encryption key
 * ------------------------------------------------------------------------- */

const PASSWORD_STORAGE_KEY = 'ciphernet.private-state-key';

/** Character classes interleaved so the derived password always passes the SDK policy. */
const ALPHABETS = [
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  'abcdefghijkmnpqrstuvwxyz',
  '23456789',
  '!@#$%^&*?+=',
];

/**
 * Derives the password protecting the IndexedDB private-state store.
 *
 * Preferred source is a wallet signature over a fixed domain string: only the
 * wallet's secret key can produce it, and it is stable across sessions without
 * ever being stored. Wallets on the older connector API cannot sign arbitrary
 * data, so those fall back to a random key persisted in `localStorage` — which
 * protects against casual inspection of IndexedDB but not against an attacker
 * who already has read access to the origin's storage.
 */
async function derivePrivateStatePassword(session: WalletSession): Promise<string> {
  const seed = (await walletDerivedSeed(session)) ?? persistedRandomSeed(session.address);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
  const bytes = new Uint8Array(digest);

  let password = '';
  for (let i = 0; i < 24; i += 1) {
    const alphabet = ALPHABETS[i % ALPHABETS.length];
    password += alphabet[bytes[i] % alphabet.length];
  }
  return password;
}

async function walletDerivedSeed(session: WalletSession): Promise<string | null> {
  if (!session.signData) return null;
  try {
    const signature = await session.signData(
      `ciphernet:private-state:${PRIVATE_STATE_ID}:${session.address}`
    );
    return signature;
  } catch {
    return null;
  }
}

function persistedRandomSeed(address: string): string {
  const key = `${PASSWORD_STORAGE_KEY}:${address}`;
  const existing = localStorage.getItem(key);
  if (existing) return existing;

  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  localStorage.setItem(key, fresh);
  return fresh;
}
