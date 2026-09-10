/**
 * Deploys `CredentialRegistry` to a Midnight network and wires the resulting
 * address through the project.
 *
 *   npm run deploy -- --network preprod
 *
 * Flow (mirrors the official create-mn-app deploy template):
 *   1. resolve network + wallet seed (env, or a generated BIP-39 phrase)
 *   2. sync the headless wallet against the indexer
 *   3. wait for the faucet to fund tNIGHT, if the balance is zero
 *   4. register NIGHT UTXOs for DUST generation (DUST pays the fees)
 *   5. deploy through the local proof server
 *   6. write the address into .env.local and the README table
 *
 * The wallet seed is a secret. It is read from the environment when provided and
 * otherwise generated and stored in `.midnight-state.json`, which is gitignored.
 * Nothing in this script prints the seed.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import * as Rx from 'rxjs';
import { WebSocket } from 'ws';

import { deployContract } from '@midnight-ntwrk/midnight-js-contracts';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { setNetworkId, getNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/compact-js';
import * as ledger from '@midnight-ntwrk/midnight-js-protocol/ledger';
import { unshieldedToken } from '@midnight-ntwrk/midnight-js-protocol/ledger';
import {
  WalletFacade,
  DustWallet,
  HDWallet,
  Roles,
  ShieldedWallet,
  createKeystore,
  NoOpTransactionHistoryStorage,
  PublicKey,
  UnshieldedWallet,
} from '@midnight-ntwrk/wallet-sdk';

import { NETWORK_CONFIGS, normalizeNetworkId, type NetworkId } from '../lib/midnight/networks';

// The wallet SDK syncs over a websocket; Node has no global WebSocket.
// @ts-expect-error -- installing the polyfill the SDK expects
globalThis.WebSocket = WebSocket;

const root = process.cwd();
const CONTRACT_NAME = 'CredentialRegistry';
const PRIVATE_STATE_ID = 'ciphernet-credential-registry';
const STATE_FILE = path.join(root, '.midnight-state.json');
const DUST_WAIT_TIMEOUT_MS = 5 * 60 * 1000;

/* ---- network ------------------------------------------------------------- */

function parseNetwork(argv: string[]): NetworkId {
  const idx = argv.indexOf('--network');
  const raw =
    idx >= 0 ? argv[idx + 1] : argv.find((a) => a.startsWith('--network='))?.split('=')[1];
  return normalizeNetworkId(raw ?? process.env.MIDNIGHT_NETWORK, 'preprod');
}

const network = parseNetwork(process.argv);
const netConfig = NETWORK_CONFIGS[network];

/* ---- wallet seed --------------------------------------------------------- */

interface StateFile {
  wallets?: Partial<Record<NetworkId, { seed: string; mnemonic?: string; createdAt: string }>>;
  deployments?: Partial<Record<NetworkId, { address: string; deployedAt: string }>>;
}

function loadState(): StateFile {
  if (!existsSync(STATE_FILE)) return {};
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as StateFile;
  } catch {
    throw new Error(`Could not parse ${STATE_FILE}. Delete it to start over.`);
  }
}

