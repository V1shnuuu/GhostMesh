/**
 * Compiles `contracts/CredentialRegistry.compact` and publishes the artifacts
 * the browser needs.
 *
 * The toolchain binary is `compact` (the developer-tools wrapper), invoked as
 *   compact compile <source> <output-dir>
 * It is NOT an npm package — `@midnight-ntwrk/compact-compiler` does not exist
 * on the registry. Install it with:
 *   curl --proto '=https' --tlsv1.2 -LsSf \
 *     https://github.com/midnightntwrk/compact/releases/latest/download/compact-installer.sh | sh
 *
 * Without the compiler this records the contract's source hash and reports
 * `artifactStatus: "source-only"`. It never writes placeholder circuits or keys:
 * a fake `.zk` file is indistinguishable from a real one at a glance, and the
 * app would then claim capabilities it lacks.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const contractPath = path.join(root, 'contracts', 'CredentialRegistry.compact');
const managedDir = path.join(root, 'managed');
const outputDir = path.join(managedDir, 'CredentialRegistry');
const publicDir = path.join(root, 'public', 'midnight', 'CredentialRegistry');

const contractSource = await readFile(contractPath, 'utf8');
const sourceHash = createHash('sha256').update(contractSource).digest('hex');

/**
 * Finds the `compact` wrapper. The installer drops it in `~/.compact/bin` and
 * asks the user to add that to PATH, which people routinely skip — so check
 * that location directly before giving up.
 */
function locateCompiler(): string | null {
  const explicit = process.env.COMPACT_HOME
    ? path.join(process.env.COMPACT_HOME, 'bin', 'compact')
    : null;
  if (explicit && existsSync(explicit)) return explicit;

  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['compact'], {
    encoding: 'utf8',
  });
  if (probe.status === 0) {
    const found = probe.stdout.trim().split(/\r?\n/)[0];
    if (found) return found;
  }

  const home = process.env.HOME ?? process.env.USERPROFILE;
  if (home) {
    for (const candidate of [
      path.join(home, '.compact', 'bin', 'compact'),
      path.join(home, '.compact', 'compact'),
    ]) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

const compiler = locateCompiler();
let artifactStatus: 'compiled' | 'source-only' = 'source-only';

await mkdir(managedDir, { recursive: true });

if (compiler) {
  console.log(`[compact] ${compiler}`);
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  const result = spawnSync(compiler, ['compile', contractPath, outputDir], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`compact compile exited with code ${result.status ?? 'unknown'}.`);
  }

  // The browser fetches zkir and keys over HTTP via FetchZkConfigProvider and
  // runtime-imports contract/index.js, so all three have to live under public/.
  // The Node deploy script reads them straight out of managed/ via
  // NodeZkConfigProvider, so it needs no copy.
  await rm(publicDir, { recursive: true, force: true });
  await mkdir(publicDir, { recursive: true });
  for (const dir of ['zkir', 'keys', 'contract'] as const) {
    const from = path.join(outputDir, dir);
    if (existsSync(from)) {
      await cp(from, path.join(publicDir, dir), { recursive: true });
    }
  }

  artifactStatus = 'compiled';
  console.log(`[compact] artifacts written to ${path.relative(root, outputDir)}`);
  console.log(`[compact] zk config published to ${path.relative(root, publicDir)}`);
} else {
  console.warn(
    '[compact] Compact compiler not found — skipping circuit compilation.\n' +
      "           Install it (it is not on npm):\n" +
      "             curl --proto '=https' --tlsv1.2 -LsSf \\\n" +
      '               https://github.com/midnightntwrk/compact/releases/latest/download/compact-installer.sh | sh\n' +
      '           Then re-run `npm run compile:managed` to produce real circuits,\n' +
      '           proving keys and verifier keys.'
  );
}

const manifest = {
  contractName: 'CredentialRegistry',
  source: 'contracts/CredentialRegistry.compact',
  sourceHash,
  generatedAt: new Date().toISOString(),
  artifactStatus,
  compiler: compiler ?? null,
};

await writeFile(
  path.join(managedDir, 'CredentialRegistry.manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
  'utf8'
);
await writeFile(path.join(managedDir, 'CredentialRegistry.sourcehash'), `${sourceHash}\n`, 'utf8');

console.log(`[manifest] sourceHash=${sourceHash}`);
console.log(`[manifest] artifactStatus=${artifactStatus}`);
