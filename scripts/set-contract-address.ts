/**
 * Wires a deployed contract address through the whole project in one step.
 *
 *   npm run set:contract -- <address>
 *
 * Updates `.env.local` (creating it from `.env.example` if needed) and the
 * Contract Address table in `README.md`. Keeping this in a script rather than a
 * checklist means the README table and the runtime config cannot drift apart —
 * which is exactly how the previous fabricated address survived in the README
 * long after it stopped being true.
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const address = process.argv[2]?.trim();
const network = process.env.MIDNIGHT_NETWORK ?? 'Preprod';

if (!address) {
  console.error(
    'Usage: npm run set:contract -- <address>\n' +
      '  <address> is the contract address printed by your deployment.'
  );
  process.exit(1);
}

// Deliberately permissive: Midnight has used both hex and bech32m contract
// addresses across networks. Reject only what is obviously not an address, so
// this never blocks a legitimate deployment on a format guess.
const looksLikeAddress = /^(0x)?[0-9a-fA-F]{40,}$/.test(address) || /^[a-z0-9]+1[a-z0-9]{20,}$/.test(address);
if (!looksLikeAddress) {
  console.error(
    `"${address}" does not look like a contract address.\n` +
      'Expected a long hex string (optionally 0x-prefixed) or a bech32m address.\n' +
      'Re-run with the exact value your deployment printed.'
  );
  process.exit(1);
}

/* ---- .env.local ---------------------------------------------------------- */

const envPath = path.join(root, '.env.local');
let env = '';
if (existsSync(envPath)) {
  env = await readFile(envPath, 'utf8');
} else if (existsSync(path.join(root, '.env.example'))) {
  env = await readFile(path.join(root, '.env.example'), 'utf8');
  console.log('  created .env.local from .env.example');
}

const KEY = 'NEXT_PUBLIC_MIDNIGHT_CONTRACT_ADDRESS';
env = env.includes(`${KEY}=`)
  ? env.replace(new RegExp(`^${KEY}=.*$`, 'm'), `${KEY}=${address}`)
  : `${env.trimEnd()}\n${KEY}=${address}\n`;

await writeFile(envPath, env, 'utf8');
console.log(`  .env.local     ${KEY}=${address}`);

/* ---- README table -------------------------------------------------------- */

const readmePath = path.join(root, 'README.md');
const readme = await readFile(readmePath, 'utf8');

// Replace whatever currently sits in the Preprod row of the Contract Address
// table, whether that is the placeholder or a previous address.
const rowPattern = new RegExp(`^\\|\\s*${network}\\s*\\|.*\\|\\s*$`, 'im');
if (!rowPattern.test(readme)) {
  console.error(
    `Could not find a "${network}" row in the README Contract Address table.\n` +
      'Add the address manually, or set MIDNIGHT_NETWORK to match the table.'
  );
  process.exit(1);
}

const label = network.charAt(0).toUpperCase() + network.slice(1);
await writeFile(readmePath, readme.replace(rowPattern, `| ${label} | \`${address}\` |`), 'utf8');
console.log(`  README.md      ${network} row -> ${address}`);

console.log(
  '\nDone. Remaining steps:\n' +
    `  1. vercel env add ${KEY} production   # paste the same address\n` +
    '  2. vercel --prod\n' +
    '  3. Confirm the badge on a circuit result reads "On-chain", not "Simulated".\n'
);
