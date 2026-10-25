// Watch mode against the real CLI server, installed TypeScript/Node resolvers and a temporary
// project that is edited, renamed and deleted while the session runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { binary, startServer, workspace } from './support/server.mjs';
import {
  validateAnalysisTask,
  validateApiError,
  validateImportList,
  validateWatchStatus,
} from '../packages/contracts/generated/validators.js';

const demo = path.join(workspace, 'fixtures/demo');
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors) + ' ' + JSON.stringify(body));
  return body;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function project() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens watch ')));
  const put = (name, content) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(
      path.join(root, name),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  };
  put('package.json', { name: 'watched-app', version: '1.0.0', type: 'module' });
  put('tsconfig.json', {
    compilerOptions: {
      module: 'ESNext',
      moduleResolution: 'Bundler',
      target: 'ES2022',
      baseUrl: '.',
      paths: { '@/*': ['src/*'] },
    },
    include: ['src'],
  });
  put('src/main.ts', "import { money } from '@/lib/money';\nimport kit from 'kit';\n");
  put('src/lib/money.ts', 'export const money = 1;\n');
  put('packages/kit/package.json', { name: 'kit', type: 'module', exports: './a.js' });
  put('packages/kit/a.js', 'export default 1;\n');
  put('packages/kit/b.js', 'export default 2;\n');
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.symlinkSync(path.join(root, 'packages/kit'), path.join(root, 'node_modules/kit'));
  fs.symlinkSync(
    fs.realpathSync(path.join(demo, 'node_modules/typescript')),
    path.join(root, 'node_modules/typescript'),
  );
  return { root, put, close: () => fs.rmSync(root, { recursive: true, force: true }) };
}

async function session(root, trusted = true, args = ['--watch']) {
  const server = await startServer(trusted, {}, root, args);
  const request = async (url, options = {}) => {
    const response = await fetch(server.origin + '/api' + url, {
      ...options,
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: 'Bearer ' + server.token,
        'Content-Type': 'application/json',
      },
    });
    return { status: response.status, body: await response.json() };
  };
  const watch = async () => valid(validateWatchStatus, (await request('/watch')).body);
  const waitFor = async (done, what) => {
    for (let i = 0; i < 150; i++) {
      const status = await watch();
      if (done(status)) return status;
      await sleep(100);
    }
    throw new Error('Timed out waiting for ' + what + ': ' + JSON.stringify(await watch()));
  };
  const analyze = async (importer, specifier, contexts) => {
    const start = await request('/analyses', {
      method: 'POST',
      body: JSON.stringify({ importer, specifier, contexts, mode: 'esm' }),
    });
    let task = valid(validateAnalysisTask, start.body);
    for (let i = 0; i < 100 && ['queued', 'resolving'].includes(task.status); i++) {
      await sleep(100);
      task = valid(validateAnalysisTask, (await request('/analyses/' + task.id)).body);
    }
    assert.equal(task.status, 'completed', JSON.stringify(task));
    return task;
  };
  const imports = async () => valid(validateImportList, (await request('/imports')).body);
  return { server, request, watch, waitFor, analyze, imports };
}

