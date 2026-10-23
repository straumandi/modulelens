import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from '../packages/adapters/worker.mjs';
const root = fileURLToPath(new URL('../fixtures/demo', import.meta.url));

test('real project alias resolves in TypeScript/Vite but not native Node', async () => {
  const r = await handle({ root, importer: 'src/server.ts', specifier: '@/lib/money' });
  assert.deepEqual(
    r.observations.map((o) => o.status),
    ['resolved', 'resolved', 'unresolved'],
  );
  assert.equal(r.observations[0].target, 'src/lib/money.ts');
  assert.ok(r.observations[0].evidence.some((e) => e.kind === 'mapping'));
});
test('declarations and JavaScript come from the actual same package', async () => {
  const r = await handle({ root, importer: 'src/server.ts', specifier: '@modulelens/example-kit' });
  assert.match(r.observations[0].target, /index\.d\.ts$/);
  assert.match(r.observations[2].target, /index\.mjs$/);
  assert.equal(r.observations[0].packageName, r.observations[2].packageName);
});
test('native ESM uses the provided importer and checks missing files', async () => {
  const r = await handle({
    root,
    importer: 'src/server.ts',
    specifier: './lib/amount',
    contexts: ['node'],
  });
  assert.equal(r.observations[0].status, 'unresolved');
  assert.ok(r.observations[0].evidence.some((e) => e.value.includes('lib/amount')));
});
test('native CJS chooses the actual require export branch', async () => {
  const r = await handle({
    root,
    importer: 'src/server.ts',
    specifier: '@modulelens/example-kit',
    contexts: ['node'],
    mode: 'cjs',
  });
  assert.match(r.observations[0].target, /index\.cjs$/);
});
test('source traversal is rejected before reading outside the project', async () => {
  await assert.rejects(
    () => handle({ root, importer: '../../README.md', specifier: 'x', contexts: ['node'] }),
    /inside the selected project/,
  );
});
test('a symlinked importer that leaves the project is rejected', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-link-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-outside-'));
  try {
    fs.writeFileSync(path.join(outside, 'secret.ts'), "import 'x';");
    fs.writeFileSync(path.join(dir, 'package.json'), '{}');
    fs.symlinkSync(path.join(outside, 'secret.ts'), path.join(dir, 'link.ts'));
    await assert.rejects(
      () => handle({ root: dir, importer: 'link.ts', specifier: 'x', contexts: ['node'] }),
      /inside the selected project/,
    );
    await assert.rejects(
      () => handle({ root: dir, importer: 'a\0.ts', specifier: 'x', contexts: ['node'] }),
      /inside the selected project/,
    );
    fs.symlinkSync(outside, path.join(dir, 'linked-dir'));
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.symlinkSync(
      fs.realpathSync(path.join(root, 'node_modules/typescript')),
      path.join(dir, 'node_modules/typescript'),
    );
    const scan = await handle({ root: dir, operation: 'scan' });
    assert.deepEqual(scan.imports, [], 'scan must not follow symlinks out of the project');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});
test('AST discovery includes literal imports and reports a bounded scan', async () => {
  const r = await handle({ root, operation: 'scan' });
  assert.equal(r.imports.length, 6);
  assert.ok(r.imports.some((i) => i.specifier === 'node:path' && i.line === 4));
  assert.equal(r.limited, false);
});
test('a read-only project loads its Vite config natively and says so', async (t) => {
  if (process.getuid?.() === 0) return t.skip('root ignores file permissions');
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-readonly-')));
  try {
    fs.cpSync(root, dir, { recursive: true, filter: (src) => !src.includes('node_modules') });
    fs.mkdirSync(path.join(dir, 'node_modules/@modulelens'), { recursive: true });
    for (const name of ['typescript', 'vite', '@modulelens/example-kit'])
      fs.symlinkSync(
        fs.realpathSync(path.join(root, 'node_modules', name)),
        path.join(dir, 'node_modules', name),
      );
    for (const writable of ['node_modules', '.']) fs.chmodSync(path.join(dir, writable), 0o555);
    const r = await handle({
      root: dir,
      importer: 'src/server.ts',
      specifier: '@/lib/money',
      contexts: ['vite'],
    });
    assert.equal(r.observations[0].status, 'resolved', JSON.stringify(r.observations[0]));
    assert.equal(r.observations[0].target, 'src/lib/money.ts');
    assert.ok(r.observations[0].evidence.some((e) => e.label === 'Configuration loader'));
    assert.equal(fs.existsSync(path.join(dir, 'node_modules/.vite-temp')), false);
  } finally {
    for (const writable of ['.', 'node_modules']) fs.chmodSync(path.join(dir, writable), 0o755);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('resolving a package never executes its application entrypoint', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-test-'));
  try {
    fs.mkdirSync(path.join(dir, 'node_modules', 'sentinel'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
    fs.writeFileSync(path.join(dir, 'main.mjs'), "import 'sentinel';");
    fs.writeFileSync(
      path.join(dir, 'node_modules/sentinel/package.json'),
      JSON.stringify({ name: 'sentinel', type: 'module', exports: './index.js' }),
    );
    const marker = path.join(dir, 'executed');
    fs.writeFileSync(
      path.join(dir, 'node_modules/sentinel/index.js'),
      `import fs from 'node:fs';fs.writeFileSync(${JSON.stringify(marker)},'bad');`,
    );
    const r = await handle({
      root: dir,
      importer: 'main.mjs',
      specifier: 'sentinel',
      contexts: ['node'],
    });
    assert.equal(r.observations[0].status, 'resolved');
    assert.equal(fs.existsSync(marker), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
