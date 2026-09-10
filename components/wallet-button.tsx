/**
 * Compatibility alias.
 *
 * The wallet connect/disconnect UI lives at `src/components/WalletConnect.tsx`,
 * where the Level 2 file-structure spec expects it. This re-export keeps the
 * existing `WalletButton` import sites working.
 */
export { WalletConnect, WalletConnect as WalletButton } from '../src/components/WalletConnect';
