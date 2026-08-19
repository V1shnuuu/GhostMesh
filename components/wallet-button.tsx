'use client';

import { useWallet } from '../lib/wallet-provider';
import { motion, AnimatePresence } from 'framer-motion';
import { Wallet, LogOut, Loader2, ChevronDown, AlertTriangle, ExternalLink } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';

/**
 * Connect / disconnect control for the Midnight DApp Connector.
 *
 * When more than one Midnight wallet is injected the user picks; with exactly one
 * it connects straight away. Disconnect clears the session and every provider
 * derived from it — see `disconnect` in `lib/wallet-provider.tsx`.
 */
export function WalletButton() {
  const { wallet, availableWallets, connect, disconnect } = useWallet();
  const [showMenu, setShowMenu] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
        setShowPicker(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (wallet.status === 'connecting') {
    return (
      <button
        disabled
        className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white/60"
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        Approve in wallet…
      </button>
    );
  }

  if (wallet.status === 'connected' && wallet.address) {
    const truncated = `${wallet.address.slice(0, 8)}…${wallet.address.slice(-6)}`;

    return (
      <div className="relative" ref={menuRef}>
        <button
          onClick={() => setShowMenu(!showMenu)}
          className="flex items-center gap-2 rounded-xl border border-[rgba(0,245,160,0.2)] bg-[rgba(0,245,160,0.06)] px-4 py-2.5 text-sm font-medium text-white transition-all duration-300 hover:border-[rgba(0,245,160,0.35)] hover:bg-[rgba(0,245,160,0.1)]"
        >
          <span className="h-2 w-2 rounded-full bg-[#00F5A0] shadow-[0_0_8px_rgba(0,245,160,0.6)]" />
          <span className="font-mono text-xs">{truncated}</span>
          <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${showMenu ? 'rotate-180' : ''}`} />
        </button>

        <AnimatePresence>
          {showMenu && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="absolute right-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-white/8 bg-[#0A0A0A] p-1 shadow-panel-lg backdrop-blur-xl"
            >
              <div className="border-b border-white/6 px-3 py-3">
                <p className="text-xs uppercase tracking-wider text-white/40">
                  {wallet.walletName ?? 'Connected Wallet'}
                </p>
                <p className="mt-1 break-all font-mono text-xs text-white/80">{wallet.address}</p>
              </div>
              <div className="border-b border-white/6 px-3 py-2">
                <div className="flex justify-between text-xs">
                  <span className="text-white/40">Network</span>
                  <span className="text-[#00F5A0]">{wallet.network}</span>
                </div>
                <div className="mt-1.5 flex justify-between text-xs">
                  <span className="text-white/40">Balance</span>
                  <span className="text-white/80">{wallet.balance ?? '—'}</span>
                </div>
              </div>
              <button
                onClick={() => { void disconnect(); setShowMenu(false); }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-red-400 transition-colors hover:bg-red-500/10"
              >
                <LogOut className="h-4 w-4" />
                Disconnect Wallet
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  const noWalletDetected = availableWallets.length === 0;

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => {
          if (availableWallets.length > 1) {
            setShowPicker((open) => !open);
          } else {
            void connect();
          }
        }}
        className="group relative flex items-center gap-2 rounded-xl border border-[rgba(0,245,160,0.25)] bg-[rgba(0,245,160,0.08)] px-5 py-2.5 text-sm font-medium text-white transition-all duration-300 hover:border-[rgba(0,245,160,0.4)] hover:bg-[rgba(0,245,160,0.14)] hover:shadow-[0_0_24px_rgba(0,245,160,0.15)]"
      >
        <Wallet className="h-4 w-4 text-[#00F5A0]" />
        {noWalletDetected ? 'Connect Wallet' : `Connect ${availableWallets.length > 1 ? 'Wallet' : availableWallets[0].name}`}
      </button>

      <AnimatePresence>
        {(showPicker || wallet.status === 'error') && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-white/8 bg-[#0A0A0A] p-1 shadow-panel-lg backdrop-blur-xl"
          >
            {wallet.status === 'error' && wallet.error && (
              <div className="flex gap-2 border-b border-white/6 px-3 py-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <p className="whitespace-pre-line text-xs leading-relaxed text-white/60">{wallet.error}</p>
              </div>
            )}

            {availableWallets.map((detected) => (
              <button
                key={detected.key}
                onClick={() => { void connect(detected.key); setShowPicker(false); }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/80 transition-colors hover:bg-white/[0.04]"
              >
                {detected.icon ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={detected.icon} alt="" className="h-5 w-5 rounded" />
                ) : (
                  <Wallet className="h-4 w-4 text-[#00F5A0]" />
                )}
                <span className="flex-1">{detected.name}</span>
                <span className="font-mono text-[10px] text-white/25">v{detected.apiVersion}</span>
              </button>
            ))}

            {noWalletDetected && (
              <a
                href="https://www.lace.io/"
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-white/60 transition-colors hover:bg-white/[0.04] hover:text-white"
              >
                <ExternalLink className="h-4 w-4 text-[#00F5A0]" />
                Install the Lace wallet
              </a>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