test('watch refreshes generations for config, source, rename, deletion and package exports', async () => {
  const fixture = project();
  const s = await session(fixture.root);
  try {
    const first = await s.waitFor((w) => w.state === 'watching', 'the first snapshot');
    assert.equal(first.lastChange, null);
    assert.ok(first.generation >= 1, 'enabling refreshes once');
    const g1 = first.generation;
    const list = await s.imports();
    assert.equal(list.generation, g1);
    assert.deepEqual(
      list.imports.map((i) => `${i.importer} ${i.specifier}`),
      ['src/main.ts @/lib/money', 'src/main.ts kit'],
    );
    const before = await s.analyze('src/main.ts', '@/lib/money', ['typescript']);
    assert.equal(before.generation, g1);
    assert.equal(before.report.observations[0].status, 'resolved');

    // A burst of edits across config and source settles into one generation.
    fixture.put('tsconfig.json', {
      compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', baseUrl: '.' },
    });
    for (let i = 0; i < 5; i++) {
      fixture.put(
        'src/main.ts',
        `import { money } from '@/lib/money';\nimport kit from 'kit';\n// ${i}\n`,
      );
      await sleep(20);
    }
    const changed = await s.waitFor((w) => w.generation > g1, 'the tsconfig change');
    await sleep(1500);
    const settled = await s.watch();
    assert.equal(settled.generation, g1 + 1, JSON.stringify(settled));
    assert.deepEqual(changed.lastChange, {
      paths: ['src/main.ts', 'tsconfig.json'],
      total: 2,
      configuration: true,
    });
    const after = await s.analyze('src/main.ts', '@/lib/money', ['typescript']);
    assert.equal(after.generation, g1 + 1);
    assert.equal(after.report.observations[0].status, 'unresolved');

    // Package exports of a workspace package change Node's target.
    const kitBefore = await s.analyze('src/main.ts', 'kit', ['node']);
    assert.match(kitBefore.report.observations[0].target, /packages\/kit\/a\.js$/);
    fixture.put('packages/kit/package.json', { name: 'kit', type: 'module', exports: './b.js' });
    const exported = await s.waitFor((w) => w.generation > g1 + 1, 'the exports change');
    assert.deepEqual(exported.lastChange?.paths, ['packages/kit/package.json']);
    const kitAfter = await s.analyze('src/main.ts', 'kit', ['node']);
    assert.match(kitAfter.report.observations[0].target, /packages\/kit\/b\.js$/);
    assert.equal(kitAfter.generation, exported.generation);

    // Rename and deletion change import discovery.
    fs.renameSync(path.join(fixture.root, 'src/main.ts'), path.join(fixture.root, 'src/entry.ts'));
    const renamed = await s.waitFor((w) => w.generation > exported.generation, 'the rename');
    assert.deepEqual(renamed.lastChange?.paths, ['src/entry.ts', 'src/main.ts']);
    const relisted = await s.imports();
    assert.equal(relisted.generation, renamed.generation);
    assert.deepEqual([...new Set(relisted.imports.map((i) => i.importer))], ['src/entry.ts']);
    fs.rmSync(path.join(fixture.root, 'src/entry.ts'));
    const deleted = await s.waitFor((w) => w.generation > renamed.generation, 'the deletion');
    assert.equal(deleted.lastChange?.configuration, false);
    assert.deepEqual((await s.imports()).imports, []);

    // Ignored trees do not refresh anything.
    fixture.put('dist/out.js', 'x');
    fixture.put('node_modules/kit-cache/index.js', 'x');
    fixture.put('README.md', 'x');
    await sleep(1800);
    assert.equal((await s.watch()).generation, deleted.generation);

    // Turning watching off stops refreshes; turning it on refreshes once.
    const off = valid(
      validateWatchStatus,
      (await s.request('/watch', { method: 'POST', body: '{"enabled":false}' })).body,
    );
    assert.deepEqual(off, { state: 'off', generation: deleted.generation });
    fixture.put('src/late.ts', "import 'kit';\n");
    await sleep(1500);
    assert.equal((await s.watch()).generation, deleted.generation);
    const on = valid(
      validateWatchStatus,
      (await s.request('/watch', { method: 'POST', body: '{"enabled":true}' })).body,
    );
    assert.equal(on.generation, deleted.generation + 1);
    assert.equal(JSON.stringify(await s.watch()).includes(fixture.root), false);
  } finally {
    s.server.close();
    fixture.close();
  }
});

test('a deleted project root stops watching visibly and shutdown ends the session', async () => {
  const fixture = project();
  const s = await session(fixture.root);
  try {
    const watching = await s.waitFor((w) => w.state === 'watching', 'the first snapshot');
    fixture.close();
    const failed = await s.waitFor((w) => w.state === 'failed', 'the failure');
    assert.equal(failed.generation, watching.generation);
    assert.match(failed.error, /turn watching on again/);
    const exited = new Promise((resolve) => s.server.child.once('exit', resolve));
    s.server.close();
    assert.equal(await exited, 0);
  } finally {
    s.server.child.kill();
  }
});

test(
  'special configuration files do not block watching, disable or shutdown',
  { skip: process.platform === 'win32' },
  async () => {
    const fixture = project();
    for (const name of ['blocked.config.json', 'node_modules/.modules.yaml']) {
      const made = spawnSync('mkfifo', [path.join(fixture.root, name)], { timeout: 5000 });
      assert.equal(made.status, 0);
    }
    const s = await session(fixture.root);
    try {
      const status = await s.waitFor((w) => w.state === 'watching', 'special files to be skipped');
      assert.equal(status.limited, true);
      const off = await s.request('/watch', { method: 'POST', body: '{"enabled":false}' });
      assert.equal(off.body.state, 'off');
      const exited = new Promise((resolve) => s.server.child.once('exit', resolve));
      s.server.close();
      assert.equal(await exited, 0);
    } finally {
      s.server.child.kill('SIGKILL');
      fixture.close();
    }
  },
);

test('watching needs a trusted project and well-formed requests', async () => {
  const fixture = project();
  const s = await session(fixture.root, false, []);
  try {
    assert.deepEqual(await s.watch(), { state: 'off', generation: 0 });
    const denied = await s.request('/watch', { method: 'POST', body: '{"enabled":true}' });
    assert.equal(denied.status, 403);
    valid(validateApiError, denied.body);
    const malformed = await s.request('/watch', { method: 'POST', body: '{"enabled":"yes"}' });
    assert.equal(malformed.status, 422);
    valid(validateApiError, malformed.body);
    const extra = await s.request('/watch', {
      method: 'POST',
      body: '{"enabled":false,"root":"/"}',
    });
    assert.equal(extra.status, 422);
    const cli = spawnSync(binary, ['open', fixture.root, '--watch', '--no-browser'], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(cli.status, 2);
    assert.match(cli.stderr, /--trust/);
  } finally {
    s.server.close();
    fixture.close();
  }
});
