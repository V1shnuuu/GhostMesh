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

  it('proves locally — no network config may point the prover at a remote host', async () => {
    // The prover receives the private witness, so it must run on hardware the
    // user controls. This asserts the invariant across every network, which is
    // where a careless copy-paste of a hosted URL would land.
    const source = await read('lib', 'midnight', 'networks.ts');

    const proofServers = [...source.matchAll(/proofServer:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(proofServers.length).toBeGreaterThanOrEqual(3);
    for (const uri of proofServers) {
      expect(uri).toMatch(/^https?:\/\/(127\.0\.0\.1|localhost):/);
    }
  });

  it('targets the real Preprod endpoints', async () => {
    const source = await read('lib', 'midnight', 'networks.ts');

    // Network ids are lowercase and the indexer is on v4; both were wrong before.
    // Scoped to the config table so the file's own prose about the old value
    // (which names /api/v1/) cannot satisfy or break the assertion.
    const table = source.slice(source.indexOf('export const NETWORK_CONFIGS'));
    expect(table).toContain("networkId: 'preprod'");
    expect(table).toContain('https://indexer.preprod.midnight.network/api/v4/graphql');
    expect(table).not.toContain('/api/v1/');
  });

  it('exposes both connect and disconnect to the UI', async () => {
    const provider = await read('lib', 'wallet-provider.tsx');
    const walletConnect = await read('src', 'components', 'WalletConnect.tsx');

    expect(provider).toContain('connectWallet');
    expect(provider).toContain('disconnectWallet');
    // Disconnect must drop derived state, not just flip a flag.
    expect(provider).toContain('resetMidnightSession()');
    expect(walletConnect).toContain('Disconnect Wallet');
    // The disconnected state has to be visible, not merely implied.
    expect(walletConnect).toContain('Wallet disconnected');
  });

  it('keeps the CircuitCall component free of private-input echo', async () => {
    const source = await read('src', 'components', 'CircuitCall.tsx');

    // The mandatory Level 2 label.
    expect(source).toContain('Proved without revealing your input');
    // Private witness fields are masked and cleared before the await.
    expect(source).toContain("type=\"password\"");
    expect(source).toMatch(/setSecret\(\{ credentialId: '', issuer: '', name: '' \}\);[\s\S]*?await callCircuit/);
    // The result panel may only render the receipt, never the entered values.
    const resultPanel = source.slice(source.indexOf('{result && ('));
    for (const leak of ['secret.credentialId', 'secret.issuer', 'secret.name']) {
      expect(resultPanel).not.toContain(leak);
    }
  });

  it('routes wallet and circuit UI through the useMidnight hook', async () => {
    const hook = await read('src', 'hooks', 'useMidnight.ts');

    expect(hook).toContain('runVerifyCredential');
    expect(hook).toContain('deriveCredentialHashes');
    for (const consumer of ['WalletConnect.tsx', 'CircuitCall.tsx']) {
      const source = await read('src', 'components', consumer);
      expect(source).toContain("useMidnight");
    }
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
