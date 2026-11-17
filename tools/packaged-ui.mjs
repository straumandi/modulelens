// Runs the live browser journeys against the packaged binary, so the UI, worker and demo
// assets that users receive are exercised, not only the source checkout. Requires `pnpm package`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyPackageChecksums, verifyEmbeddedInventory } from './release-helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = path.join(root, 'target/package');
const archive = fs.existsSync(dir) && fs.readdirSync(dir).find((f) => f.endsWith('.tar.gz'));
if (!archive) throw new Error('Build an archive first: pnpm package');
const inventory = verifyPackageChecksums(path.join(dir, archive));
const prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-packaged-ui-'));
try {
  const extracted = spawnSync('tar', ['-xzf', path.join(dir, archive), '-C', prefix]);
  if (extracted.status !== 0) throw new Error('Could not extract ' + archive);
  verifyEmbeddedInventory(
    path.join(prefix, archive.replace(/\.tar\.gz$/, '')),
    inventory,
    'modulelens',
    JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version,
  );
  const binary = path.join(prefix, archive.replace(/\.tar\.gz$/, ''), 'bin', 'modulelens');
  const run = spawnSync(
    'pnpm',
    ['exec', 'playwright', 'test', '--grep', '@live', ...process.argv.slice(2)],
    { cwd: root, stdio: 'inherit', env: { ...process.env, MODULELENS_BINARY: binary } },
  );
  process.exitCode = run.status ?? 1;
} finally {
  fs.rmSync(prefix, { recursive: true, force: true });
}
