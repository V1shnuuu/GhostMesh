'use client';

/**
 * Circuit calls against the deployed `CredentialRegistry` contract.
 *
 * This is the real path: `findDeployedContract` from `@midnight-ntwrk/midnight-js-contracts`
 * binds the compiled Compact artifacts to an on-chain address, and `callTx.<circuit>()`
 * executes the circuit locally, proves it on the user's proof server, has Lace
 * balance and sign the result, and submits it.
 *
 * The compiled artifacts come from `compactc` (see `npm run compile:managed`).
 * They are large and network-specific, so they are loaded on demand rather than
 * bundled — {@link loadCompiledContract} explains what is expected where.
 */

import type { FinalizedCallTxData } from '@midnight-ntwrk/midnight-js-contracts';

import { CONTRACT_ADDRESS, PRIVATE_STATE_ID } from './config';
import type { WalletSession } from './connector';
import { MidnightError } from './errors';
import { buildProviders } from './providers';

/** Circuits exported by `contracts/CredentialRegistry.compact`. */
export type CircuitId = 'registerCredential' | 'verifyCredential' | 'isCredentialActive';

/** What the UI needs to report a completed on-chain call. */
export interface CircuitCallResult {
  readonly circuitId: CircuitId;
  readonly txHash: string;
  readonly txId: string;
  readonly blockHeight: number;
  readonly blockHash: string;
  /** Return value of the circuit; `undefined` for circuits returning `[]`. */
  readonly returnValue: unknown;
  readonly elapsedMs: number;
}

/**
 * Loads the `compactc` output for `CredentialRegistry`.
 *
 * `npm run compile:managed` writes the compiler's TypeScript/JS contract module to
 * `managed/CredentialRegistry/contract/index.cjs` and copies the ZK artifacts to
 * `public/midnight/CredentialRegistry/{zkir,keys}` so the browser can fetch them.
 * The module is resolved through a variable specifier so that a checkout without
 * compiled artifacts still builds — a missing module surfaces as `NO_ZK_ARTIFACTS`.
 */
async function loadCompiledContract(): Promise<unknown> {
  const specifier = process.env.NEXT_PUBLIC_MIDNIGHT_CONTRACT_MODULE ?? '@ciphernet/credential-registry';
  try {
    const artifacts = (await import(/* webpackIgnore: true */ specifier)) as Record<string, unknown>;
    const compiled = artifacts.CredentialRegistry ?? artifacts.contract ?? artifacts.default;
    if (!compiled) {
      throw new Error(`"${specifier}" does not export a compiled contract.`);
    }
    return compiled;
  } catch (cause) {
    throw new MidnightError(
      'NO_ZK_ARTIFACTS',
      'Compiled Compact artifacts are not available in this build. Run `npm run compile:managed` ' +
        'with the Midnight Compact toolchain installed (compactc) to generate them.',
      { cause }
    );
  }
}

interface FoundRegistry {
  callTx: Record<CircuitId, (...args: unknown[]) => Promise<FinalizedCallTxData<never, never>>>;
}

let found: { address: string; contract: FoundRegistry } | null = null;

async function findRegistry(session: WalletSession): Promise<FoundRegistry> {
  if (!CONTRACT_ADDRESS) {
    throw new MidnightError(
      'NO_CONTRACT_ADDRESS',
      'NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS is not set, so there is no deployed ' +
        'CredentialRegistry to call. Deploy with `npm run deploy:preview` first.'
    );
  }
  if (found?.address === CONTRACT_ADDRESS) return found.contract;

  const [{ findDeployedContract }, providers, compiledContract] = await Promise.all([
    import('@midnight-ntwrk/midnight-js-contracts'),
    buildProviders(session),
    loadCompiledContract(),
  ]);

  // Casts are confined to this call: the compiled contract's precise generic type
  // only exists once `compactc` has run, which is after typechecking.
  const contract = (await findDeployedContract(
    providers as never,
    {
      compiledContract,
      contractAddress: CONTRACT_ADDRESS,
      privateStateId: PRIVATE_STATE_ID,
    } as never
  )) as unknown as FoundRegistry;

  found = { address: CONTRACT_ADDRESS, contract };
  return contract;
}

/** Forgets the cached contract handle. Call on disconnect. */
export function clearContract(): void {
  found = null;
}

async function call(
  session: WalletSession,
  circuitId: CircuitId,
  args: unknown[]
): Promise<CircuitCallResult> {
  const registry = await findRegistry(session);
  const startedAt = performance.now();

  let finalized;
  try {
    finalized = await registry.callTx[circuitId](...args);
  } catch (cause) {
    if (cause instanceof MidnightError) throw cause;
    throw new MidnightError(
      'CIRCUIT_FAILED',
      `${circuitId}() failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause }
    );
  }

  const receipt = finalized.public as unknown as {
    txHash: string;
    txId: string;
    blockHeight: number;
    blockHash: string;
    status: string;
  };

  return {
    circuitId,
    txHash: receipt.txHash,
    txId: receipt.txId,
    blockHeight: receipt.blockHeight,
    blockHash: receipt.blockHash,
    returnValue: (finalized as unknown as { private?: { result?: unknown } }).private?.result,
    elapsedMs: performance.now() - startedAt,
  };
}

/**
 * Registers a credential hash on the ledger.
 *
 * Only the three arguments below reach the chain. The credential document, the
 * owner's PII and the owner secret stay in the local witness — this is the
 * `disclose(...)` boundary in `contracts/CredentialRegistry.compact`.
 *
 * @param credentialHash 32-byte SHA-256 digest of the credential.
 * @param issuer 32-byte digest identifying the issuing organisation.
 * @param timestamp Issuance time, seconds since the epoch.
 */
export function registerCredential(
  session: WalletSession,
  credentialHash: Uint8Array,
  issuer: Uint8Array,
  timestamp: bigint
): Promise<CircuitCallResult> {
  return call(session, 'registerCredential', [credentialHash, issuer, timestamp]);
}

/**
 * Proves a credential is registered, active, and matches the issuer/timestamp —
 * without disclosing the credential itself. The circuit returns a `Boolean`; the
 * verifier sees only that.
 */
export function verifyCredential(
  session: WalletSession,
  credentialHash: Uint8Array,
  issuer: Uint8Array,
  timestamp: bigint
): Promise<CircuitCallResult> {
  return call(session, 'verifyCredential', [credentialHash, issuer, timestamp]);
}

/** Reads whether a registered credential is still active. */
export function isCredentialActive(
  session: WalletSession,
  credentialHash: Uint8Array
): Promise<CircuitCallResult> {
  return call(session, 'isCredentialActive', [credentialHash]);
}
