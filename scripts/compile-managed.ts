/**
 * Compiles `contracts/CredentialRegistry.compact` with the Midnight Compact
 * compiler and publishes the artifacts the browser needs.
 *
 * With `compactc` on PATH (or at $COMPACT_HOME/compactc) this runs the real
 * compiler and then copies the ZK artifacts into `public/midnight/` so
 * `FetchZkConfigProvider` can fetch them at runtime.
 *
 * Without it — CI, or a checkout that only needs the UI — the script records the
 * contract's source hash and reports `artifactStatus: "source-only"`. It never
 * writes placeholder circuits or keys: a fake `.zk` file is indistinguishable from
 * a real one at a glance, and the app would then claim capabilities it lacks.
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

function locateCompiler(): string | null {
  const fromEnv = process.env.COMPACT_HOME
    ? path.join(process.env.COMPACT_HOME, 'compactc')
    : null;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['compactc'], {
    encoding: 'utf8',
  });
  if (probe.status === 0) return probe.stdout.trim().split(/\r?\n/)[0];

  return null;
}

const compiler = locateCompiler();
let artifactStatus: 'compiled' | 'source-only' = 'source-only';

await mkdir(managedDir, { recursive: true });

if (compiler) {
  console.log(`[compactc] ${compiler}`);
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  const result = spawnSync(compiler, [contractPath, outputDir], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`compactc exited with code ${result.status ?? 'unknown'}.`);
  }

  // The browser fetches zkir and keys over HTTP via FetchZkConfigProvider, so
  // they have to live under public/.
  await rm(publicDir, { recursive: true, force: true });
  await mkdir(publicDir, { recursive: true });
  for (const dir of ['zkir', 'keys'] as const) {
    const from = path.join(outputDir, dir);
    if (existsSync(from)) {
      await cp(from, path.join(publicDir, dir), { recursive: true });
    }
  }

  artifactStatus = 'compiled';
  console.log(`[compactc] artifacts written to ${path.relative(root, outputDir)}`);
  console.log(`[compactc] zk config published to ${path.relative(root, publicDir)}`);
} else {
  console.warn(
    '[compactc] Compact compiler not found — skipping circuit compilation.\n' +
      '           Install it from https://docs.midnight.network/relnotes/compact and set\n' +
      '           COMPACT_HOME, then re-run `npm run compile:managed` to produce real\n' +
      '           circuits, proving keys and verifier keys.'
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
