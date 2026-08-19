'use client';

import { Radio, FlaskConical } from 'lucide-react';
import type { ExecutionMode } from '../types';

/**
 * States plainly whether a result came off the ledger or out of the offline
 * stand-in. Every surface that shows a transaction hash has to show one of these
 * next to it — a simulated hash must never read as an on-chain hash.
 */
export function ExecutionModeBadge({
  mode,
  reason,
  className = '',
}: {
  mode: ExecutionMode;
  reason?: string | null;
  className?: string;
}) {
  if (mode === 'live') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-[rgba(0,245,160,0.25)] bg-[rgba(0,245,160,0.08)] px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-[#00F5A0] ${className}`}
      >
        <Radio className="h-3 w-3" />
        On-chain
      </span>
    );
  }

  return (
    <span
      className={`inline-flex flex-col gap-1 ${className}`}
      title={reason ?? undefined}
    >
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/8 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-amber-300">
        <FlaskConical className="h-3 w-3" />
        Simulated — not on-chain
      </span>
      {reason && <span className="text-[10px] leading-relaxed text-white/30">{reason}</span>}
    </span>
  );
}
