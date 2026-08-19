/**
 * Preflight for deploying `CredentialRegistry` to a Midnight network.
 *
 * This checks everything that has to be in place and then prints the exact
 * command to run. It deliberately does not print a transaction hash or a contract
 * address it did not obtain: deployment needs a funded wallet seed, which belongs
 * in the operator's terminal and not in a repo script.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const network = process.env.MIDNIGHT_NETWORK ?? 'testnet';
const proofServer = process.env.MIDNIGHT_PROOF_SERVER_URI ?? 'http://127.0.0.1:6300';

interface Check {
  label: string;
  ok: boolean;
  hint: string;
}

const manifestPath = path.join(root, 'managed', 'CredentialRegistry.manifest.json');
const manifest = existsSync(manifestPath)
  ? (JSON.parse(await readFile(manifestPath, 'utf8')) as { artifactStatus?: string })
  : null;

let proofServerUp = false;
try {
  const response = await fetch(`${proofServer.replace(/\/$/, '')}/health`, {
    signal: AbortSignal.timeout(3000),
  });
  proofServerUp = response.ok;
} catch {
  proofServerUp = false;
}

const checks: Check[] = [
  {
    label: 'Contract source present',
    ok: existsSync(path.join(root, 'contracts', 'CredentialRegistry.compact')),
    hint: 'contracts/CredentialRegistry.compact is missing.',
  },
  {
    label: 'Compact artifacts compiled',
    ok: manifest?.artifactStatus === 'compiled',
    hint: 'Run `npm run compile:managed` with compactc installed (COMPACT_HOME).',
  },
  {
    label: `Proof server reachable (${proofServer})`,
    ok: proofServerUp,
    hint: 'docker run -p 6300:6300 midnightnetwork/proof-server -- "midnight-proof-server --network testnet"',
  },
  {
    label: 'Deployer seed provided',
    ok: Boolean(process.env.MIDNIGHT_WALLET_SEED),
    hint: 'export MIDNIGHT_WALLET_SEED=<hex seed of a funded wallet>',
  },
  {
    label: 'Indexer endpoint configured',
    ok: Boolean(process.env.MIDNIGHT_INDEXER_URI),
    hint: 'export MIDNIGHT_INDEXER_URI=https://indexer.<network>.midnight.network/api/v1/graphql',
  },
];

console.log(`\nDeployment preflight — network: ${network}\n`);
for (const check of checks) {
  console.log(`  ${check.ok ? '✓' : '✗'} ${check.label}`);
  if (!check.ok) console.log(`      → ${check.hint}`);
}

const blocked = checks.filter((check) => !check.ok);
if (blocked.length > 0) {
  console.error(`\n${blocked.length} prerequisite(s) unmet. Nothing was deployed.\n`);
  process.exitCode = 1;
} else {
  console.log(
    '\nAll prerequisites met. Deploy with the Midnight CLI:\n' +
      `  midnight-cli deploy managed/CredentialRegistry --network ${network}\n\n` +
      'Then put the returned address in NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS so the\n' +
      'frontend starts issuing live circuit calls.\n'
  );
}
