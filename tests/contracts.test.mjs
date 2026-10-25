import { ContractError, readJson } from '../packages/contracts/response.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  validateAnalysisTask,
  validateWatchStatus,
  validateImportList,
  validateRecordedExamples,
  validateReport,
} from '../packages/contracts/generated/validators.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const binary =
  process.env.MODULELENS_BINARY ||
  path.join(root, 'target/debug/modulelens' + (process.platform === 'win32' ? '.exe' : ''));
const examples = read('packages/contracts/demo.json');
const sample = () => structuredClone(examples.reports.find((r) => r.observations.length === 3));
const cli = (...args) => {
  const result = spawnSync(binary, args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.ok([0, 1].includes(result.status), result.stderr);
  return JSON.parse(result.stdout);
};

test('recorded examples and every recorded report satisfy the generated contract', () => {
  assert.ok(validateRecordedExamples(examples), JSON.stringify(validateRecordedExamples.errors));
  for (const report of examples.reports) assert.ok(validateReport(report), report.id);
});

test('real CLI report and scan output cross the Rust/JavaScript boundary', () => {
  const project = path.join(root, 'fixtures/demo');
  const report = cli(
    'explain',
    '--project',
    project,
    '--file',
    'src/server.ts',
    '--import',
    '@/lib/money',
    '--trust',
    '--json',
  );
  assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
  assert.equal(report.finding.ruleId, 'alias-runtime-gap');
  const scan = cli('scan', project, '--trust', '--json');
  assert.ok(validateImportList(scan), JSON.stringify(validateImportList.errors));
});

test('report schema and API schema describe the same report', () => {
  const report = read('packages/contracts/report.schema.json');
  const api = read('packages/contracts/api.schema.json');
  const { $schema: _, title: __, $defs, ...shape } = report;
  assert.deepEqual(api.$defs.Report, shape);
  for (const [name, definition] of Object.entries($defs))
    assert.deepEqual(api.$defs[name], definition, name);
});

const invalidReports = {
  'unknown report version': (r) => (r.schemaVersion = 2),
  'missing schema version': (r) => delete r.schemaVersion,
  'missing finding field': (r) => delete r.finding.ruleId,
  'unknown top-level field': (r) => (r.extra = true),
  'unknown nested field': (r) => (r.observations[0].mode = 'esm'),
  'invalid resolver status': (r) => (r.observations[0].status = 'maybe'),
  'invalid context': (r) => (r.observations[0].context = 'webpack'),
  'invalid severity': (r) => (r.finding.severity = 'error'),
  'invalid rule': (r) => (r.finding.ruleId = 'made-up-rule'),
  'invalid evidence kind': (r) => (r.observations[0].evidence[0].kind = 'shell'),
  'non-finite line': (r) => (r.line = Number.POSITIVE_INFINITY),
  'fractional line': (r) => (r.line = 1.5),
  'negative line': (r) => (r.line = -1),
  'numeric string line': (r) => (r.line = '1'),
  'oversized specifier': (r) => (r.specifier = 'x'.repeat(2049)),
  'too many observations': (r) => r.observations.push(r.observations[0]),
  'oversized evidence list': (r) =>
    (r.observations[0].evidence = Array.from({ length: 129 }, () => r.observations[0].evidence[0])),
  'oversized evidence value': (r) => (r.observations[0].evidence[0].value = 'x'.repeat(16385)),
  'malformed nested evidence': (r) => (r.observations[0].evidence = { label: 'x' }),
  'null observation': (r) => (r.observations[0] = null),
};
for (const [name, mutate] of Object.entries(invalidReports)) {
  test(`report validation rejects ${name}`, () => {
    const report = sample();
    mutate(report);
    assert.equal(validateReport(report), false);
    assert.ok(validateReport.errors?.length);
  });
}

test('JSON overflow to Infinity is rejected rather than rendered', () => {
  const text = JSON.stringify(sample()).replace(/"line":\d+/, '"line":1e400');
  assert.equal(validateReport(JSON.parse(text)), false);
});

test('analysis states are an exhaustive discriminated union', () => {
  const report = sample();
  for (const valid of [
    { status: 'resolving', id: 'a' },
    { status: 'completed', id: 'a', generation: 0, report },
    { status: 'failed', id: 'a', error: 'Resolver timed out.' },
    { status: 'cancelled', id: 'a' },
  ])
    assert.ok(validateAnalysisTask(valid), JSON.stringify(valid));
  for (const invalid of [
    { status: 'completed', id: 'a' },
    { status: 'completed', id: 'a', report },
    { status: 'completed', id: 'a', generation: -1, report },
    { status: 'completed', id: 'a', generation: 0, report: { ...report, schemaVersion: 2 } },
    { status: 'failed', id: 'a' },
    { status: 'resolving', id: 'a', report: null, error: null },
    { status: 'paused', id: 'a' },
    { id: 'a' },
  ])
    assert.equal(validateAnalysisTask(invalid), false, JSON.stringify(invalid));
});

// Response limits apply while reading, before parsing or retaining the entire body.

test('watch states are an exhaustive discriminated union with bounded changes', () => {
  for (const valid of [
    { state: 'off', generation: 0 },
    { state: 'starting', generation: 1 },
    { state: 'watching', generation: 2, observed: 3, limited: false, lastChange: null },
    {
      state: 'watching',
      generation: 3,
      observed: 3,
      limited: true,
      lastChange: { paths: ['src/a.ts'], total: 1, configuration: false },
    },
    { state: 'failed', generation: 3, error: 'Watching stopped.' },
  ])
    assert.ok(validateWatchStatus(valid), JSON.stringify(valid));
  for (const invalid of [
    { state: 'paused', generation: 0 },
    { state: 'off' },
    { state: 'failed', generation: 1 },
    { state: 'watching', generation: 1, observed: 1, limited: false, lastChange: { paths: [] } },
    {
      state: 'watching',
      generation: 1,
      observed: 1,
      limited: false,
      lastChange: { paths: Array(17).fill('a'), total: 17, configuration: false },
    },
    { state: 'off', generation: 0, root: '/home/user/project' },
  ])
    assert.equal(validateWatchStatus(invalid), false, JSON.stringify(invalid));
});

test('response reader cancels an oversized stream before consuming the rest', async () => {
  let reads = 0;
  let cancelled = false;
  const body = new ReadableStream(
    {
      pull(controller) {
        reads++;
        controller.enqueue(new TextEncoder().encode(' '.repeat(9)));
        if (reads === 10) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  await assert.rejects(readJson(new Response(body), 16), ContractError);
  assert.equal(cancelled, true);
  assert.equal(reads, 2);
  assert.equal(body.locked, false);
});

test('response reader counts UTF-8 bytes and preserves split multibyte text', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify('😀'));
  assert.ok(bytes.length > JSON.stringify('😀').length);
  await assert.rejects(readJson(new Response(bytes), bytes.length - 1), /size limit/);
  const body = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  assert.equal(await readJson(new Response(body), bytes.length), '😀');
});

test('response reader rejects non-JSON and empty bodies with contract errors', async () => {
  await assert.rejects(readJson(new Response('<html>Bad gateway</html>')), ContractError);
  await assert.rejects(readJson(new Response(null)), ContractError);
});

test('line numbers stay within the canonical Rust u32 range', () => {
  const report = structuredClone(examples.reports[0]);
  report.line = 2 ** 32;
  assert.equal(validateReport(report), false);
  report.line = 2 ** 32 - 1;
  assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
  report.source[0].line = 2 ** 32;
  assert.equal(validateReport(report), false);
  assert.equal(
    validateImportList({
      imports: [{ id: 'a', importer: 'a.ts', specifier: 'b', line: 2 ** 32 }],
      limited: false,
    }),
    false,
  );
});
