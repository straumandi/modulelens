// Adversarial checks for the trust boundaries in docs/engineering/THREAT_MODEL.md.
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
} from '../packages/contracts/generated/validators.js';

const demo = path.join(workspace, 'fixtures/demo');
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors) + ' ' + JSON.stringify(body));
  return body;
};
const client =
  (server) =>
  (url, options = {}) =>
    fetch(server.origin + '/api' + url, {
      ...options,
      headers: {
        Authorization: 'Bearer ' + server.token,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
async function settle(request, id) {
  for (let i = 0; i < 100; i++) {
    const task = valid(validateAnalysisTask, await (await request('/analyses/' + id)).json());
    if (task.status !== 'resolving') return task;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Analysis did not settle.');
}
// Each rejection must be a contract-shaped JSON error the browser can display.
async function rejects(response, status, pattern) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type') ?? '', /application\/json/);
  const body = valid(validateApiError, await response.json());
  if (pattern) assert.match(body.error, pattern);
}

test('credentials, cross-site requests and malformed bodies are rejected as API errors', async () => {
  const server = await startServer(true);
  const request = client(server);
  const bodies = [];
  const analysis = (body, headers = {}) =>
    request('/analyses', { method: 'POST', body: JSON.stringify(body), headers });
  try {
    const sameLength = server.token.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a'));
    await rejects(
      await request('/session', { headers: { Authorization: 'Bearer ' + sameLength } }),
      401,
    );
    await rejects(await request('/session', { headers: { Authorization: server.token } }), 401);
    await rejects(
      await request('/session', { headers: { Authorization: 'Basic ' + server.token } }),
      401,
    );
    for (const site of ['cross-site', 'same-site']) {
      await rejects(await request('/session', { headers: { 'Sec-Fetch-Site': site } }), 403);
    }
    const sibling = server.origin.replace(/:(\d+)$/, (_, p) => ':' + (Number(p) + 1));
    await rejects(await request('/session', { headers: { Origin: sibling } }), 403);
    await rejects(await request('/session', { headers: { Origin: 'null' } }), 403);
    assert.equal(
      (await request('/session', { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status,
      200,
    );

    const good = { importer: 'src/server.ts', specifier: '@/lib/money', contexts: ['node'] };
    await rejects(
      await request('/analyses', { method: 'POST', body: '{"importer":' }),
      400,
      /malformed/,
    );
    await rejects(
      await request('/analyses', {
        method: 'POST',
        body: JSON.stringify(good),
        headers: { 'Content-Type': 'text/plain' },
      }),
      415,
    );
    await rejects(await analysis({ ...good, specifier: 'x'.repeat(17 * 1024) }), 413, /16 KiB/);
    await rejects(await analysis({ ...good, shell: 'rm -rf /' }), 422, /unknown field/);
    await rejects(await analysis({ ...good, mode: 'amd' }), 422);
    await rejects(await analysis({ ...good, contexts: ['bun'] }), 422);
    await rejects(
      await analysis({ ...good, contexts: ['node', 'node'] }),
      400,
      /different contexts/,
    );
    await rejects(await analysis({ ...good, contexts: [] }), 400);
    await rejects(await analysis({ ...good, specifier: 'x\u0000y' }), 400, /control/);
    await rejects(await analysis({ ...good, specifier: '\u001b]0;pwned\u0007' }), 400, /control/);
    await rejects(await analysis({ ...good, importer: 'src/\u202Eevil.ts' }), 400, /control/);
    await rejects(await request('/analyses/' + 'x'.repeat(5000)), 404);

    for (const url of ['/api/session', '/']) {
      const response = await fetch(server.origin + url, {
        headers: { Authorization: 'Bearer ' + server.token },
      });
      bodies.push(await response.text());
      assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
      assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.ok(bodies.every((b) => !b.includes(server.token)));
  } finally {
    server.close();
  }
});

test('live reports redact home-directory paths, including compiler traces', async () => {
  const server = await startServer(true);
  const request = client(server);
  try {
    const start = await request('/analyses', {
      method: 'POST',
      body: JSON.stringify({
        importer: 'src/server.ts',
        specifier: '@modulelens/example-kit',
        contexts: ['typescript', 'node'],
      }),
    });
    const task = await settle(request, valid(validateAnalysisTask, await start.json()).id);
    assert.equal(task.status, 'completed', JSON.stringify(task));
    const text = JSON.stringify(task);
    const traces = task.report.observations
      .flatMap((o) => o.evidence)
      .filter((e) => e.kind === 'trace');
    assert.ok(traces.length > 0, 'the full report keeps compiler traces');
    assert.equal(text.includes(os.homedir()), false, 'home directory must be redacted');
    assert.equal(text.includes(demo), false, 'project root must be redacted');
    assert.equal(text.includes(server.token), false);
  } finally {
    server.close();
  }
});

test('an unavailable Node runtime yields an actionable API error, not a hang', async () => {
  const server = await startServer(true, { PATH: path.join(os.tmpdir(), 'modulelens-no-node') });
  const request = client(server);
  try {
    await rejects(await request('/imports'), 422, /Node is required/);
  } finally {
    server.close();
  }
});

test('scan results stay inside the contract', async () => {
  const server = await startServer(true);
  try {
    valid(validateImportList, await (await client(server)('/imports')).json());
  } finally {
    server.close();
  }
});

// A temporary project whose installed tools come from the demo fixture.
function project(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-trust-')));
  fs.mkdirSync(path.join(dir, 'node_modules'));
  for (const tool of ['typescript', 'vite'])
    fs.symlinkSync(
      fs.realpathSync(path.join(demo, 'node_modules', tool)),
      path.join(dir, 'node_modules', tool),
    );
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}
const cli = (args, env = {}) =>
  spawnSync(binary, args, {
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, NO_COLOR: '1', ...env },
  });

test('secret environment values printed by project tooling are redacted', () => {
  const secret = 'mlens-test-' + 'x'.repeat(24);
  const dir = project({
    'package.json': '{"type":"module"}',
    'src/a.ts': "import './b';\n",
    'vite.config.mjs': 'throw new Error("config saw " + process.env.DEPLOY_TOKEN);\n',
  });
  try {
    const result = cli(
      [
        'explain',
        '--project',
        dir,
        '--file',
        'src/a.ts',
        '--import',
        './b',
        '--contexts',
        'vite',
        '--trust',
        '--json',
      ],
      { DEPLOY_TOKEN: secret },
    );
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout.includes(secret), false);
    assert.match(result.stdout, /config saw \[redacted\]/);
    assert.equal(result.stdout.includes(dir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Control characters other than tab/newline, and Unicode bidirectional overrides.
const unsafeText = (text) =>
  [...text].some((c) => {
    const n = c.codePointAt(0) ?? 0;
    return (
      (n < 32 && n !== 9 && n !== 10) ||
      n === 127 ||
      (n >= 0x202a && n <= 0x202e) ||
      (n >= 0x2066 && n <= 0x2069)
    );
  });
test('terminal output strips control sequences and bidirectional overrides', () => {
  const hostile = '\u001b]0;pwned\u0007evil\u202Ecod.ts';
  const dir = project({
    'package.json': '{"type":"module"}',
    'tsconfig.json': JSON.stringify({
      compilerOptions: { module: 'nodenext', paths: { '@evil': ['./src/' + hostile] } },
    }),
    'src/a.ts': "import '@evil';\n",
    ['src/' + hostile]: 'export {};\n',
  });
  try {
    const result = cli([
      'explain',
      '--project',
      dir,
      '--file',
      'src/a.ts',
      '--import',
      '@evil',
      '--contexts',
      'typescript',
      '--trust',
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /evilcod\.ts/);
    for (const output of [result.stdout, result.stderr]) assert.equal(unsafeText(output), false);
    const rejected = cli([
      'explain',
      '--project',
      dir,
      '--file',
      'src/a.ts',
      '--import',
      'x\u001b[2J',
      '--trust',
    ]);
    assert.equal(rejected.status, 2);
    assert.match(rejected.stderr, /without control characters/);
    assert.equal(rejected.stderr.includes('\u001b'), false);
    const duplicate = cli([
      'explain',
      '--project',
      dir,
      '--file',
      'src/a.ts',
      '--import',
      'x',
      '--contexts',
      'node,node',
      '--trust',
    ]);
    assert.equal(duplicate.status, 2);
    assert.match(duplicate.stderr, /different contexts/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('untrusted session metadata rejects oversized and non-file package manifests', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-metadata-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'untrusted', padding: 'x'.repeat(65536) }),
    );
    const server = await startServer(false, {}, dir);
    try {
      const response = await client(server)('/session');
      assert.equal(response.status, 200);
      assert.equal((await response.json()).projectName, path.basename(dir));
      fs.unlinkSync(path.join(dir, 'package.json'));
      fs.symlinkSync('/dev/zero', path.join(dir, 'package.json'));
      const bounded = await client(server)('/session', { signal: AbortSignal.timeout(3000) });
      assert.equal((await bounded.json()).projectName, path.basename(dir));
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
