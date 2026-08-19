'use client';

/**
 * Lace / Midnight wallet integration via the official DApp Connector API.
 *
 * Wallets inject one or more connector instances under `window.midnight`. Two
 * generations of that API are in the wild and CipherNet supports both:
 *
 *  - v4+ (`@midnight-ntwrk/dapp-connector-api` 4.x): `connect(networkId)` returns
 *    a `ConnectedAPI` with `getShieldedAddresses`, `balanceUnsealedTransaction`,
 *    `submitTransaction`, `getConfiguration`, `getConnectionStatus`.
 *  - the earlier Lace beta shape: `enable()` returns a wallet API with `state()`,
 *    `balanceAndProveTransaction()` and `submitTransaction()`, with endpoints
 *    coming from `serviceUriConfig()`.
 *
 * Both are normalised into the {@link WalletSession} used by `./providers`.
 */

import {
  ErrorCodes,
  type ConnectedAPI,
  type Configuration,
  type InitialAPI,
} from '@midnight-ntwrk/dapp-connector-api';

import { NETWORK_ID, FALLBACK_INDEXER_URI, FALLBACK_INDEXER_WS_URI, FALLBACK_PROOF_SERVER_URI } from './config';
import { MidnightError, isDAppConnectorError } from './errors';

/** Endpoints the dApp needs, resolved from the wallet where possible. */
export interface ServiceUris {
  readonly indexerUri: string;
  readonly indexerWsUri: string;
  readonly proofServerUri: string;
  readonly substrateNodeUri: string | null;
}

/** A wallet the user can pick from the connect dialog. */
export interface DetectedWallet {
  /** Key under `window.midnight` — also used as the reconnect handle. */
  readonly key: string;
  readonly name: string;
  readonly icon: string | null;
  readonly apiVersion: string;
  /** Reverse-DNS wallet id; absent on the older connector generation. */
  readonly rdns: string | null;
}

/**
 * A live, normalised wallet connection. Transaction payloads cross this boundary
 * as hex strings because that is what the connector API speaks; `./providers`
 * handles (de)serialisation against the ledger types.
 */
export interface WalletSession {
  readonly wallet: DetectedWallet;
  readonly networkId: string;
  readonly address: string;
  readonly coinPublicKey: string;
  readonly encryptionPublicKey: string;
  readonly serviceUris: ServiceUris;
  /** Hands an unsealed transaction to the wallet for fee payment and balancing. */
  balanceTx(serializedTxHex: string): Promise<string>;
  /** Relays a balanced, sealed transaction. Returns a tx id when the wallet reports one. */
  submitTx(serializedTxHex: string): Promise<string | null>;
  /** Formatted native-token balance for display, or `null` if the wallet withholds it. */
  readBalance(): Promise<string | null>;
  /** Re-checks the connection; the wallet can drop it at any time. */
  isStillConnected(): Promise<boolean>;
  /**
   * Signs an arbitrary string with the wallet's unshielded key. Only available on
   * the 4.x connector; `./providers` uses it to derive the private-state
   * encryption key without ever storing a secret.
   */
  signData?(data: string): Promise<string>;
}

/* ------------------------------------------------------------------------- *
 * Legacy (pre-4.x) connector shape
 * ------------------------------------------------------------------------- */

interface LegacyServiceUriConfig {
  indexerUri: string;
  indexerWsUri: string;
  proverServerUri: string;
  substrateNodeUri: string;
}

interface LegacyWalletApi {
  state(): Promise<{
    address: string;
    coinPublicKey: string;
    encryptionPublicKey?: string;
    balances?: Record<string, bigint | string>;
  }>;
  balanceAndProveTransaction?(tx: string): Promise<string>;
  balanceTransaction?(tx: string): Promise<string>;
  submitTransaction(tx: string): Promise<string>;
}

interface LegacyInitialApi {
  name: string;
  apiVersion: string;
  icon?: string;
  enable(): Promise<LegacyWalletApi>;
  isEnabled(): Promise<boolean>;
  serviceUriConfig(): Promise<LegacyServiceUriConfig>;
}

type AnyInjectedApi = InitialAPI | LegacyInitialApi;

function isModernApi(api: AnyInjectedApi): api is InitialAPI {
  return typeof (api as InitialAPI).connect === 'function';
}

function isLegacyApi(api: AnyInjectedApi): api is LegacyInitialApi {
  return typeof (api as LegacyInitialApi).enable === 'function';
}

/* ------------------------------------------------------------------------- *
 * Detection
 * ------------------------------------------------------------------------- */

function injected(): Record<string, AnyInjectedApi> {
  if (typeof window === 'undefined') return {};
  return (window.midnight ?? {}) as unknown as Record<string, AnyInjectedApi>;
}

