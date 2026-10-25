// Explicitly trusted source-project investigations, separate from synthetic fixtures.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const workspace = path.resolve(import.meta.dirname, '..');
assert.ok(
  process.argv.includes('--trust'),
  'Review the selected repository configs, then pass --trust.',
);
const roots = process.argv
  .filter((arg, i) => i > 1 && arg !== '--trust')
  .map((arg) => fs.realpathSync(arg));
assert.equal(roots.length, 3, 'Supply ModuleLens, RebuildLens and ResourceFitLens source roots.');
const cases = [
  { root: roots[0], importer: 'packages/ui/Inspector.tsx', specifier: 'react' },
  { root: roots[1], importer: 'packages/ui/Inspector.tsx', specifier: '@tanstack/react-query' },
  { root: roots[2], importer: 'packages/ui/Inspector.tsx', specifier: './shared' },
];
const observations = [];
for (const item of cases) {
  const result = spawnSync(
    path.join(workspace, 'target/debug/modulelens'),
    [
      'explain',
      '--project',
      item.root,
      '--file',
      item.importer,
      '--import',
      item.specifier,
      '--contexts',
      'typescript,vite,node',
      '--trust',
      '--json',
    ],
    { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
  );
  assert.ok([0, 1].includes(result.status), result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(
    report.observations.every((o) =>
      ['resolved', 'unresolved', 'not_applicable'].includes(o.status),
    ),
    JSON.stringify(report),
  );
  assert.equal(report.source.length, 0);
  assert.ok(report.observations.every((o) => o.evidence.every((e) => e.kind !== 'trace')));
  observations.push({ project: path.basename(item.root).replace(/-issue\d+$/, ''), report });
}
const evidence = {
  recordedAt: new Date().toISOString(),
  platform: process.platform,
  architecture: process.arch,
  node: process.version,
  boundary:
    'Resolution only; no application modules loaded. Config/tool execution explicitly trusted. Source and trace excluded.',
  investigations: observations,
};
fs.writeFileSync(
  path.join(workspace, 'docs/evidence/resolver-matrix/investigations.json'),
  JSON.stringify(evidence, null, 2) + '\n',
);
console.log('Recorded three real source-project investigations with native resolver evidence.');
