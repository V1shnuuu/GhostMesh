import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Guards the Midnight.js wiring itself.
 *
 * The frontend previously ran on hand-rolled mocks, which looked like a working
 * integration from the outside. These tests fail if the real SDK ever stops being
 * a declared dependency, stops being imported, or gets shadowed by a simulated
 * call again.
 */

const root = process.cwd();
const read = (...segments: string[]) => readFile(path.join(root, ...segments), 'utf8');

const REQUIRED_SDK_PACKAGES = [
  '@midnight-ntwrk/dapp-connector-api',
  '@midnight-ntwrk/midnight-js-contracts',
  '@midnight-ntwrk/midnight-js-types',
  '@midnight-ntwrk/midnight-js-network-id',
  '@midnight-ntwrk/midnight-js-indexer-public-data-provider',
  '@midnight-ntwrk/midnight-js-http-client-proof-provider',
  '@midnight-ntwrk/midnight-js-level-private-state-provider',
  '@midnight-ntwrk/midnight-js-fetch-zk-config-provider',
  '@midnight-ntwrk/compact-runtime',
];

describe('Midnight.js SDK integration', () => {
  it('declares every SDK package it imports', async () => {
    const pkg = JSON.parse(await read('package.json')) as {
      dependencies: Record<string, string>;
    };

    for (const name of REQUIRED_SDK_PACKAGES) {
      expect(Object.keys(pkg.dependencies)).toContain(name);
    }
  });

  it('imports the DApp Connector API in the wallet connector', async () => {
    const source = await read('lib', 'midnight', 'connector.ts');

    expect(source).toContain("from '@midnight-ntwrk/dapp-connector-api'");
    // Both connector generations must stay supported.
    expect(source).toContain('connect(NETWORK_ID)');
    expect(source).toContain('enable()');
  });

  it('builds all six Midnight providers from the SDK', async () => {
    const source = await read('lib', 'midnight', 'providers.ts');

    for (const provider of [
      'indexerPublicDataProvider',
      'httpClientProofProvider',
      'levelPrivateStateProvider',
      'FetchZkConfigProvider',
      'walletProvider',
      'midnightProvider',
    ]) {
      expect(source).toContain(provider);
    }
  });

  it('calls circuits through midnight-js-contracts, not a local stub', async () => {
    const source = await read('lib', 'midnight', 'contract.ts');

    expect(source).toContain("import('@midnight-ntwrk/midnight-js-contracts')");
    expect(source).toContain('findDeployedContract');
    expect(source).toContain("callTx[circuitId]");
  });

  it('proves locally — the proof server URI is never a hosted default', async () => {
    const source = await read('lib', 'midnight', 'config.ts');

    expect(source).toMatch(/FALLBACK_PROOF_SERVER_URI[\s\S]*127\.0\.0\.1:6300/);
  });

  it('exposes both connect and disconnect to the UI', async () => {
    const provider = await read('lib', 'wallet-provider.tsx');
    const button = await read('components', 'wallet-button.tsx');

    expect(provider).toContain('connectWallet');
    expect(provider).toContain('disconnectWallet');
    // Disconnect must drop derived state, not just flip a flag.
    expect(provider).toContain('resetMidnightSession()');
    expect(button).toContain('Disconnect Wallet');
  });

  it('routes the register and verify pages through the real circuit entry points', async () => {
    for (const page of [
      { file: ['app', 'register', 'page.tsx'], call: 'runRegisterCredential' },
      { file: ['app', 'verify', 'page.tsx'], call: 'runVerifyCredential' },
    ]) {
      const source = await read(...page.file);
      expect(source).toContain(page.call);
      expect(source).toContain("from '../../lib/midnight'");
      // The old mock module and its entry points must not come back.
      expect(source).not.toContain('midnight-mock');
      expect(source).not.toMatch(/simulate(Register|Verify)Credential/);
    }
  });

  it('tags every result with its execution mode so simulated output cannot pass as on-chain', async () => {
    const index = await read('lib', 'midnight', 'index.ts');
    const badge = await read('components', 'execution-mode-badge.tsx');

    expect(index).toContain("mode: 'simulated'");
    expect(index).toContain('fallbackReason');
    expect(badge).toContain('Simulated — not on-chain');
  });
});
