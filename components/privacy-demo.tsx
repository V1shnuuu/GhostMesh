'use client';

import { useCallback, useState } from 'react';
import { Lock } from 'lucide-react';
import { VerificationAnimation, type VerificationPhase } from './verification-animation';
import { simulateCircuit } from '../lib/midnight/simulator';

/**
 * Marketing illustration of the verification flow for the landing page.
 *
 * It runs the offline simulator, never a circuit, and says so — the real flow
 * lives at `/verify` and needs a wallet, a proof server and a deployed contract.
 */
export function PrivacyDemo({ credentialName = 'Bachelor of Computer Science' }: { credentialName?: string }) {
  const [phase, setPhase] = useState<VerificationPhase>('idle');
  const [message, setMessage] = useState('Ready to run the illustration');

  const run = useCallback(async () => {
    if (phase === 'running') return;
    setPhase('running');
    await simulateCircuit('verifyCredential', setMessage);
    setMessage('Illustration complete — only the boolean would be disclosed');
    setPhase('success');
  }, [phase]);

  return (
    <div className="space-y-3">
      <VerificationAnimation
        phase={phase}
        message={message}
        credentialName={credentialName}
        mode="simulated"
        fallbackReason="Illustration only — no wallet, proof server or ledger is involved. Run the real circuit from the Verify page."
      />
      {phase !== 'running' && (
        <button
          onClick={() => void run()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[rgba(0,245,160,0.2)] bg-[rgba(0,245,160,0.06)] py-3 text-sm font-medium text-white transition-all duration-300 hover:border-[rgba(0,245,160,0.35)] hover:bg-[rgba(0,245,160,0.12)]"
        >
          <Lock className="h-4 w-4 text-[#00F5A0]" />
          {phase === 'idle' ? 'Play the verification walkthrough' : 'Replay'}
        </button>
      )}
    </div>
  );
}
