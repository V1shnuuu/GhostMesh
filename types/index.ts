export type WalletStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface WalletState {
  status: WalletStatus;
  address: string | null;
  network: string;
  balance: string | null;
  /** Name reported by the connected wallet, e.g. "Lace". */
  walletName: string | null;
  /** Human-readable reason the last connection attempt failed. */
  error: string | null;
}

export type CredentialStatus = 'active' | 'revoked' | 'pending';

/** Whether a result came from a real circuit call or the offline stand-in. */
export type ExecutionMode = 'live' | 'simulated';

export interface Credential {
  id: string;
  name: string;
  issuer: string;
  description: string;
  credentialHash: string;
  status: CredentialStatus;
  registeredAt: string;
  txHash: string;
  /**
   * Issuance timestamp in seconds, as passed to the circuit. Verification has to
   * replay the exact same value, so it is stored rather than recomputed.
   */
  timestamp: string;
  /** How this record was produced. Never present a `simulated` record as on-chain. */
  mode: ExecutionMode;
}

export interface VerificationResult {
  verified: boolean;
  credentialHash: string;
  issuer: string;
  timestamp: string;
  circuitExecutionTime: number;
  mode: ExecutionMode;
}

export type ActivityEventType =
  | 'wallet_connected'
  | 'wallet_disconnected'
  | 'credential_registered'
  | 'credential_verified'
  | 'verification_failed'
  | 'circuit_executed';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  title: string;
  description: string;
  timestamp: string;
  txHash?: string;
  metadata?: Record<string, string>;
}

export interface NetworkInfo {
  name: string;
  chainId: string;
  contractAddress: string;
  explorerUrl: string;
  status: 'active' | 'degraded' | 'offline';
}

export interface ContractInfo {
  address: string;
  network: string;
  credentialCount: number;
  verificationCount: number;
}