/**
 * Lists every Midnight wallet currently injected into the page.
 *
 * Wallets can inject late, so callers that run on mount should retry — see
 * {@link waitForWallets}.
 */
export function detectWallets(): DetectedWallet[] {
  return Object.entries(injected())
    .filter(([, api]) => isModernApi(api) || isLegacyApi(api))
    .map(([key, api]) => ({
      key,
      name: api.name ?? key,
      icon: 'icon' in api && typeof api.icon === 'string' ? api.icon : null,
      apiVersion: api.apiVersion ?? 'unknown',
      rdns: 'rdns' in api && typeof api.rdns === 'string' ? api.rdns : null,
    }));
}

/** Polls for wallet injection, which browser extensions do asynchronously. */
export async function waitForWallets(timeoutMs = 3000): Promise<DetectedWallet[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = detectWallets();
    if (found.length > 0 || Date.now() > deadline) return found;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

/** Lace injects under `mnLace`; otherwise take whatever single wallet is present. */
export function preferredWalletKey(wallets: DetectedWallet[]): string | null {
  if (wallets.length === 0) return null;
  const lace = wallets.find(
    (w) => w.key === 'mnLace' || w.rdns === 'io.lace' || /lace/i.test(w.name)
  );
  return (lace ?? wallets[0]).key;
}

/* ------------------------------------------------------------------------- *
 * Connect
 * ------------------------------------------------------------------------- */

function toMidnightError(error: unknown): MidnightError {
  if (isDAppConnectorError(error)) {
    if (error.code === ErrorCodes.Rejected || error.code === ErrorCodes.PermissionRejected) {
      return new MidnightError('USER_REJECTED', 'The wallet request was declined.', { cause: error });
    }
    if (error.code === ErrorCodes.Disconnected) {
      return new MidnightError('NO_WALLET', 'The wallet connection was lost.', { cause: error });
    }
    return new MidnightError('CIRCUIT_FAILED', error.reason || error.message, { cause: error });
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/reject|denied|cancel/i.test(message)) {
    return new MidnightError('USER_REJECTED', 'The wallet request was declined.', { cause: error });
  }
  return new MidnightError('CIRCUIT_FAILED', message, { cause: error });
}

function resolveUris(config: Partial<Configuration & LegacyServiceUriConfig>): ServiceUris {
  const proofServerUri =
    config.proverServerUri ?? FALLBACK_PROOF_SERVER_URI;
  const indexerUri = config.indexerUri ?? FALLBACK_INDEXER_URI;
  const indexerWsUri = config.indexerWsUri ?? FALLBACK_INDEXER_WS_URI;

  if (!indexerUri || !indexerWsUri) {
    throw new MidnightError(
      'NETWORK_MISMATCH',
      'The wallet did not report an indexer endpoint and no fallback is configured. ' +
        'Set NEXT_PUBLIC_MIDNIGHT_INDEXER_URI and NEXT_PUBLIC_MIDNIGHT_INDEXER_WS_URI.'
    );
  }

  return {
    indexerUri,
    indexerWsUri,
    proofServerUri,
    substrateNodeUri: config.substrateNodeUri ?? null,
  };
}

async function connectModern(wallet: DetectedWallet, api: InitialAPI): Promise<WalletSession> {
  const connected: ConnectedAPI = await api.connect(NETWORK_ID);

  // Asking up front lets the wallet collect every permission in one prompt
  // instead of interrupting the user again mid-transaction.
  await connected
    .hintUsage([
      'getShieldedAddresses',
      'getUnshieldedBalances',
      'balanceUnsealedTransaction',
      'submitTransaction',
      'getConfiguration',
      'signData',
    ])
    .catch(() => undefined);

  const [addresses, configuration] = await Promise.all([
    connected.getShieldedAddresses(),
    connected.getConfiguration(),
  ]);

  if (configuration.networkId !== NETWORK_ID) {
    throw new MidnightError(
      'NETWORK_MISMATCH',
      `Wallet is on "${configuration.networkId}" but CipherNet expects "${NETWORK_ID}".`
    );
  }

  return {
    wallet,
    networkId: configuration.networkId,
    address: addresses.shieldedAddress,
    coinPublicKey: addresses.shieldedCoinPublicKey,
    encryptionPublicKey: addresses.shieldedEncryptionPublicKey,
    serviceUris: resolveUris(configuration),
    async balanceTx(serializedTxHex) {
      const { tx } = await connected.balanceUnsealedTransaction(serializedTxHex);
      return tx;
    },
    async submitTx(serializedTxHex) {
      // v4 `submitTransaction` resolves to void; the caller derives the id from
      // the transaction itself.
      await connected.submitTransaction(serializedTxHex);
      return null;
    },
    async readBalance() {
      try {
        const balances = await connected.getUnshieldedBalances();
        const total = Object.values(balances).reduce((sum, value) => sum + value, 0n);
        return formatNight(total);
      } catch {
        return null;
      }
    },
    async isStillConnected() {
      try {
        const status = await connected.getConnectionStatus();
        return status.status === 'connected';
      } catch {
        return false;
      }
    },
    async signData(data) {
      const { signature } = await connected.signData(data, {
        encoding: 'text',
        keyType: 'unshielded',
      });
      return signature;
    },
  };
}

async function connectLegacy(wallet: DetectedWallet, api: LegacyInitialApi): Promise<WalletSession> {
  const walletApi = await api.enable();
  const [state, uris] = await Promise.all([walletApi.state(), api.serviceUriConfig()]);

  return {
    wallet,
    networkId: NETWORK_ID,
    address: state.address,
    coinPublicKey: state.coinPublicKey,
    encryptionPublicKey: state.encryptionPublicKey ?? state.coinPublicKey,
    serviceUris: resolveUris(uris),
    async balanceTx(serializedTxHex) {
      const balance = walletApi.balanceAndProveTransaction ?? walletApi.balanceTransaction;
      if (!balance) {
        throw new MidnightError(
          'CIRCUIT_FAILED',
          'This wallet version cannot balance contract transactions.'
        );
      }
      return balance.call(walletApi, serializedTxHex);
    },
    submitTx: (serializedTxHex) => walletApi.submitTransaction(serializedTxHex),
    async readBalance() {
      const balances = state.balances;
      if (!balances) return null;
      const total = Object.values(balances).reduce<bigint>(
        (sum, value) => sum + BigInt(value),
        0n
      );
      return formatNight(total);
    },
    isStillConnected: () => api.isEnabled().catch(() => false),
  };
}

/**
 * Opens a wallet connection, prompting the user for authorisation.
 *
 * @param walletKey Key under `window.midnight`. Defaults to Lace when present.
 */
export async function connectWallet(walletKey?: string): Promise<WalletSession> {
  const wallets = await waitForWallets();
  const key = walletKey ?? preferredWalletKey(wallets);

  if (!key) {
    throw new MidnightError(
      'NO_WALLET',
      'No Midnight wallet detected. Install the Lace wallet with the Midnight extension enabled.'
    );
  }

  const wallet = wallets.find((w) => w.key === key);
  const api = injected()[key];
  if (!wallet || !api) {
    throw new MidnightError('NO_WALLET', `Wallet "${key}" is not available in this browser.`);
  }

  try {
    if (isModernApi(api)) return await connectModern(wallet, api);
    if (isLegacyApi(api)) return await connectLegacy(wallet, api);
  } catch (error) {
    if (error instanceof MidnightError) throw error;
    throw toMidnightError(error);
  }

  throw new MidnightError('NO_WALLET', `Wallet "${key}" does not expose a usable connector API.`);
}

/**
 * Ends the session.
 *
 * The DApp Connector spec has no `disconnect` — authorisation is granted by the
 * wallet to the origin and only the user can revoke it from the extension. What a
 * dApp *can* do is drop everything it holds: the connected API handle, the derived
 * providers, and the persisted "was connected" marker, so nothing further is sent
 * to the wallet and the next visit starts disconnected. That is what this does.
 *
 * @returns The wallet's own view of the connection afterwards, for display.
 */
export async function disconnectWallet(session: WalletSession | null): Promise<{
  walletStillAuthorized: boolean;
}> {
  if (!session) return { walletStillAuthorized: false };
  const walletStillAuthorized = await session.isStillConnected().catch(() => false);
  return { walletStillAuthorized };
}

/**
 * Reconnects without prompting, when the wallet still considers this origin
 * authorised. Returns `null` when a fresh user gesture is required.
 */
export async function restoreSession(walletKey: string): Promise<WalletSession | null> {
  const api = injected()[walletKey];
  if (!api) return null;

  try {
    if (isLegacyApi(api) && !isModernApi(api)) {
      const enabled = await api.isEnabled();
      if (!enabled) return null;
    }
    return await connectWallet(walletKey);
  } catch {
    return null;
  }
}

/** NIGHT has 6 decimal places on the current networks. */
function formatNight(atomic: bigint): string {
  const DECIMALS = 1_000_000n;
  const whole = atomic / DECIMALS;
  const frac = (atomic % DECIMALS).toString().padStart(6, '0').slice(0, 4);
  return `${whole}.${frac} NIGHT`;
}
