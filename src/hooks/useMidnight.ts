'use client';

/**
 * Midnight.js SDK hook — the single entry point the UI uses to reach the network.
 *
 * Wraps the wallet session held by `lib/wallet-provider.tsx` and the circuit
 * runners in `lib/midnight`, so components never touch the SDK directly. Wallet
 * state, connection errors and circuit execution all come from here.
 */

import { useCallback, useMemo, useState } from 'react';
import { useWallet } from '../../lib/wallet-provider';
import {
  CONTRACT_ADDRESS,
  NETWORK_LABEL,
  deriveCredentialHashes,
  runVerifyCredential,
  type CircuitOutcome,
  type DetectedWallet,
  type RegisterInput,
} from '../../lib/midnight';

/** Everything a component needs to render the connection and call a circuit. */
export interface UseMidnight {
  /* ---- wallet ---- */
  isConnected: boolean;
  isConnecting: boolean;
  /** Bech32m shielded address of the connected wallet, or `null`. */
  address: string | null;
  walletName: string | null;
  network: string;
  balance: string | null;
  /** Connection failure, already mapped to a human-readable cause. */
  walletError: string | null;
  /** Midnight wallets injected into this browser. */
  availableWallets: DetectedWallet[];
  connect: (walletKey?: string) => Promise<void>;
  disconnect: () => Promise<void>;

  /* ---- contract ---- */
  contractAddress: string | null;
  /** True when a deployed contract is configured, so calls go on-chain. */
  liveMode: boolean;

  /* ---- circuit ---- */
  isProving: boolean;
  /** Live progress text emitted while the proof is built. */
  progress: string | null;
  result: CircuitOutcome | null;
  circuitError: string | null;
  /**
   * Runs `verifyCredential()` end to end: hashes locally, proves locally, has the
   * wallet balance and submit, then waits for finalization.
   *
   * The `input` never leaves this device — only its SHA-256 digest reaches the
   * circuit. Callers must not render `input` back to the screen.
   */
  callCircuit: (input: RegisterInput) => Promise<CircuitOutcome | null>;
  reset: () => void;
}

export function useMidnight(): UseMidnight {
  const { wallet, session, availableWallets, connect, disconnect, liveMode } = useWallet();

  const [isProving, setIsProving] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<CircuitOutcome | null>(null);
  const [circuitError, setCircuitError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setProgress(null);
    setResult(null);
    setCircuitError(null);
  }, []);

  const callCircuit = useCallback(
    async (input: RegisterInput) => {
      setIsProving(true);
      setCircuitError(null);
      setResult(null);
      try {
        // Hashing happens first and in the browser; `input` is discarded after.
        const hashes = await deriveCredentialHashes(input);
        const outcome = await runVerifyCredential(session, hashes, setProgress);
        setResult(outcome);
        return outcome;
      } catch (error) {
        setCircuitError(error instanceof Error ? error.message : 'The circuit call failed.');
        return null;
      } finally {
        setIsProving(false);
        setProgress(null);
      }
    },
    [session]
  );

  return useMemo(
    () => ({
      isConnected: wallet.status === 'connected',
      isConnecting: wallet.status === 'connecting',
      address: wallet.address,
      walletName: wallet.walletName,
      network: wallet.network || NETWORK_LABEL,
      balance: wallet.balance,
      walletError: wallet.error,
      availableWallets,
      connect,
      disconnect,
      contractAddress: CONTRACT_ADDRESS,
      liveMode,
      isProving,
      progress,
      result,
      circuitError,
      callCircuit,
      reset,
    }),
    [wallet, availableWallets, connect, disconnect, liveMode, isProving, progress, result, circuitError, callCircuit, reset]
  );
}
