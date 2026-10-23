import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  validateAnalysisTask,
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
    { status: 'completed', id: 'a', report },
    { status: 'failed', id: 'a', error: 'Resolver timed out.' },
    { status: 'cancelled', id: 'a' },
  ])
    assert.ok(validateAnalysisTask(valid), JSON.stringify(valid));
  for (const invalid of [
    { status: 'completed', id: 'a' },
    { status: 'completed', id: 'a', report: { ...report, schemaVersion: 2 } },
    { status: 'failed', id: 'a' },
    { status: 'resolving', id: 'a', report: null, error: null },
    { status: 'paused', id: 'a' },
    { id: 'a' },
  ])
    assert.equal(validateAnalysisTask(invalid), false, JSON.stringify(invalid));
});
