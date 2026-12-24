import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { handle } from '../packages/adapters/worker.mjs';
import { validateRecordedExamples } from '../packages/contracts/generated/validators.js';
const root = fileURLToPath(new URL('..', import.meta.url));
const project = path.join(root, 'fixtures/demo');
const binary =
  process.env.MODULELENS_BINARY ||
  path.join(root, 'target/debug/modulelens' + (process.platform === 'win32' ? '.exe' : ''));
if (!fs.existsSync(binary)) throw new Error('Run cargo build before recording examples.');
const { imports } = await handle({ root: project, operation: 'scan' });
const all = ['typescript', 'vite', 'node'];
const reports = [];
for (const item of imports) {
  for (let mask = 1; mask < 8; mask++) {
    const contexts = all.filter((_, i) => mask & (1 << i));
    const result = spawnSync(
      binary,
      [
        'explain',
        '--project',
        project,
        '--file',
        item.importer,
        '--import',
        item.specifier,
        '--contexts',
        contexts.join(','),
        '--trust',
        '--json',
      ],
      { encoding: 'utf8', timeout: 30000, maxBuffer: 2 * 1024 * 1024 },
    );
    if (![0, 1].includes(result.status))
      throw new Error(result.stderr || 'Could not record fixture.');
    const report = JSON.parse(result.stdout);
    report.id = `recorded-${imports.indexOf(item)}-${mask}`;
    const lines = fs.readFileSync(path.join(project, item.importer), 'utf8').split('\n');
    report.source = lines
      .slice(Math.max(0, item.line - 3), item.line + 3)
      .map((text, i) => ({ line: Math.max(1, item.line - 2) + i, text }));
    reports.push(report);
  }
  console.log('Recorded', item.importer, item.specifier);
}
const recorded = {
  provenance:
    'Recorded from the bundled fixture using actual installed resolver APIs and the Rust explanation engine. No application modules were loaded.',
  recordedAt: new Date().toISOString(),
  imports,
  reports,
};
// ModuleLens itself writes the home folder as `~`, so the workspace can appear in both forms.
const base = root.replace(/\/$/, '');
const text = JSON.stringify(recorded, null, 2)
  .replaceAll(base, '<workspace>')
  .replaceAll(base.replace(os.homedir(), '~'), '<workspace>');
if (text.includes('~/')) throw new Error('The recording contains a path in the home folder.');
if (!validateRecordedExamples(JSON.parse(text))) {
  const [issue] = validateRecordedExamples.errors ?? [];
  throw new Error(
    `Recorded examples do not match the API contract at ${issue?.instancePath || '/'}: ${issue?.message}. Rebuild the CLI and regenerate contracts first.`,
  );
}
fs.writeFileSync(path.join(root, 'packages/contracts/demo.json'), text + '\n');
console.log(
  `Saved ${reports.length} real observations across ${imports.length} imports and all nonempty context selections.`,
);
