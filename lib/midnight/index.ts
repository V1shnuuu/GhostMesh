'use client';

/**
 * Public entry point for CipherNet's Midnight integration.
 *
 * Both flows try the real circuit first. If any prerequisite is missing — no
 * deployed contract, no compiled artifacts, no local proof server — they fall
 * back to `./simulator` and return `mode: 'simulated'` together with the reason.
 * Callers must surface that; see `components/execution-mode-badge.tsx`.
 */

import { NETWORK_LABEL, isLiveModeConfigured } from './config';
import type { WalletSession } from './connector';
import { clearContract, registerCredential, verifyCredential, type CircuitId } from './contract';
import { MidnightError, type MidnightErrorCode } from './errors';
import { credentialPreimage, sha256Bytes, toHex } from './hash';
import { clearProviders } from './providers';
import { simulateCircuit } from './simulator';

export type ExecutionMode = 'live' | 'simulated';

export interface CircuitOutcome {
  readonly mode: ExecutionMode;
  readonly circuitId: CircuitId;
  readonly txHash: string;
  readonly blockHeight: number;
  readonly elapsedMs: number;
  /** Circuit return value; `verifyCredential` returns a Boolean. */
  readonly returnValue: unknown;
  /** Populated only when `mode === 'simulated'`. */
  readonly fallbackReason: string | null;
  readonly fallbackCode: MidnightErrorCode | null;
}

export interface RegisterInput {
  readonly name: string;
  readonly issuer: string;
  readonly credentialId: string;
}

/** Hashes a credential the same way for the live and simulated paths. */
export async function deriveCredentialHashes(input: RegisterInput): Promise<{
  credentialHash: Uint8Array;
  credentialHashHex: string;
  issuerHash: Uint8Array;
  timestamp: bigint;
}> {
  const credentialHash = await sha256Bytes(credentialPreimage(input));
  const issuerHash = await sha256Bytes(input.issuer);
  return {
    credentialHash,
    credentialHashHex: toHex(credentialHash),
    issuerHash,
    timestamp: BigInt(Math.floor(Date.now() / 1000)),
  };
}

/**
 * A user-declined wallet prompt is a decision, not a misconfiguration — it is
 * re-thrown rather than silently downgraded to a simulated success.
 */
function isFallbackEligible(error: unknown): error is MidnightError {
  return error instanceof MidnightError && error.code !== 'USER_REJECTED';
}

async function runCircuit(
  circuitId: CircuitId,
  live: () => Promise<CircuitOutcome>,
  onProgress?: (step: string) => void
): Promise<CircuitOutcome> {
  if (isLiveModeConfigured()) {
    try {
      return await live();
    } catch (error) {
      if (!isFallbackEligible(error)) throw error;
      const simulated = await simulateCircuit(circuitId, onProgress);
      return { ...simulated, mode: 'simulated', fallbackReason: error.message, fallbackCode: error.code };
    }
  }

  const simulated = await simulateCircuit(circuitId, onProgress);
  return {
    ...simulated,
    mode: 'simulated',
    fallbackReason:
      'No contract address is configured for this deployment, so nothing was submitted to ' +
      `${NETWORK_LABEL}.`,
    fallbackCode: 'NO_CONTRACT_ADDRESS',
  };
}

/** Runs `registerCredential()` — live when possible, simulated otherwise. */
export function runRegisterCredential(
  session: WalletSession | null,
  hashes: { credentialHash: Uint8Array; issuerHash: Uint8Array; timestamp: bigint },
  onProgress?: (step: string) => void
): Promise<CircuitOutcome> {
  return runCircuit(
    'registerCredential',
    async () => {
      if (!session) throw new MidnightError('NO_WALLET', 'Connect a wallet to register on-chain.');
      onProgress?.('Building registerCredential() call…');
      onProgress?.('Proving locally on your proof server…');
      const result = await registerCredential(
        session,
        hashes.credentialHash,
        hashes.issuerHash,
        hashes.timestamp
      );
      onProgress?.(`Confirmed in block ${result.blockHeight}`);
      return { ...result, mode: 'live' as const, fallbackReason: null, fallbackCode: null };
    },
    onProgress
  );
}

/** Runs `verifyCredential()` — live when possible, simulated otherwise. */
export function runVerifyCredential(
  session: WalletSession | null,
  hashes: { credentialHash: Uint8Array; issuerHash: Uint8Array; timestamp: bigint },
  onProgress?: (step: string) => void
): Promise<CircuitOutcome> {
  return runCircuit(
    'verifyCredential',
    async () => {
      if (!session) throw new MidnightError('NO_WALLET', 'Connect a wallet to verify on-chain.');
      onProgress?.('Building verifyCredential() call…');
      onProgress?.('Proving locally — the credential never leaves this device…');
      const result = await verifyCredential(
        session,
        hashes.credentialHash,
        hashes.issuerHash,
        hashes.timestamp
      );
      onProgress?.(`Proof accepted in block ${result.blockHeight}`);
      return { ...result, mode: 'live' as const, fallbackReason: null, fallbackCode: null };
    },
    onProgress
  );
}

/** Releases every cached handle derived from a wallet session. */
export function resetMidnightSession(): void {
  clearProviders();
  clearContract();
}

export { sha256Hex, sha256Bytes, toHex, fromHex, credentialPreimage } from './hash';
export { MidnightError } from './errors';
export type { MidnightErrorCode } from './errors';
export type { CircuitId } from './contract';
export type { DetectedWallet, WalletSession } from './connector';
export {
  connectWallet,
  disconnectWallet,
  detectWallets,
  waitForWallets,
  restoreSession,
  preferredWalletKey,
} from './connector';
export { NETWORK_ID, NETWORK_LABEL, CONTRACT_ADDRESS, isLiveModeConfigured } from './config';
