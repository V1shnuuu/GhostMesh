/**
 * Typed failures for the Midnight integration.
 *
 * Each code maps to a specific thing the user (or the deployer) has to fix, so
 * the UI can explain what is missing rather than showing a generic error.
 */
export type MidnightErrorCode =
  /** No Midnight-capable wallet is injected into `window.midnight`. */
  | 'NO_WALLET'
  /** The user declined the connection or signature request in the wallet. */
  | 'USER_REJECTED'
  /** The wallet is connected to a different network than the dApp expects. */
  | 'NETWORK_MISMATCH'
  /** `NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS` is unset — nothing to call. */
  | 'NO_CONTRACT_ADDRESS'
  /** `compactc` output (zkir/keys) is not published, so proofs cannot be built. */
  | 'NO_ZK_ARTIFACTS'
  /** The local proof server is unreachable. */
  | 'NO_PROOF_SERVER'
  /** The circuit ran but the transaction failed or was rejected by the ledger. */
  | 'CIRCUIT_FAILED';

export class MidnightError extends Error {
  readonly code: MidnightErrorCode;

  constructor(code: MidnightErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MidnightError';
    this.code = code;
  }
}

/** Narrowing helper for the DApp Connector's `APIError` shape (it is not an Error subclass). */
export function isDAppConnectorError(
  error: unknown
): error is Error & { type: 'DAppConnectorAPIError'; code: string; reason: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { type?: unknown }).type === 'DAppConnectorAPIError'
  );
}
