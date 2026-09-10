'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Cpu, Loader2, ShieldCheck, AlertTriangle, EyeOff } from 'lucide-react';
import { useMidnight } from '../hooks/useMidnight';
import { ExecutionModeBadge } from '../../components/execution-mode-badge';

/**
 * Calls a circuit on the deployed CredentialRegistry contract.
 *
 * The point of this component is the asymmetry between what it takes in and what
 * it puts out. It takes a credential secret; it renders a boolean, a transaction
 * hash and a block height. The secret is hashed in the browser, the proof is
 * built on the user's own proof server, and the plaintext is dropped from state
 * the moment the call starts — it is never echoed back, not in the result panel,
 * not in an error message, not in the activity log.
 */

const FIELDS = [
  { key: 'credentialId', label: 'Credential ID' },
  { key: 'issuer', label: 'Issuer' },
  { key: 'name', label: 'Credential Name' },
] as const;

export function CircuitCall() {
  const {
    isConnected,
    isProving,
    progress,
    result,
    circuitError,
    contractAddress,
    liveMode,
    callCircuit,
    reset,
  } = useMidnight();

  // Held only until the call starts, then cleared. Never rendered back.
  const [secret, setSecret] = useState({ credentialId: '', issuer: '', name: '' });

  const ready = Boolean(secret.credentialId.trim() && secret.issuer.trim() && secret.name.trim());

  async function handleCall() {
    if (!ready || isProving) return;
    const input = { ...secret };
    // Clear before awaiting, so the plaintext cannot be read off the screen
    // during the several seconds the proof takes to build.
    setSecret({ credentialId: '', issuer: '', name: '' });
    await callCircuit(input);
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-white/6 bg-[#0A0A0A]">
      <div className="flex items-center justify-between border-b border-white/6 px-6 py-4">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[#00D9FF]" />
          <h3 className="text-sm font-semibold text-white">Call Circuit — verifyCredential()</h3>
        </div>
        <ExecutionModeBadge mode={liveMode ? 'live' : 'simulated'} />
      </div>

      <div className="space-y-4 px-6 py-5">
        <div className="flex items-start gap-2 rounded-xl border border-white/6 bg-white/[0.02] px-4 py-3">
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[#00F5A0]" />
          <p className="text-xs leading-relaxed text-white/40">
            These values are your private witness. They are hashed locally with SHA-256 and only the
            digest is passed to the circuit. They are cleared when you press the button and are never
            displayed again.
          </p>
        </div>

        {FIELDS.map((field) => (
          <div key={field.key}>
            <label htmlFor={`circuit-${field.key}`} className="text-[10px] uppercase tracking-wider text-white/30">
              {field.label}
            </label>
            <input
              id={`circuit-${field.key}`}
              // Masked: the private witness should not be shoulder-surfable either.
              type="password"
              autoComplete="off"
              disabled={isProving}
              value={secret[field.key]}
              onChange={(e) => setSecret({ ...secret, [field.key]: e.target.value })}
              className="mt-1 w-full rounded-xl border border-white/8 bg-black/40 px-4 py-2.5 font-mono text-xs text-white/80 outline-none transition-colors focus:border-[rgba(0,245,160,0.35)] disabled:opacity-40"
            />
          </div>
        ))}

        <button
          onClick={() => void handleCall()}
          disabled={!isConnected || !ready || isProving}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[rgba(0,245,160,0.2)] bg-[rgba(0,245,160,0.08)] py-3.5 text-sm font-medium text-white transition-all duration-300 hover:border-[rgba(0,245,160,0.35)] hover:bg-[rgba(0,245,160,0.14)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isProving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-[#00D9FF]" />
              Generating proof…
            </>
          ) : (
            <>
              <Cpu className="h-4 w-4 text-[#00F5A0]" />
              {isConnected ? 'Run Circuit' : 'Connect a wallet first'}
            </>
          )}
        </button>

        {/* Loading state — live progress from the SDK, not a canned animation. */}
        <AnimatePresence>
          {isProving && progress && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="rounded-xl border border-[rgba(0,217,255,0.15)] bg-[rgba(0,217,255,0.04)] px-4 py-3"
            >
              <p className="text-xs text-white/60">{progress}</p>
            </motion.div>
          )}
        </AnimatePresence>

        {circuitError && (
          <div className="flex gap-2 rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="whitespace-pre-line text-xs leading-relaxed text-white/60">{circuitError}</p>
          </div>
        )}

        {/* Result — a boolean and a receipt. Nothing derived from the input. */}
        <AnimatePresence>
          {result && (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              className="space-y-3 rounded-xl border border-[rgba(0,245,160,0.18)] bg-[rgba(0,245,160,0.04)] p-4"
            >
              <div className="flex items-center gap-3">
                <ShieldCheck className="h-7 w-7 text-[#00F5A0]" />
                <div>
                  <p className="text-base font-bold text-[#00F5A0]">
                    {result.returnValue === false ? '✗ NOT VERIFIED' : '✓ VERIFIED'}
                  </p>
                  {/* Required by the Level 2 spec — and accurate: the circuit
                      received a digest, never the plaintext entered above. */}
                  <p className="text-xs text-white/50">Proved without revealing your input</p>
                </div>
              </div>

              <ExecutionModeBadge mode={result.mode} reason={result.fallbackReason} />

              <dl className="space-y-2">
                <div className="rounded-lg bg-black/30 p-3">
                  <dt className="text-[10px] uppercase tracking-wider text-white/30">
                    {result.mode === 'live' ? 'Transaction Hash' : 'Placeholder Transaction Hash'}
                  </dt>
                  <dd className="mt-1 break-all font-mono text-xs text-white/60">{result.txHash}</dd>
                </div>
                <div className="rounded-lg bg-black/30 p-3">
                  <dt className="text-[10px] uppercase tracking-wider text-white/30">Block Height</dt>
                  <dd className="mt-1 font-mono text-xs text-white/60">{result.blockHeight}</dd>
                </div>
                {contractAddress && (
                  <div className="rounded-lg bg-black/30 p-3">
                    <dt className="text-[10px] uppercase tracking-wider text-white/30">Contract</dt>
                    <dd className="mt-1 break-all font-mono text-xs text-white/60">{contractAddress}</dd>
                  </div>
                )}
              </dl>

              <button onClick={reset} className="text-xs text-white/30 transition-colors hover:text-white/60">
                Run another circuit call
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
