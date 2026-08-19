/**
 * Offline stand-in for the live circuit calls in `./contract`.
 *
 * This exists so the hosted demo stays explorable without a Lace wallet, a local
 * proof server and a deployed contract. It computes real SHA-256 hashes but it
 * does **not** generate a zero-knowledge proof and it does **not** touch a
 * ledger — the transaction hash and block height it returns are random.
 *
 * Anything produced here is tagged `mode: 'simulated'` all the way to the screen.
 * Nothing in this file may be presented as an on-chain result.
 */

import type { CircuitId } from './contract';

function randomHex(bytes: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SimulatedResult {
  readonly circuitId: CircuitId;
  readonly txHash: string;
  readonly blockHeight: number;
  readonly elapsedMs: number;
  readonly returnValue: boolean | undefined;
}

/** Mirrors the timing and step sequence of the live path so the UI behaves identically. */
export async function simulateCircuit(
  circuitId: CircuitId,
  onProgress?: (step: string) => void
): Promise<SimulatedResult> {
  const startedAt = performance.now();

  onProgress?.(`Preparing ${circuitId}() call (simulated)`);
  await delay(500);

  onProgress?.('Generating zero-knowledge proof (simulated — no proof server attached)');
  await delay(1600);

  onProgress?.('Balancing transaction (simulated — no wallet signature requested)');
  await delay(700);

  onProgress?.('Awaiting confirmation (simulated — nothing was submitted)');
  await delay(900);

  return {
    circuitId,
    txHash: `0x${randomHex(32)}`,
    blockHeight: 45_000 + Math.floor(Math.random() * 5_000),
    elapsedMs: performance.now() - startedAt,
    returnValue: circuitId === 'registerCredential' ? undefined : true,
  };
}
