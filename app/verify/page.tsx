'use client';

import { useCallback, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useWallet } from '../../lib/wallet-provider';
import { fromHex, runVerifyCredential, sha256Bytes, MidnightError } from '../../lib/midnight';
import { Sidebar } from '../../components/sidebar';
import { WalletButton } from '../../components/wallet-button';
import { VerificationAnimation, type VerificationPhase } from '../../components/verification-animation';
import { Input } from '../../components/ui/input';
import { Wallet, Search, ArrowLeft, ShieldCheck, EyeOff, AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import type { Credential, ExecutionMode } from '../../types';

interface VerifyState {
  phase: VerificationPhase;
  message: string;
  credentialName: string;
  mode: ExecutionMode;
  fallbackReason: string | null;
  txHash: string | null;
  blockHeight: number | null;
}

const IDLE: VerifyState = {
  phase: 'idle',
  message: 'Ready to verify',
  credentialName: 'Credential',
  mode: 'live',
  fallbackReason: null,
  txHash: null,
  blockHeight: null,
};

export default function VerifyPage() {
  const { wallet, session, connect, credentials, logActivity, incrementVerifications } = useWallet();
  const [searchHash, setSearchHash] = useState('');
  const [state, setState] = useState<VerifyState>(IDLE);
  const [error, setError] = useState<string | null>(null);

  /**
   * Runs the real `verifyCredential()` circuit.
   *
   * The circuit takes the issuer digest and issuance timestamp alongside the hash,
   * so a hash typed in by hand can only be verified if the matching credential is
   * in this browser's local index — that record is where those two values live.
   */
  const runVerification = useCallback(
    async (hash: string, credential?: Credential) => {
      setError(null);

      if (!credential) {
        setError(
          'This credential is not in your local index, so its issuer digest and issuance ' +
            'timestamp are unknown — both are circuit inputs. Register it here first, or ' +
            'pick one of your registered credentials below.'
        );
        setState(IDLE);
        return;
      }

      setState({
        ...IDLE,
        phase: 'running',
        credentialName: credential.name,
        message: 'Starting verification…',
      });

      try {
        const hashes = {
          credentialHash: fromHex(hash),
          issuerHash: await sha256Bytes(credential.issuer),
          timestamp: BigInt(credential.timestamp),
        };

        const result = await runVerifyCredential(session, hashes, (message) =>
          setState((prev) => ({ ...prev, message }))
        );

        // `verifyCredential` returns a Boolean; anything other than an explicit
        // `false` from a live call counts as verified.
        const verified = result.returnValue !== false;

        setState({
          phase: verified ? 'success' : 'failed',
          message: verified
            ? 'Verification complete — only the boolean was disclosed'
            : 'The ledger record does not match this credential',
          credentialName: credential.name,
          mode: result.mode,
          fallbackReason: result.fallbackReason,
          txHash: result.txHash,
          blockHeight: result.blockHeight,
        });

        if (verified) {
          incrementVerifications();
          logActivity(
            'credential_verified',
            'Credential Verified',
            `${credential.name}${result.mode === 'simulated' ? ' (simulated)' : ''}`,
            result.txHash
          );
        } else {
          logActivity('verification_failed', 'Verification Failed', credential.name, result.txHash);
        }
      } catch (err) {
        const message =
          err instanceof MidnightError || err instanceof Error
            ? err.message
            : 'The verification circuit could not be run.';
        setError(message);
        setState(IDLE);
      }
    },
    [session, incrementVerifications, logActivity]
  );

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const hash = searchHash.trim();
    if (!hash) return;
    void runVerification(hash, credentials.find((c) => c.credentialHash === hash));
  };

  const handleQuickVerify = (credential: Credential) => {
    setSearchHash(credential.credentialHash);
    void runVerification(credential.credentialHash, credential);
  };

  const content = (
    <div className="mx-auto max-w-3xl">
      <div className="mb-8">
        <Link href="/dashboard" className="mb-4 inline-flex items-center gap-1 text-xs text-white/30 transition-colors hover:text-white/60">
          <ArrowLeft className="h-3 w-3" />
          Back to Dashboard
        </Link>
        <h1 className="text-2xl font-bold text-white">Verify Credential</h1>
        <p className="mt-1 text-sm text-white/40">
          Run the confidential verification circuit. The credential data stays private — only the result is shared.
        </p>
      </div>

      {wallet.status !== 'connected' ? (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col items-center justify-center rounded-2xl border border-white/6 bg-[#0A0A0A] py-16 text-center"
        >
          <Wallet className="mb-3 h-8 w-8 text-white/15" />
          <p className="text-sm text-white/40">Connect your wallet to verify credentials</p>
          <button onClick={() => void connect()} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-[rgba(0,245,160,0.2)] bg-[rgba(0,245,160,0.06)] px-5 py-2.5 text-sm font-medium text-white">
            <Wallet className="h-4 w-4 text-[#00F5A0]" />
            Connect Wallet
          </button>
        </motion.div>
      ) : (
        <div className="space-y-6">
          <form onSubmit={handleSearch} className="flex gap-3">
            <div className="flex-1">
              <Input
                id="verify-hash"
                placeholder="Enter credential hash to verify..."
                value={searchHash}
                onChange={(e) => { setSearchHash(e.target.value); setState(IDLE); }}
                className="font-mono text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={!searchHash.trim() || state.phase === 'running'}
              className="flex items-center gap-2 rounded-xl border border-[rgba(0,245,160,0.2)] bg-[rgba(0,245,160,0.08)] px-5 py-3 text-sm font-medium text-white transition-all duration-300 hover:border-[rgba(0,245,160,0.35)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Search className="h-4 w-4 text-[#00F5A0]" />
              Verify
            </button>
          </form>

          {error && (
            <div className="flex gap-2 rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="whitespace-pre-line text-xs leading-relaxed text-white/60">{error}</p>
            </div>
          )}

          {credentials.length > 0 && state.phase === 'idle' && (
            <div>
              <p className="mb-3 text-xs font-medium uppercase tracking-wider text-white/30">
                Your Registered Credentials
              </p>
              <div className="space-y-2">
                {credentials.map((cred) => (
                  <button
                    key={cred.id}
                    onClick={() => handleQuickVerify(cred)}
                    className="flex w-full items-center justify-between rounded-xl border border-white/6 bg-[#0A0A0A] p-4 text-left transition-all duration-200 hover:border-white/10 hover:bg-white/[0.02]"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">{cred.name}</p>
                      <p className="mt-0.5 text-xs text-white/30">{cred.issuer}</p>
                      <p className="mt-1 max-w-md truncate font-mono text-[10px] text-white/15">{cred.credentialHash}</p>
                    </div>
                    <ShieldCheck className="h-4 w-4 shrink-0 text-white/20" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <AnimatePresence mode="wait">
            {state.phase !== 'idle' && (
              <motion.div
                key="verification"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -16 }}
                transition={{ duration: 0.4 }}
              >
                <VerificationAnimation
                  phase={state.phase}
                  message={state.message}
                  credentialName={state.credentialName}
                  mode={state.mode}
                  fallbackReason={state.fallbackReason}
                  txHash={state.txHash}
                  blockHeight={state.blockHeight}
                />
                {state.phase !== 'running' && (
                  <button
                    onClick={() => setState(IDLE)}
                    className="mt-3 text-xs text-white/30 transition-colors hover:text-white/60"
                  >
                    Verify another credential
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="rounded-2xl border border-white/6 bg-[#0A0A0A] p-6">
            <div className="mb-3 flex items-center gap-2">
              <EyeOff className="h-4 w-4 text-[#00D9FF]" />
              <h3 className="text-sm font-semibold text-white">Circuit Execution &amp; Observable Privacy</h3>
            </div>
            <p className="text-xs leading-relaxed text-white/40">
              Verification calls <code className="text-[#00D9FF]/60">verifyCredential()</code> through
              Midnight.js. The proof is built on your own proof server — the credential, the owner
              secret and the witness never leave this device. The wallet balances and signs the
              resulting transaction, and the ledger records only the credential hash, issuer digest
              and the boolean outcome.
            </p>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#020202]">
      <Sidebar />
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/6 bg-[#020202]/80 px-6 backdrop-blur-xl">
          <h2 className="text-sm font-medium text-white/40">Verify Credential</h2>
          <WalletButton />
        </header>
        <main className="p-6 lg:p-8">{content}</main>
      </div>
    </div>
  );
}
