'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { Shield, ShieldCheck, Loader2, Eye, EyeOff, CheckCircle2, XCircle } from 'lucide-react';
import { ExecutionModeBadge } from './execution-mode-badge';
import type { ExecutionMode } from '../types';

export type VerificationPhase = 'idle' | 'running' | 'success' | 'failed';

interface VerificationAnimationProps {
  phase: VerificationPhase;
  /** Live progress text from the circuit call. */
  message: string;
  credentialName?: string;
  mode?: ExecutionMode;
  fallbackReason?: string | null;
  txHash?: string | null;
  blockHeight?: number | null;
}

/**
 * Shows what a verifier sees while `verifyCredential()` runs: the fields that stay
 * private, and the single boolean that does not.
 *
 * This component is presentational — the phase and message come from the actual
 * circuit call in `app/verify/page.tsx`, so the progress shown tracks real work.
 */
const HIDDEN_FIELDS = [
  { label: 'Full Name', value: '█████ ██████████' },
  { label: 'Student ID', value: '████████' },
  { label: 'CGPA', value: '█.██' },
  { label: 'Institution', value: '████████ ██████████' },
  { label: 'Date of Issue', value: '██/██/████' },
];

export function VerificationAnimation({
  phase,
  message,
  credentialName = 'Credential',
  mode = 'live',
  fallbackReason = null,
  txHash = null,
  blockHeight = null,
}: VerificationAnimationProps) {
  const isProcessing = phase === 'running';

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/6 bg-[#0A0A0A]">
      <div className="border-b border-white/6 px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors duration-500 ${
                phase === 'success' ? 'bg-[rgba(0,245,160,0.1)]' : 'bg-white/[0.04]'
              }`}
            >
              {phase === 'success' ? (
                <ShieldCheck className="h-5 w-5 text-[#00F5A0]" />
              ) : (
                <Shield className="h-5 w-5 text-white/40" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">{credentialName}</h3>
              <p className="text-xs text-white/40">{message}</p>
            </div>
          </div>
          {isProcessing && <Loader2 className="h-4 w-4 animate-spin text-[#00D9FF]" />}
        </div>
      </div>

      <div className="px-6 py-5">
        <div className="mb-4 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-white/30">
          <EyeOff className="h-3.5 w-3.5" />
          Private Data (Never Revealed)
        </div>
        <div className="space-y-2.5">
          {HIDDEN_FIELDS.map((field) => (
            <div key={field.label} className="flex items-center justify-between rounded-lg bg-white/[0.02] px-4 py-2.5">
              <span className="text-xs text-white/30">{field.label}</span>
              <span className="select-none font-mono text-xs text-white/10">{field.value}</span>
            </div>
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {(phase === 'success' || phase === 'failed') && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="border-t border-white/6"
          >
            <div className="px-6 py-5">
              <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-white/30">
                <Eye className="h-3.5 w-3.5" />
                Verification Result (Only This Is Shared)
              </div>
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.2, duration: 0.5, type: 'spring', stiffness: 200 }}
                className={`flex items-center gap-4 rounded-xl border px-5 py-4 ${
                  phase === 'success'
                    ? 'border-[rgba(0,245,160,0.2)] bg-[rgba(0,245,160,0.05)]'
                    : 'border-red-500/20 bg-red-500/5'
                }`}
              >
                {phase === 'success' ? (
                  <CheckCircle2 className="h-8 w-8 text-[#00F5A0]" />
                ) : (
                  <XCircle className="h-8 w-8 text-red-400" />
                )}
                <div>
                  <p className={`text-lg font-bold ${phase === 'success' ? 'text-[#00F5A0]' : 'text-red-400'}`}>
                    {phase === 'success' ? '✓ VERIFIED' : '✗ NOT VERIFIED'}
                  </p>
                  <p className="text-xs text-white/40">
                    {phase === 'success'
                      ? 'Credential is authentic. No sensitive data was disclosed.'
                      : message}
                  </p>
                </div>
              </motion.div>

              <div className="mt-4 flex flex-col gap-2">
                <ExecutionModeBadge mode={mode} reason={fallbackReason} />
                {txHash && (
                  <div className="rounded-lg bg-black/30 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-white/30">
                      {mode === 'live' ? 'Transaction Hash' : 'Placeholder Transaction Hash'}
                      {blockHeight !== null && ` · block ${blockHeight}`}
                    </p>
                    <p className="mt-1 break-all font-mono text-xs text-white/60">{txHash}</p>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {isProcessing && (
        <div className="h-0.5 w-full overflow-hidden bg-white/5">
          <motion.div
            className="h-full bg-gradient-to-r from-[#00F5A0] to-[#00D9FF]"
            initial={{ width: '5%' }}
            animate={{ width: '92%' }}
            transition={{ duration: 6, ease: 'easeOut' }}
          />
        </div>
      )}
    </div>
  );
}
