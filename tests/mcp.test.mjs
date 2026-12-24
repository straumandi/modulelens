// The MCP server as an agent's client sees it, with the demo project's real resolvers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { CURRENT, connect } from './support/mcp.mjs';
import { binary, workspace } from './support/server.mjs';

const demo = path.join(workspace, 'fixtures/demo');
const schemaErrors = (schema, value) => {
  // Strict like the official SDKs: an unknown keyword or number format is an error here.
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true });
  return ajv.validate(schema, value) ? null : ajv.errorsText();
};
const alias = { file: 'src/server.ts', import: '@/lib/money' };
/** A writable copy of the demo that uses its installed tools. */
function copy(files = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens mcp ')));
  const root = path.join(base, 'app');
  fs.cpSync(demo, root, { recursive: true, filter: (from) => !from.includes('node_modules') });
  fs.symlinkSync(path.join(demo, 'node_modules'), path.join(root, 'node_modules'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  return { base, root, remove: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('an agent finds and explains the broken import on both protocol revisions', async () => {
  for (const current of [false, true]) {
    const client = connect(binary, ['--project', demo, '--trust'], { current });
    if (current) {
      const { result } = await client.request('server/discover');
      assert.ok(result.supportedVersions.includes(CURRENT));
      assert.match(result.instructions, /explain_import/);
    } else {
      const info = await client.initialize();
      assert.equal(info.serverInfo.name, 'modulelens');
      assert.match(info.instructions, /explain_import/);
    }
    const { tools } = (await client.request('tools/list')).result;
    // Some clients cannot read a list of types, such as ["string", "null"].
    assert.doesNotMatch(JSON.stringify(tools), /"type":\[|"default":null/);
    const named = Object.fromEntries(tools.map((t) => [t.name, t]));
    assert.deepEqual(Object.keys(named).sort(), [
      'check_imports',
      'check_project',
      'explain_import',
      'list_imports',
      'read_report',
    ]);
    // Project configuration is a program, so these must not claim to be read-only.
    for (const tool of tools)
      assert.equal(
        tool.annotations.readOnlyHint,
        ['check_project', 'read_report'].includes(tool.name),
        tool.name,
      );
    const ask = async (name, args) => {
      assert.equal(schemaErrors(named[name].inputSchema, args), null);
      const answer = await client.call(name, args);
      assert.ok(!answer.isError, JSON.stringify(answer));
      assert.equal(schemaErrors(named[name].outputSchema, answer.structuredContent), null);
      // Clients without structured output read the same answer as text.
      assert.deepEqual(JSON.parse(answer.content[0].text), answer.structuredContent);
      return answer.structuredContent;
    };
    const check = await ask('check_project', {});
    assert.equal(check.trusted, true);
    assert.ok(check.tools.every((t) => t.status === 'available'));

    const list = await ask('list_imports', { path: 'src/server.ts', contains: '@/' });
    assert.deepEqual(list.imports, [{ ...alias, line: 1 }]);
    const short = await ask('list_imports', { limit: 1 });
    assert.equal(short.imports.length + short.omitted, 6);

    const broken = await ask('explain_import', alias);
    assert.equal(broken.rule, 'alias-runtime-gap');
    assert.equal(broken.line, 1);
    assert.deepEqual(
      broken.resolvers.map((r) => [r.context, r.status]),
      [
        ['typescript', 'resolved'],
        ['vite', 'resolved'],
        ['node', 'unresolved'],
      ],
    );
    // The short answer still names the alias, the target and the resolver that failed.
    const [typescript, vite, node] = broken.resolvers;
    assert.deepEqual(typescript.evidence, [{ label: 'Path mapping', value: '@/* → src/*' }]);
    assert.equal(vite.target, 'src/lib/money.ts');
    assert.match(node.evidence[0].value, /ERR_MODULE_NOT_FOUND/);
    assert.ok(!node.evidence[0].value.includes('at Object.'), node.evidence[0].value);
    const detailed = await ask('explain_import', { ...alias, detail: true });
    const parts = (r) => [r.context, r.status, r.target, r.package, r.version];
    assert.deepEqual(broken.resolvers.map(parts), detailed.resolvers.map(parts));
    for (const [i, r] of detailed.resolvers.entries())
      assert.equal(
        r.evidence.length + r.evidenceOmitted,
        broken.resolvers[i].evidence.length + broken.resolvers[i].evidenceOmitted,
        'everything left out is counted',
      );
    assert.ok(JSON.stringify(broken).length * 1.6 < JSON.stringify(detailed).length);
    const browser = await ask('explain_import', { ...alias, contexts: ['typescript', 'vite'] });
    assert.equal(browser.severity, 'success');
    const absent = await ask('explain_import', { ...alias, import: './nope', contexts: ['node'] });
    assert.equal(absent.line, null, 'a text that is not in the file has no line');

    const many = await ask('check_imports', { path: 'src/server.ts' });
    assert.deepEqual([many.checked, many.notChecked, many.incomplete], [4, 0, false]);
    assert.deepEqual(many.problems[0], {
      ...alias,
      line: 1,
      rule: 'alias-runtime-gap',
      unresolved: ['node'],
    });
    assert.ok(
      !many.problems.some((p) => ['node:path', '@modulelens/example-kit'].includes(p.import)),
      'working imports are not listed',
    );
    const clean = await ask('check_imports', { contexts: ['typescript', 'vite'] });
    assert.deepEqual([clean.checked, clean.notChecked, clean.problems], [6, 0, []]);
    assert.deepEqual(await client.close(), { code: 0, stray: [] });
  }
});

test('a missing file extension is named only when the real tools show it', async () => {
  const p = copy({
    'src/plain.js': 'export const plain = 1;',
    'src/entry.ts': "import './plain'; import './lib/amount'; import './nope'; import './lib';",
    'src/old.cts': "import amount = require('./lib/amount');",
  });
  try {
    const client = connect(binary, ['--project', p.root, '--trust']);
    await client.initialize();
    const ask = async (args) => {
      const { structuredContent } = await client.call('explain_import', {
        file: 'src/entry.ts',
        ...args,
      });
      return structuredContent;
    };
    const named = 'Node needs the file extension.';
    const source = await ask({ import: './lib/amount' });
    assert.deepEqual([source.rule, source.title], ['runtime-unresolved', named]);
    assert.match(source.description, /TypeScript and Vite found src\/lib\/amount\.ts\./);
    assert.match(source.nextStep, /depends on how the project is built/);
    const plain = await ask({ import: './plain', contexts: ['vite', 'node'] });
    assert.deepEqual([plain.rule, plain.title], ['runtime-unresolved', named]);
    assert.match(plain.nextStep, /Write "\.\/plain\.js" in the import/);
    // The suggested import is the one that Node finds.
    const fixed = await ask({ import: './plain.js', contexts: ['vite', 'node'] });
    assert.equal(fixed.severity, 'success');

    for (const args of [
      { import: './nope' },
      { import: './lib' },
      { import: '@/lib/amount' },
      { import: '@modulelens/example-kit/missing' },
      { import: './lib/amount', contexts: ['typescript', 'vite'] },
      { import: './lib/amount', contexts: ['node'] },
      { import: './lib/amount', contexts: ['typescript', 'node'], mode: 'cjs' },
      { file: 'src/old.cts', import: './lib/amount', contexts: ['typescript', 'node'] },
    ])
      assert.notEqual((await ask(args)).title, named, JSON.stringify(args));

    // A catch-all path mapping never applies to a relative import.
    const config = JSON.parse(fs.readFileSync(path.join(p.root, 'tsconfig.json'), 'utf8'));
    config.compilerOptions.paths['*'] = ['./types/*'];
    fs.writeFileSync(path.join(p.root, 'tsconfig.json'), JSON.stringify(config));
    assert.equal((await ask({ import: './lib/amount' })).title, named);
    await client.close();
  } finally {
    p.remove();
  }
});

test('one check gives the same verdicts as asking for every import', async () => {
  const p = copy({
    'src/a.js': "import './b.js'; import './gone.js'; export * from './b'; import('./lib');",
    'src/b.js': 'export const b = 1;',
    'src/old.cjs': "require('./b'); require('./gone');",
    'src/bundled.ts': "import x = require('./lib/amount'); import './lib/amount';",
  });
  try {
    const client = connect(binary, ['--project', p.root, '--trust']);
    await client.initialize();
    const ask = async (name, args) => {
      const answer = await client.call(name, args);
      assert.ok(!answer.isError, JSON.stringify(answer));
      return answer.structuredContent;
    };
    for (const contexts of [['typescript', 'node'], ['node'], ['typescript', 'vite', 'node']]) {
      const { problems, checked, notChecked } = await ask('check_imports', { contexts });
      const { imports } = await ask('list_imports', {});
      assert.equal(checked + notChecked, imports.length);
      const listed = (i) =>
        problems.find((x) => x.line === i.line && x.file === i.file && x.import === i.import);
      let seen = 0;
      for (const item of imports) {
        const found = listed(item);
        const mode = item.file === 'src/old.cjs' || found?.mode === 'cjs' ? 'cjs' : undefined;
        const single = await ask('explain_import', {
          file: item.file,
          import: item.import,
          contexts,
          mode,
        });
        const unresolved = single.resolvers.filter((r) => r.status === 'unresolved');
        const label = JSON.stringify([contexts, item]);
        assert.deepEqual(
          found?.unresolved ?? [],
          unresolved.map((r) => r.context),
          label,
        );
        if (found) assert.equal(found.rule, single.rule, label);
        if (found) seen += 1;
      }
      assert.equal(seen, problems.length, 'every problem belongs to one listed import');
      assert.ok(seen > 0);
    }
    // `cjs` finds extensionless files in Node, and never applies to files that are always ESM.
    const cjs = await ask('check_imports', {
      path: 'src/bundled.ts',
      contexts: ['node'],
      mode: 'cjs',
    });
    assert.deepEqual(
      cjs.problems.map((x) => x.mode),
      ['cjs', 'cjs'],
      'Node adds .js, not .ts',
    );
    await client.close();
  } finally {
    p.remove();
  }
});

test('the tool list and the answers stay small', async () => {
  const client = connect(binary, ['--project', demo, '--trust']);
  await client.initialize();
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
  const answer = async (...call) => (await client.call(...call)).structuredContent;
  // Room for the tool versions and Node's own message, which differ between machines.
  for (const [what, size, limit] of [
    ['tools/list', bytes((await client.request('tools/list')).result.tools), 13_600],
    ['check_project', bytes(await answer('check_project')), 500],
    ['list_imports', bytes(await answer('list_imports')), 450],
    ['explain_import', bytes(await answer('explain_import', alias)), 1_700],
    ['check_imports', bytes(await answer('check_imports')), 600],
  ]) {
    assert.ok(
      size <= limit,
      `${what} is ${size} bytes, the limit is ${limit}. Shorten it, or raise the limit and give the reason in the pull request.`,
    );
  }
  await client.close();
});

test('without --trust no tool can run project code', async () => {
  const p = copy({ 'vite.config.mjs': "import fs from 'node:fs'; fs.writeFileSync('ran', '');" });
  try {
    const client = connect(binary, ['--project', p.root]);
    assert.match((await client.initialize()).instructions, /without --trust/);
    const { tools } = (await client.request('tools/list')).result;
    assert.deepEqual(tools.map((t) => t.name).sort(), ['check_project', 'read_report']);
    const check = await client.call('check_project');
    assert.equal(check.structuredContent.trusted, false);
    assert.match(check.structuredContent.nextStep, /Ask the user/);
    // Calling a tool that is not listed, or asking for trust in a call, must not help.
    assert.ok((await client.call('explain_import', alias)).error);
    assert.ok((await client.call('list_imports')).error);
    assert.ok((await client.call('check_imports')).error);
    assert.equal((await client.call('check_project', { trust: true })).isError, true);
    assert.equal((await client.close()).code, 0);
    assert.ok(!fs.existsSync(path.join(p.root, 'ran')), 'the Vite configuration did not run');

    // The same calls do run it once a person has registered the server with --trust.
    const trusted = connect(binary, ['--project', p.root, '--trust']);
    await trusted.initialize();
    await trusted.call('explain_import', { ...alias, contexts: ['vite'] });
    await trusted.close();
    assert.ok(fs.existsSync(path.join(p.root, 'ran')), 'the check above can detect a run');
  } finally {
    p.remove();
  }
});

test('refused calls stay inside the project, name the reason and reveal no secret', async () => {
  const token = 'synthetic-token-51b7';
  const p = copy({
    'vite.config.mjs': 'throw new Error("config saw " + process.env.DEPLOY_TOKEN);',
    'broken.json': 'TOKEN=do-not-repeat',
  });
  try {
    fs.writeFileSync(path.join(p.base, 'outside.ts'), "import 'kit';");
    fs.symlinkSync(path.join(p.base, 'outside.ts'), path.join(p.root, 'link.ts'));
    if (process.platform !== 'win32') execFileSync('mkfifo', [path.join(p.root, 'pipe.ts')]);
    const client = connect(binary, ['--project', p.root, '--trust'], {
      env: { DEPLOY_TOKEN: token },
    });
    await client.initialize();
    const outside = path.join(p.base, 'outside.ts');
    for (const [name, args, reason] of [
      ['read_report', { path: '../outside.ts' }, /outside the project/],
      ['read_report', { path: outside }, /outside the project/],
      ['read_report', { path: 'link.ts' }, /outside the project/],
      ['read_report', { path: 'pipe.ts' }, /not a regular file/],
      ['read_report', { path: 'missing.json' }, /could not be opened/],
      ['read_report', { path: 'broken.json' }, /not a ModuleLens report/],
      ['explain_import', { file: '../outside.ts', import: 'kit' }, /outside the project/],
      ['explain_import', { file: 'link.ts', import: 'kit' }, /outside the project/],
      ['explain_import', { file: 'pipe.ts', import: 'kit' }, /not a regular file/],
      ['explain_import', { ...alias, import: '' }, /import specifier/],
      ['explain_import', { ...alias, contexts: [] }, /one to three/],
      ['explain_import', { ...alias, contexts: ['bun'] }, /unknown variant/],
      ['explain_import', { ...alias, contexts: ['vite'], mode: 'cjs' }, /^mode applies to/],
      ['explain_import', { ...alias, trust: true }, /unknown field/],
      ['list_imports', { folder: 'src' }, /unknown field/],
      ['check_imports', { path: '../outside.ts' }, /outside the project/],
      ['check_imports', { path: '..' }, /outside the project/],
      ['check_imports', { path: outside }, /outside the project|relative/],
      ['check_imports', { path: 'link.ts' }, /outside the project/],
      ['check_imports', { path: 'pipe.ts' }, /not a regular file/],
      ['check_imports', { path: 'missing' }, /could not be opened/],
      ['check_imports', { path: 'broken.json' }, /JavaScript or TypeScript file/],
      ['check_imports', { contexts: [] }, /one to three/],
      ['check_imports', { contexts: ['vite'], mode: 'cjs' }, /^mode applies to/],
      ['check_imports', { trust: true }, /unknown field/],
    ]) {
      const result = await client.call(name, args);
      const label = JSON.stringify([name, args]);
      assert.equal(result.isError, true, label);
      const text = result.content[0].text;
      assert.match(text, reason, label);
      assert.ok(!text.includes('do-not-repeat') && !text.includes(p.root), text);
    }
    // A tool that fails is an answer about the tool, not an error about the import.
    const failed = await client.call('explain_import', alias);
    const vite = failed.structuredContent.resolvers.find((r) => r.context === 'vite');
    assert.equal(vite.status, 'failed');
    const text = JSON.stringify(failed);
    assert.ok(text.includes('config saw [redacted]') && !text.includes(token), text);
    const { structuredContent: none } = await client.call('check_imports', { path: 'src' });
    assert.deepEqual([none.checked, none.notChecked], [0, 6], 'a failed tool checked nothing');
    assert.deepEqual([none.gaps[0].context, none.gaps[0].imports], ['vite', 6]);
    assert.match(none.gaps[0].reason, /config saw \[redacted\]/);
    client.raw('this is not JSON\n');
    assert.ok(!(await client.call('check_project')).isError, 'still serving after a bad line');
    assert.equal((await client.close()).code, 0);
  } finally {
    p.remove();
  }
});

test('a saved report reads the same as the live answer, without its private parts', async () => {
  const p = copy();
  try {
    const saved = spawnSync(
      binary,
      ['explain', '--project', p.root, '--file', alias.file, '--import', alias.import].concat([
        '--trust',
        '--include-source',
        '--include-trace',
        '--output',
        path.join(p.root, 'report.json'),
      ]),
      { encoding: 'utf8' },
    );
    assert.equal(saved.status, 1, saved.stderr);
    const client = connect(binary, ['--project', p.root, '--trust']);
    await client.initialize();
    const live = (await client.call('explain_import', { ...alias, detail: true }))
      .structuredContent;
    const read = (await client.call('read_report', { path: 'report.json' })).structuredContent;
    assert.deepEqual(read, live);
    assert.ok(live.resolvers[0].evidenceOmitted > 0, 'the compiler trace is counted as left out');
    assert.ok(!JSON.stringify(read).includes('TypeScript knows this alias'), 'no source text');
    await client.close();
  } finally {
    p.remove();
  }
});

test('cancelling a call or closing the client stops the project process', async () => {
  const p = copy({
    'vite.config.mjs':
      "import fs from 'node:fs'; fs.writeFileSync('pid', String(process.pid)); await new Promise((r) => setTimeout(r, 60_000));",
  });
  const pidFile = path.join(p.root, 'pid');
  const until = async (label, condition) => {
    for (const end = Date.now() + 20_000; Date.now() < end;) {
      if (condition()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(`Timed out: ${label}`);
  };
  const running = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  try {
    for (const [stop, tool, args] of [
      ['cancel', 'explain_import', { ...alias, contexts: ['vite'] }],
      ['close', 'explain_import', { ...alias, contexts: ['vite'] }],
      ['cancel', 'check_imports', { contexts: ['vite'] }],
    ]) {
      fs.rmSync(pidFile, { force: true });
      const client = connect(binary, ['--project', p.root, '--trust']);
      await client.initialize();
      const call = client.call(tool, args);
      call.catch(() => {});
      await until(
        'the configuration starts',
        () => fs.existsSync(pidFile) && fs.statSync(pidFile).size > 0,
      );
      const pid = Number(fs.readFileSync(pidFile, 'utf8'));
      assert.ok(running(pid));
      if (stop === 'cancel') {
        client.cancel();
        await until('the cancelled process stops', () => !running(pid));
        assert.ok(!(await client.call('check_project')).isError, 'still serving after a cancel');
      }
      const { code } = await client.close();
      assert.equal(code, 0, stop);
      await until('the process stops with the client', () => !running(pid));
    }
  } finally {
    p.remove();
  }
});

test('every command and option in the agent documentation exists', () => {
  const help = new Map();
  const options = (command) => {
    if (!help.has(command)) {
      const result = spawnSync(binary, [command, '--help'], { encoding: 'utf8' });
      assert.equal(result.status, 0, `modulelens ${command} is documented but does not exist`);
      help.set(command, result.stdout);
    }
    return help.get(command);
  };
  let checked = 0;
  for (const file of ['skills/modulelens/SKILL.md', 'docs/MCP.md', 'README.md']) {
    const text = fs.readFileSync(path.join(workspace, file), 'utf8').replaceAll('\\\n', ' ');
    for (const [, command, rest] of text.matchAll(/\bmodulelens ([a-z]+)\b([^\n`]*)/g)) {
      // Only lines that are written as commands: in a code block or in backticks.
      const line = `modulelens ${command}${rest}`;
      if (!text.includes(`\`${line}`) && !text.includes(`\n${line}`)) continue;
      const known = options(command);
      for (const [option] of rest.split(/#(?= )/)[0].matchAll(/--[a-z][a-z-]*/g)) {
        assert.ok(known.includes(option), `${file}: ${line}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 5, 'the documentation still contains commands to check');
});
