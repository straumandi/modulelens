// CLI acceptance: option validation, stdout/stderr separation, saved-report round trip and
// first-use diagnostics, run against the real binary and the demo project's installed tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { binary, workspace } from './support/server.mjs';
import {
  validateCapabilities,
  validateReport,
} from '../packages/contracts/generated/validators.js';

const demo = path.join(workspace, 'fixtures/demo');
const cli = (args, { env = {}, cwd = workspace } = {}) =>
  spawnSync(binary, args, {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    // Piped, so the CLI must not style its output; NO_COLOR is deliberately unset here.
    env: { ...process.env, NO_COLOR: '', ...env },
  });
const explain = (...extra) => [
  'explain',
  '--project',
  demo,
  '--file',
  'src/server.ts',
  '--import',
  '@/lib/money',
  '--trust',
  ...extra,
];
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens cli '));
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors));
  return body;
};

test('invalid input fails with exit 2, an actionable stderr message and empty stdout', () => {
  const cases = [
    [['--contexts', 'ts'], /Unknown context "ts"/],
    [['--contexts', 'node,,vite'], /empty entry/],
    [['--contexts', 'node,node'], /different contexts/],
    [['--contexts', 'vite', '--mode', 'cjs'], /Vite client resolution has no CommonJS mode/],
  ];
  const elsewhere = (project) => explain('--json').map((a) => (a === demo ? project : a));
  for (const [args, message] of [
    ...cases.map(([extra, message]) => [[...explain('--json'), ...extra], message]),
    [elsewhere(path.join(demo, 'missing')), /Project folder .*missing could not be opened/],
    [elsewhere(path.join(demo, 'package.json')), /is a file/],
  ]) {
    const extra = args.slice(-3);
    const result = cli(args);
    assert.equal(result.status, 2, `${extra.join(' ')}: ${result.stderr}`);
    assert.equal(result.stdout, '', extra.join(' '));
    assert.match(result.stderr, message);
  }
  const importer = cli([
    'explain',
    '--project',
    demo,
    '--file',
    'src/absent.ts',
    '--import',
    'x',
    '--trust',
    '--json',
  ]);
  assert.equal(importer.status, 2);
  assert.match(importer.stderr, /src\/absent\.ts was not found .*relative to --project/);
  const mode = cli([
    'explain',
    '--project',
    demo,
    '--file',
    'a.mjs',
    '--import',
    'x',
    '--mode',
    'cjs',
  ]);
  assert.equal(mode.status, 2);
  assert.match(mode.stderr, /--mode cjs conflicts with an \.mjs/);
  // Usage errors are validated before the trust gate, so the user learns about them first.
  const untrusted = cli(['explain', '--project', demo, '--file', 'src/absent.ts', '--import', 'x']);
  assert.match(untrusted.stderr, /was not found/);
  const force = cli(['explain', '--project', demo, '--file', 'x', '--import', 'y', '--force']);
  assert.equal(force.status, 2, 'clap usage errors keep exit code 2');
  assert.match(force.stderr, /--output/);
});