function saveState(state: StateFile): void {
  // Owner-only: this file holds the wallet seed.
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

// 16-64 whole bytes. Validating up front matters because Buffer.from(s, 'hex')
// stops silently at the first bad character, which would derive a *different*
// wallet from a truncated paste rather than failing.
const SEED_HEX = /^(?:[0-9a-fA-F]{2}){16,64}$/;

function resolveSeed(): { seed: string; freshMnemonic: string | null } {
  const envSeed = process.env.MIDNIGHT_WALLET_SEED?.trim();
  const envMnemonic = process.env.MIDNIGHT_WALLET_MNEMONIC?.trim();

  if (envSeed && envMnemonic) {
    throw new Error(
      'Both MIDNIGHT_WALLET_SEED and MIDNIGHT_WALLET_MNEMONIC are set — they would select ' +
        'different wallets. Unset one.'
    );
  }
  if (envSeed) {
    const hex = envSeed.replace(/^0x/i, '');
    if (!SEED_HEX.test(hex)) {
      throw new Error(
        'MIDNIGHT_WALLET_SEED must be 32-128 hex characters. A Lace-compatible BIP-39 seed is 128.'
      );
    }
    return { seed: hex, freshMnemonic: null };
  }
  if (envMnemonic) {
    if (!validateMnemonic(envMnemonic.toLowerCase(), wordlist)) {
      throw new Error('MIDNIGHT_WALLET_MNEMONIC is not a valid BIP-39 recovery phrase.');
    }
    return {
      seed: Buffer.from(mnemonicToSeedSync(envMnemonic.toLowerCase())).toString('hex'),
      freshMnemonic: null,
    };
  }

  const state = loadState();
  const saved = state.wallets?.[network];
  if (saved?.seed) return { seed: saved.seed, freshMnemonic: null };

  // mnemonicToSeed (not mnemonicToEntropy) — Lace derives the same way, so the
  // phrase restores this exact wallet in Lace.
  const mnemonic = generateMnemonic(wordlist, 256);
  const seed = Buffer.from(mnemonicToSeedSync(mnemonic)).toString('hex');
  saveState({
    ...state,
    wallets: { ...state.wallets, [network]: { seed, mnemonic, createdAt: new Date().toISOString() } },
  });
  return { seed, freshMnemonic: mnemonic };
}

/* ---- compiled artifacts -------------------------------------------------- */

const zkConfigPath = path.join(root, 'managed', CONTRACT_NAME);
const contractEntry = path.join(zkConfigPath, 'contract', 'index.js');

if (!existsSync(contractEntry)) {
  console.error(
    `\nContract not compiled — ${path.relative(root, contractEntry)} is missing.\n` +
      'Run: npm run compile:managed  (needs the `compact` toolchain installed)\n'
  );
  process.exit(1);
}

/* ---- main ---------------------------------------------------------------- */

async function main(): Promise<void> {
  console.log(`\nDeploying ${CONTRACT_NAME} to ${network}\n`);

  const { seed, freshMnemonic } = resolveSeed();
  if (freshMnemonic) {
    console.log('  A new wallet was generated. Its 24-word recovery phrase:\n');
    console.log(`    ${freshMnemonic}\n`);
    console.log('  Write it down — anyone holding it controls the wallet. It also restores');
    console.log('  the same wallet in Lace, and is saved to .midnight-state.json (gitignored).\n');
  }

  setNetworkId(network);
  const networkId = getNetworkId();

  const hd = HDWallet.fromSeed(Buffer.from(seed, 'hex'));
  if (hd.type !== 'seedOk') throw new Error('Invalid wallet seed.');
  const derived = hd.hdWallet
    .selectAccount(0)
    .selectRoles([Roles.Zswap, Roles.NightExternal, Roles.Dust])
    .deriveKeysAt(0);
  if (derived.type !== 'keysDerived') throw new Error('Key derivation failed.');
  hd.hdWallet.clear();
  const keys = derived.keys;

  const shieldedSecretKeys = ledger.ZswapSecretKeys.fromSeed(keys[Roles.Zswap]);
  const dustSecretKey = ledger.DustSecretKey.fromSeed(keys[Roles.Dust]);
  const unshieldedKeystore = createKeystore(keys[Roles.NightExternal], networkId);

  console.log('  Starting wallet…');
  const wallet = await WalletFacade.init({
    configuration: {
      networkId,
      indexerClientConnection: {
        indexerHttpUrl: netConfig.indexer,
        indexerWsUrl: netConfig.indexerWS,
      },
      provingServerUrl: new URL(netConfig.proofServer),
      relayURL: new URL(netConfig.node.replace(/^http/, 'ws')),
      txHistoryStorage: new NoOpTransactionHistoryStorage(),
      costParameters: { additionalFeeOverhead: 300_000_000_000_000n, feeBlocksMargin: 5 },
    },
    shielded: async (c) => ShieldedWallet(c).startWithSecretKeys(shieldedSecretKeys),
    unshielded: async (c) =>
      UnshieldedWallet(c).startWithPublicKey(PublicKey.fromKeyStore(unshieldedKeystore)),
    dust: async (c) =>
      DustWallet(c).startWithSecretKey(
        dustSecretKey,
        ledger.LedgerParameters.initialParameters().dust
      ),
  });
  await wallet.start(shieldedSecretKeys, dustSecretKey);

  console.log('  Syncing with the indexer (this can take several minutes)…');
  const synced = await wallet.waitForSyncedState();
  const address = unshieldedKeystore.getBech32Address();
  console.log(`\n  Wallet:  ${address}`);

  let tNight = synced.unshielded.balances[unshieldedToken().raw] ?? 0n;
  console.log(`  Balance: ${tNight.toLocaleString()} tNIGHT\n`);

  // Faucet wait — the wallet holds nothing until the user funds it.
  if (tNight === 0n && netConfig.faucet) {
    console.log(`  Fund this address, then deployment continues automatically:`);
    console.log(`    ${netConfig.faucet}\n`);
    const timeoutMs = Number(process.env.MIDNIGHT_FAUCET_TIMEOUT_MS) || 600_000;
    const start = Date.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, 10_000));
      const s = await Rx.firstValueFrom(wallet.state().pipe(Rx.filter((x) => x.isSynced)));
      tNight = s.unshielded.balances[unshieldedToken().raw] ?? 0n;
      if (tNight > 0n) {
        console.log(`\n  Funded: ${tNight.toLocaleString()} tNIGHT\n`);
        break;
      }
      if (Date.now() - start > timeoutMs) {
        console.error(`\n  Not funded within ${Math.round(timeoutMs / 60_000)} min. Re-run after funding.\n`);
        await wallet.stop();
        process.exit(1);
      }
      process.stdout.write(`\r  waiting for funds… (${Math.round((Date.now() - start) / 1000)}s)`);
    }
  }

  // DUST pays transaction fees and is generated by registered NIGHT UTXOs.
  console.log('  Registering NIGHT for DUST generation…');
  const dustState = await Rx.firstValueFrom(wallet.state().pipe(Rx.filter((s) => s.isSynced)));
  const unregistered = dustState.unshielded.availableCoins.filter(
    (c: { meta?: { registeredForDustGeneration?: boolean } }) => !c.meta?.registeredForDustGeneration
  );
  if (unregistered.length > 0) {
    // The signing callback already returns a recipe with one signature per
    // input. Signing again would double-sign and the chain rejects it.
    const recipe = await wallet.registerNightUtxosForDustGeneration(
      unregistered,
      unshieldedKeystore.getPublicKey(),
      (payload) => unshieldedKeystore.signData(payload)
    );
    await wallet.submitTransaction(await wallet.finalizeRecipe(recipe));
  }

  if (dustState.dust.balance(new Date()) === 0n) {
    console.log('  Waiting for DUST…');
    try {
      await Rx.firstValueFrom(
        wallet.state().pipe(
          Rx.throttleTime(5000),
          Rx.filter((s) => s.isSynced && s.dust.balance(new Date()) > 0n),
          Rx.timeout({ first: DUST_WAIT_TIMEOUT_MS })
        )
      );
    } catch {
      console.error('\n  No DUST generated in time. Check the node and the wallet balance.\n');
      await wallet.stop();
      process.exit(1);
    }
  }
  console.log('  DUST ready.\n');

  /* ---- providers --------------------------------------------------------- */

  const walletProvider = {
    getCoinPublicKey: () => shieldedSecretKeys.coinPublicKey,
    getEncryptionPublicKey: () => shieldedSecretKeys.encryptionPublicKey,
    async balanceTx(tx: unknown, ttl?: Date) {
      const recipe = await wallet.balanceUnboundTransaction(
        tx as never,
        { shieldedSecretKeys, dustSecretKey },
        { ttl: ttl ?? new Date(Date.now() + 30 * 60 * 1000) }
      );
      return wallet.finalizeRecipe(recipe);
    },
    submitTx: (tx: unknown) => wallet.submitTransaction(tx as never),
  };

  const zkConfigProvider = new NodeZkConfigProvider(zkConfigPath);
  const password =
    process.env.PRIVATE_STATE_PASSWORD?.trim() || 'CipherNet-Deploy-Private-State-1';

  const providers = {
    privateStateProvider: levelPrivateStateProvider({
      privateStateStoreName: 'ciphernet-deploy-state',
      accountId: address.toString(),
      privateStoragePasswordProvider: () => password,
    }),
    publicDataProvider: indexerPublicDataProvider(netConfig.indexer, netConfig.indexerWS),
    zkConfigProvider,
    proofProvider: httpClientProofProvider(netConfig.proofServer, zkConfigProvider),
    walletProvider,
    midnightProvider: walletProvider,
  };

  /* ---- deploy ------------------------------------------------------------ */

  const artifacts = await import(pathToFileURL(contractEntry).href);
  const compiledContract = CompiledContract.make(CONTRACT_NAME, artifacts.Contract).pipe(
    // CredentialRegistry takes all circuit arguments as public parameters and
    // declares no witnesses, so there is nothing to supply here.
    CompiledContract.withVacantWitnesses,
    CompiledContract.withCompiledFileAssets(zkConfigPath)
  );

  console.log('  Deploying…');
  // DUST balance is a time-projection; the tx builder spends only what the next
  // block's timestamp accounts for, so a fresh registration needs a moment.
  await new Promise((r) => setTimeout(r, 6000));

  let deployed;
  for (let attempt = 1; attempt <= 20; attempt += 1) {
    try {
      deployed = await deployContract(providers as never, {
        compiledContract: compiledContract as never,
        args: [],
        privateStateId: PRIVATE_STATE_ID,
        initialPrivateState: {},
      } as never);
      break;
    } catch (error) {
      const message = `${(error as Error)?.message ?? ''} ${(error as { cause?: Error })?.cause?.message ?? ''}`;
      const dustShortage =
        message.includes('Not enough Dust') ||
        message.includes('Insufficient Funds') ||
        message.includes('could not balance dust');

      if (!dustShortage) {
        await wallet.stop();
        throw error;
      }
      if (attempt === 20) {
        console.error('\n  Not enough DUST after 20 attempts.\n');
        await wallet.stop();
        process.exit(1);
      }
      console.log(`  Still generating DUST (attempt ${attempt}/20), retrying in 5s…`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }

  const contractAddress = deployed!.deployTxData.public.contractAddress;
  console.log(`\n  Deployed.\n\n  Contract Address: ${contractAddress}\n`);

  const state = loadState();
  saveState({
    ...state,
    deployments: {
      ...state.deployments,
      [network]: { address: contractAddress, deployedAt: new Date().toISOString() },
    },
  });

  await wallet.stop();

  // Wire it into .env.local and the README in one step, so the two can't drift.
  const wire = spawnSync(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', 'set:contract', '--', contractAddress],
    { stdio: 'inherit', env: { ...process.env, MIDNIGHT_NETWORK: network } }
  );
  if (wire.status !== 0) {
    console.log(`  Could not auto-wire the address. Run:\n    npm run set:contract -- ${contractAddress}\n`);
  }

  console.log('  Next: vercel env add NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS production, then vercel --prod\n');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
