'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { WalletState, WalletStatus, Credential, ActivityEvent, ActivityEventType } from '../types';
import {
  CONTRACT_ADDRESS,
  NETWORK_LABEL,
  connectWallet,
  disconnectWallet,
  detectWallets,
  isLiveModeConfigured,
  preferredWalletKey,
  resetMidnightSession,
  restoreSession,
  waitForWallets,
  MidnightError,
  type DetectedWallet,
  type WalletSession,
} from './midnight';

interface WalletContextValue {
  wallet: WalletState;
  /** Live DApp Connector session, or `null` when disconnected. */
  session: WalletSession | null;
  /** Midnight wallets detected in this browser. */
  availableWallets: DetectedWallet[];
  credentials: Credential[];
  activities: ActivityEvent[];
  contractAddress: string | null;
  /** True when a deployed contract is configured and live circuit calls are attempted. */
  liveMode: boolean;
  connect: (walletKey?: string) => Promise<void>;
  disconnect: () => Promise<void>;
  addCredential: (cred: Credential) => void;
  removeCredential: (id: string) => void;
  getCredentialByHash: (hash: string) => Credential | undefined;
  logActivity: (type: ActivityEventType, title: string, description: string, txHash?: string) => void;
  verificationCount: number;
  incrementVerifications: () => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

const LAST_WALLET_KEY = 'ciphernet_last_wallet';

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function loadFromStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const stored = localStorage.getItem(key);
    return stored ? (JSON.parse(stored) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveToStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota exceeded — ignore
  }
}

const DISCONNECTED: WalletState = {
  status: 'disconnected',
  address: null,
  network: NETWORK_LABEL,
  balance: null,
  walletName: null,
  error: null,
};

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<WalletState>(DISCONNECTED);
  const [availableWallets, setAvailableWallets] = useState<DetectedWallet[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [verificationCount, setVerificationCount] = useState(0);

  // The session holds live wallet callbacks, so it must not go through state
  // serialisation or localStorage — only the wallet key is persisted.
  const sessionRef = useRef<WalletSession | null>(null);

  const logActivity = useCallback(
    (type: ActivityEventType, title: string, description: string, txHash?: string) => {
      const event: ActivityEvent = {
        id: generateId(),
        type,
        title,
        description,
        timestamp: new Date().toISOString(),
        txHash,
      };
      setActivities((prev) => [event, ...prev].slice(0, 100));
    },
    []
  );

  const applySession = useCallback(
    async (session: WalletSession) => {
      sessionRef.current = session;
      const balance = await session.readBalance().catch(() => null);
      setWallet({
        status: 'connected',
        address: session.address,
        network: `Midnight ${session.networkId}`,
        balance,
        walletName: session.wallet.name,
        error: null,
      });
      saveToStorage(LAST_WALLET_KEY, session.wallet.key);
    },
    []
  );

  // Hydrate local records, then try a silent reconnect if the wallet still
  // considers this origin authorised.
  useEffect(() => {
    setCredentials(loadFromStorage<Credential[]>('ciphernet_credentials', []));
    setActivities(loadFromStorage<ActivityEvent[]>('ciphernet_activities', []));
    setVerificationCount(loadFromStorage<number>('ciphernet_verifications', 0));

    let cancelled = false;
    void (async () => {
      const detected = await waitForWallets();
      if (cancelled) return;
      setAvailableWallets(detected);

      const lastKey = loadFromStorage<string | null>(LAST_WALLET_KEY, null);
      if (!lastKey || !detected.some((w) => w.key === lastKey)) return;

      const session = await restoreSession(lastKey);
      if (cancelled || !session) return;
      await applySession(session);
    })();

    return () => {
      cancelled = true;
    };
  }, [applySession]);

  useEffect(() => { saveToStorage('ciphernet_credentials', credentials); }, [credentials]);
  useEffect(() => { saveToStorage('ciphernet_activities', activities); }, [activities]);
  useEffect(() => { saveToStorage('ciphernet_verifications', verificationCount); }, [verificationCount]);

  const connect = useCallback(
    async (walletKey?: string) => {
      setWallet((prev) => ({ ...prev, status: 'connecting' as WalletStatus, error: null }));
      try {
        const session = await connectWallet(walletKey);
        await applySession(session);
        logActivity(
          'wallet_connected',
          'Wallet Connected',
          `${session.wallet.name} on Midnight ${session.networkId}`
        );
      } catch (error) {
        const message =
          error instanceof MidnightError
            ? error.message
            : error instanceof Error
              ? error.message
              : 'Could not connect to a Midnight wallet.';
        sessionRef.current = null;
        setWallet({ ...DISCONNECTED, status: 'error', error: message });
      }
    },
    [applySession, logActivity]
  );

  const disconnect = useCallback(async () => {
    const session = sessionRef.current;
    const { walletStillAuthorized } = await disconnectWallet(session);

    // Drop every derived handle: providers, contract, session, persisted key.
    sessionRef.current = null;
    resetMidnightSession();
    localStorage.removeItem(LAST_WALLET_KEY);
    setWallet(DISCONNECTED);
    setAvailableWallets(detectWallets());

    logActivity(
      'wallet_disconnected',
      'Wallet Disconnected',
      walletStillAuthorized
        ? 'Session cleared. Revoke this site in your wallet to remove its authorisation entirely.'
        : 'Session cleared and the wallet no longer authorises this site.'
    );
  }, [logActivity]);

  const addCredential = useCallback((cred: Credential) => {
    setCredentials((prev) => [cred, ...prev]);
  }, []);

  const removeCredential = useCallback((id: string) => {
    setCredentials((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const getCredentialByHash = useCallback(
    (hash: string) => credentials.find((c) => c.credentialHash === hash),
    [credentials]
  );

  const incrementVerifications = useCallback(() => {
    setVerificationCount((prev) => prev + 1);
  }, []);

  return (
    <WalletContext.Provider
      value={{
        wallet,
        session: sessionRef.current,
        availableWallets,
        credentials,
        activities,
        contractAddress: CONTRACT_ADDRESS,
        liveMode: isLiveModeConfigured(),
        connect,
        disconnect,
        addCredential,
        removeCredential,
        getCredentialByHash,
        logActivity,
        verificationCount,
        incrementVerifications,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within <WalletProvider>');
  return ctx;
}

export { preferredWalletKey };