test('a saved report reopens offline, unchanged, and visibly distinct from live resolution', () => {
  const dir = scratch();
  const file = path.join(dir, 'money report.json');
  try {
    const live = cli(explain('--output', file));
    assert.equal(live.status, 1, live.stderr);
    assert.equal(live.stdout.includes('\u001b'), false, 'piped output has no ANSI styling');
    assert.match(live.stdout, /import inspection/);
    assert.match(live.stderr, /Saved report to .*source excerpt excluded, compiler trace excluded/);
    const saved = valid(validateReport, JSON.parse(fs.readFileSync(file, 'utf8')));
    assert.deepEqual(saved.source, [], 'source is opt-in');
    assert.equal(
      saved.observations.flatMap((o) => o.evidence).some((e) => e.kind === 'trace'),
      false,
      'traces are opt-in',
    );
    assert.deepEqual(fs.readdirSync(dir), ['money report.json'], 'no temporary files remain');

    // Reopen with no Node on PATH: reading a report cannot run the resolver or project code.
    const empty = path.join(dir, 'empty-path');
    fs.mkdirSync(empty);
    const reopened = cli(['report', file], { env: { PATH: empty }, cwd: dir });
    assert.equal(reopened.status, 1, reopened.stderr);
    assert.match(reopened.stdout, /saved report · offline evidence/);
    assert.match(reopened.stdout, /Project tools were not run/);
    assert.match(reopened.stdout, /The alias stops before the runtime\./);
    const json = cli(['report', file, '--json'], { env: { PATH: empty } });
    assert.equal(json.status, 1);
    assert.deepEqual(JSON.parse(json.stdout), saved);
    assert.equal(json.stderr, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('saving never replaces a file without --force and checks before running tools', () => {
  const dir = scratch();
  const file = path.join(dir, 'report.json');
  try {
    fs.writeFileSync(file, 'keep me');
    // An untrusted request still fails on the destination first: nothing ran.
    const refused = cli([
      'explain',
      '--project',
      demo,
      '--file',
      'src/server.ts',
      '--import',
      'x',
      '--output',
      file,
      '--json',
    ]);
    assert.equal(refused.status, 2);
    assert.equal(refused.stdout, '');
    assert.match(refused.stderr, /already exists\. Choose another name, or pass --force/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'keep me');
    const folder = cli(explain('--output', dir));
    assert.equal(folder.status, 2);
    assert.match(folder.stderr, /is a folder/);
    const replaced = cli(explain('--output', file, '--force', '--include-source', '--json'));
    assert.equal(replaced.status, 1, replaced.stderr);
    const saved = valid(validateReport, JSON.parse(fs.readFileSync(file, 'utf8')));
    assert.ok(saved.source.length > 0, '--include-source keeps the excerpt');
    assert.deepEqual(JSON.parse(replaced.stdout), saved, '--json prints what was saved');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('reopening rejects foreign, newer and tampered reports with exit 2', () => {
  const dir = scratch();
  try {
    const file = path.join(dir, 'report.json');
    assert.equal(cli(explain('--output', file)).status, 1);
    const report = JSON.parse(fs.readFileSync(file, 'utf8'));
    const cases = [
      [{ ...report, schemaVersion: 2 }, /unsupported report schema version 2/],
      [{ ...report, origin: 'live' }, /unknown field `origin`/],
      [{ imports: [], limited: false }, /not a ModuleLens report/],
      [
        { ...report, observations: [report.observations[0], report.observations[0]] },
        /typescript context twice/,
      ],
      [{ ...report, specifier: 'x'.repeat(2049) }, /import specifier is longer than the 2048/],
    ];
    for (const [body, message] of cases) {
      const tampered = path.join(dir, 'tampered.json');
      fs.writeFileSync(tampered, JSON.stringify(body));
      const result = cli(['report', tampered, '--json']);
      assert.equal(result.status, 2, result.stderr);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, message);
    }
    const missing = cli(['report', path.join(dir, 'absent.json')]);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /was not found/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('doctor reports installed resolver capabilities without trust', () => {
  const ready = cli(['doctor', demo, '--json']);
  assert.equal(ready.status, 0, ready.stderr);
  const caps = valid(validateCapabilities, JSON.parse(ready.stdout));
  assert.deepEqual(
    caps.tools.map((t) => `${t.context}:${t.status}`),
    ['typescript:available', 'vite:available', 'node:available'],
  );
  const vite = JSON.parse(
    fs.readFileSync(path.join(demo, 'node_modules/vite/package.json'), 'utf8'),
  );
  assert.equal(caps.tools[1].version, vite.version);
  assert.equal(caps.tools[2].version, process.version);

  const dir = scratch();
  try {
    // No dependencies installed, and a config that would prove execution if it ran.
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"bare"}');
    fs.writeFileSync(
      path.join(dir, 'vite.config.mjs'),
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(path.join(dir, 'executed'))}, '1');`,
    );
    const bare = cli(['doctor', dir]);
    assert.equal(bare.status, 2, 'incomplete tool availability is exit 2');
    assert.match(bare.stdout, /typescript\s+—\s+missing/);
    assert.match(bare.stdout, /TypeScript is not installed for this project\. Install it/);
    assert.match(bare.stdout, /Vite is not installed/);
    assert.equal(fs.existsSync(path.join(dir, 'executed')), false);
    const json = valid(validateCapabilities, JSON.parse(cli(['doctor', dir, '--json']).stdout));
    assert.equal(json.tools.find((t) => t.context === 'vite').status, 'missing');
    // A live analysis reports the missing tool with the same guidance instead of a stack trace.
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src/a.ts'), "import 'kit';\n");
    const partial = cli([
      'explain',
      '--project',
      dir,
      '--file',
      'src/a.ts',
      '--import',
      'kit',
      '--contexts',
      'typescript',
      '--trust',
    ]);
    assert.equal(partial.status, 2);
    assert.match(partial.stdout, /typescript unsupported: TypeScript is not installed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('doctor does not call malformed package-version metadata available', () => {
  const dir = scratch();
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"metadata-fixture"}');
    for (const name of ['typescript', 'vite']) {
      const folder = path.join(dir, 'node_modules', name);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, 'index.js'), 'throw Error("must not execute");');
      fs.writeFileSync(
        path.join(folder, 'package.json'),
        JSON.stringify({
          name,
          main: 'index.js',
          ...(name === 'vite' ? { version: '7.3.7' } : {}),
        }),
      );
    }
    for (const version of [undefined, '', 42, 'unknown']) {
      fs.writeFileSync(
        path.join(dir, 'node_modules/typescript/package.json'),
        JSON.stringify({ name: 'typescript', main: 'index.js', version }),
      );
      const result = cli(['doctor', dir, '--json']);
      assert.equal(result.status, 2, result.stderr);
      const tool = valid(validateCapabilities, JSON.parse(result.stdout)).tools.find(
        (t) => t.context === 'typescript',
      );
      assert.equal(tool.status, 'unsupported');
      assert.equal(tool.version, null);
      assert.match(tool.detail, /valid version metadata/);
    }
    // Doctor applies the same gate as analysis: another patch of a tested minor runs with a note.
    for (const [version, status] of [
      ['5.9.2', 'unverified'],
      ['5.9.3', 'available'],
      ['6.0.3', 'available'],
      ['7.0.2', 'unsupported'],
      ['7.1.2', 'available'],
    ]) {
      fs.writeFileSync(
        path.join(dir, 'node_modules/typescript/package.json'),
        JSON.stringify({ name: 'typescript', main: 'index.js', version }),
      );
      const result = cli(['doctor', dir, '--json']);
      const typescript = valid(validateCapabilities, JSON.parse(result.stdout)).tools.find(
        (t) => t.context === 'typescript',
      );
      assert.equal(typescript.status, status, version);
      if (status !== 'available') assert.match(typescript.detail, /5\.9\.3, 6\.0\.3, 7\.1\.2/);
      if (status === 'unverified')
        assert.match(cli(['doctor', dir]).stdout, /typescript +5\.9\.2 +unverified[^]*not tested/);
    }
    for (const [version, status] of [
      ['7.3.7', 'available'],
      ['7.3.8', 'available'],
      ['8.3.5', 'available'],
      ['7.4.0', 'unsupported'],
      ['8.3.6', 'available'],
      ['8.3.7', 'unverified'],
      ['8.3.8', 'available'],
      ['8.4.0', 'unverified'],
      ['8.5.0', 'unsupported'],
      ['8.4.5', 'available'],
    ]) {
      fs.writeFileSync(
        path.join(dir, 'node_modules/vite/package.json'),
        JSON.stringify({ name: 'vite', main: 'index.js', version }),
      );
      const result = cli(['doctor', dir, '--json']);
      const vite = valid(validateCapabilities, JSON.parse(result.stdout)).tools.find(
        (t) => t.context === 'vite',
      );
      assert.equal(vite.status, status, version);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an import text that is not in the file is named instead of pointing at line 0', () => {
  const result = cli(
    explain('--contexts', 'node').map((a) => (a === '@/lib/money' ? './absent' : a)),
  );
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /src\/server\.ts \(this import is not in the file\)/);
  assert.doesNotMatch(result.stdout, /:0/);
});

test('check lists broken imports and never exits 0 when something was not checked', () => {
  const schema = JSON.parse(cli(['schema', '--contract', 'check']).stdout);
  const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(schema);
  const dir = scratch();
  try {
    fs.cpSync(demo, dir, { recursive: true, filter: (from) => !from.includes('node_modules') });
    fs.symlinkSync(path.join(demo, 'node_modules'), path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'src/computed.ts'), 'const name = "x"; import(name);');
    fs.writeFileSync(path.join(dir, 'src/required.ts'), "import x = require('./server');");
    const check = (...args) => cli(['check', ...args, '--project', dir, '--trust']);
    const json = (...args) => {
      const result = check(...args, '--json');
      return { status: result.status, body: valid(validate, JSON.parse(result.stdout)) };
    };
    const problem = check('src/server.ts');
    assert.equal(problem.status, 1, problem.stderr);
    assert.match(problem.stdout, /src\/server\.ts:1 {2}@\/lib\/money\n +not found by node/);
    assert.match(problem.stdout, /4 checked, 2 with a problem, 0 not checked/);
    assert.equal(json('src/server.ts').status, 1);

    const fine = json('src/client.ts', '--contexts', 'typescript,vite');
    assert.equal(fine.status, 0);
    assert.equal(fine.body.checked, 2);

    // Vite is not asked about require(), so the import stays unknown.
    const unknown = json('src/required.ts', '--contexts', 'typescript,vite');
    assert.deepEqual([unknown.status, unknown.body.checked, unknown.body.notChecked], [2, 0, 1]);
    assert.equal(unknown.body.gaps[0].context, 'vite');
    assert.match(check('src/required.ts').stdout, /Not checked \(1\): vite: /);

    const computed = json('src/computed.ts');
    assert.deepEqual([computed.body.checked, computed.body.notAnalyzed], [0, 1]);
    assert.match(check('src/computed.ts').stdout, /1 computed imports or unreadable files/);

    const untrusted = cli(['check', '--project', dir]);
    assert.deepEqual([untrusted.status, untrusted.stdout], [2, '']);
    assert.match(untrusted.stderr, /--trust/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a session keeps running when nobody reads its start message', async () => {
  const reserved = createServer().listen(0, '127.0.0.1');
  await once(reserved, 'listening');
  const { port } = reserved.address();
  await new Promise((resolve) => reserved.close(resolve));
  // The reader is gone before the program prints, as after `demo | head`.
  const child = spawn(binary, ['demo', '--no-browser', '--port', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.destroy();
  let errors = '';
  child.stderr.on('data', (data) => (errors += data));
  const exited = once(child, 'exit');
  try {
    let status;
    for (let i = 0; i < 100 && !status && child.exitCode === null; i++) {
      status = await fetch(`http://127.0.0.1:${port}/`).then(
        (response) => response.status,
        () => undefined,
      );
      if (!status) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(status, 200, errors);
  } finally {
    child.kill('SIGINT');
  }
  const [code] = await exited;
  assert.equal(code, 0, errors);
});

// `sh` closes the output before the program writes, or allows files of 0 bytes, like a full disk.
const closed = '{ sleep 0.2; "$@"; echo "exit $?" >&2; } | true';
const full = 'trap "" XFSZ; ulimit -f 0; "$@" > "$OUT"; echo "exit $?" >&2';
test('output that nobody reads keeps the exit code; output that cannot be written is a failure', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-output-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const shell = (script, args) =>
    spawnSync('sh', ['-c', script, 'sh', binary, ...args], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, OUT: path.join(dir, 'out') },
    }).stderr;
  const report = path.join(dir, 'report.json');
  assert.equal(cli(explain('--output', report)).status, 1);
  const args = ['report', report];
  for (const extra of [[], ['--json']]) {
    const quiet = shell(closed, [...args, ...extra]);
    assert.match(quiet, /exit 1\n$/);
    assert.doesNotMatch(quiet, /panicked|incomplete/);
    const failed = shell(full, [...args, ...extra]);
    assert.match(failed, /The output is incomplete: [^]*\nexit 2\n$/);
    assert.doesNotMatch(failed, /panicked/);
  }
});
