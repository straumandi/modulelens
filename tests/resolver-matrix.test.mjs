import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { handle, admission, capability } from '../packages/adapters/worker.mjs';
const workspace = fileURLToPath(new URL('..', import.meta.url));
const tools = {
  typescript: path.join(
    workspace,
    process.env.MODULELENS_MATRIX_TYPESCRIPT ?? 'fixtures/demo/node_modules/typescript',
  ),
  vite: path.join(
    workspace,
    process.env.MODULELENS_MATRIX_VITE ?? 'fixtures/demo/node_modules/vite',
  ),
};
function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens matrix ü ')));
  const put = (name, content) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(
      path.join(root, name),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  };
  put('package.json', { name: 'matrix-app', version: '1.0.0', type: 'module' });
  put('src/main.ts', "import 'conditional';\n");
  put('src/main.cjs', "require('conditional');\n");
  put('tsconfig.json', {
    compilerOptions: { module: 'NodeNext', moduleResolution: 'NodeNext', target: 'ES2022' },
  });
  for (const [name, dir] of Object.entries(tools)) {
    fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
    fs.symlinkSync(fs.realpathSync(dir), path.join(root, 'node_modules', name));
  }
  const ask = (specifier, contexts = ['typescript', 'vite', 'node'], extra = {}) =>
    handle({ root, importer: 'src/main.ts', specifier, contexts, ...extra });
  return { root, put, ask, close: () => fs.rmSync(root, { recursive: true, force: true }) };
}
test('the version gate runs releases close to a tested one and rejects the rest before executing them', async () => {
  for (const [tool, version, expected] of [
    ['typescript', '5.9.3', 'verified'],
    ['typescript', '6.0.3', 'verified'],
    ['typescript', '7.1.2', 'verified'],
    ['typescript', '5.9.2', 'unverified'],
    ['typescript', '7.1.30', 'unverified'],
    ['typescript', '7.0.2', null],
    ['typescript', '5.90.3', null],
    ['typescript', '7.1.3-beta', null],
    ['typescript', '7.1', null],
    ['vite', '7.3.8', 'verified'],
    ['vite', '8.4.5', 'verified'],
    ['vite', '8.3.7', 'unverified'],
    ['vite', '8.4.6', 'unverified'],
    ['vite', '7.4.0', null],
    ['vite', '8.5.0', null],
    ['node', 'v24.24.0', 'verified'],
    ['node', 'v24.24.1', 'unverified'],
    ['node', 'v24.25.0', 'unverified'],
    ['node', 'v24.0.0', 'unverified'],
    ['node', 'v22.16.0', 'unverified'],
    ['node', 'v22.15.1', null],
    ['node', 'v20.19.0', null],
    ['node', 'v23.11.0', null],
    ['node', 'v25.9.0', null],
    ['node', 'v27.0.0', null],
    ['node', 'v2.4.0', null],
    ['node', 'v240.0.0', null],
    ['node', 'v24.25.0-nightly20261220', null],
    ['node', 'v26.16.0-rc.1', null],
    ['unknown', '1.0.0', null],
  ]) {
    assert.equal(admission(tool, version), expected, `${tool} ${version}`);
    if (tool !== 'node') {
      const refused = capability(tool, version);
      if (expected) assert.equal(refused, null);
      else assert.match(refused, new RegExp(`Unsupported ${tool} `));
    }
  }
  assert.match(capability('vite', '7.3.7', 'cjs'), /ESM mode only/);
  const f = fixture();
  try {
    fs.unlinkSync(path.join(f.root, 'node_modules/typescript'));
    f.put('node_modules/typescript/package.json', {
      name: 'typescript',
      version: '6.1.0',
      main: 'index.cjs',
    });
    f.put('node_modules/typescript/index.cjs', "throw new Error('UNSUPPORTED TOOL EXECUTED');");
    const r = await f.ask('conditional', ['typescript']);
    assert.equal(r.observations[0].status, 'unsupported');
    assert.match(r.observations[0].evidence[0].value, /6\.1\.0/);
    await assert.rejects(
      () => handle({ root: f.root, operation: 'scan' }),
      /Unsupported typescript/,
    );
  } finally {
    f.close();
  }
});
test('an untested patch answers like the tested version and says so', async () => {
  // Two projects: Node caches where a tool was found.
  const original = fixture();
  const f = fixture();
  try {
    for (const project of [original, f]) project.put('src/target.ts', 'export {};');
    const [tested] = (await original.ask('./target.js', ['typescript'])).observations;
    assert.equal(tested.status, 'resolved');
    // An untested Node runtime adds its own note, so look only at the one about TypeScript.
    const noted = tested.evidence.some(
      (e) => e.label === 'Unverified version' && e.value.startsWith('TypeScript '),
    );
    assert.equal(noted, admission('typescript', tested.version) === 'unverified');
    // The real compiler under a patch number that does not exist.
    const link = path.join(f.root, 'node_modules/typescript');
    const real = fs.realpathSync(link);
    const pkg = JSON.parse(fs.readFileSync(path.join(real, 'package.json'), 'utf8'));
    const version = pkg.version.replace(/\d+$/, '999');
    fs.unlinkSync(link);
    fs.cpSync(real, link, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
    // TypeScript 7 finds its native binary in a package next to it.
    for (const name of fs.readdirSync(path.dirname(real)))
      if (!fs.existsSync(path.join(f.root, 'node_modules', name)))
        fs.symlinkSync(
          path.join(path.dirname(real), name),
          path.join(f.root, 'node_modules', name),
        );
    f.put('node_modules/typescript/package.json', { ...pkg, version });
    const [untested] = (await f.ask('./target.js', ['typescript'])).observations;
    const [note] = untested.evidence;
    assert.equal(untested.version, version);
    assert.equal(note.label, 'Unverified version');
    assert.match(note.value, /^TypeScript \d+\.\d+\.999 was not tested with ModuleLens\. Tested/);
    // Traces contain the path of each project.
    const comparable = ({ evidence, ...o }) => ({
      ...o,
      version: undefined,
      evidence: evidence.filter((e) => e.label !== 'Unverified version' && e.kind !== 'trace'),
    });
    assert.deepEqual(comparable(untested), comparable(tested));
    // An error stays the first entry of a failed answer.
    f.put('tsconfig.json', '{ "compilerOptions": { "module": "nonsense" } }');
    const [failed] = (await f.ask('./target.js', ['typescript'])).observations;
    assert.equal(failed.status, 'failed');
    assert.equal(failed.evidence[0].label, 'Resolver response');
    assert.equal(failed.evidence.at(-1).label, 'Unverified version');
  } finally {
    original.close();
    f.close();
  }
});
test('an untested Node release names itself in every answer and in doctor', async () => {
  const f = fixture();
  try {
    f.put('src/target.mjs', 'export {};');
    const status = admission('node', process.version);
    const { observations } = await f.ask('./target.mjs');
    const { tools } = await handle({ root: f.root, operation: 'capabilities' });
    const node = tools.find((t) => t.context === 'node');
    for (const o of observations) {
      assert.equal(o.status, 'resolved', o.context);
      const note = o.evidence.find(
        (e) => e.label === 'Unverified version' && e.value.startsWith('Node '),
      );
      assert.equal(!!note, status === 'unverified', o.context);
      if (note)
        assert.match(note.value, new RegExp(`^Node ${process.versions.node} was not tested`));
    }
    assert.equal(node.status, status === 'verified' ? 'available' : 'unverified');
  } finally {
    f.close();
  }
});
test('native conditional exports, blocked subpaths and declaration/runtime identity', async () => {
  const f = fixture();
  try {
    f.put('node_modules/conditional/package.json', {
      name: 'conditional',
      version: '1.2.3',
      type: 'module',
      exports: {
        '.': {
          types: './index.d.ts',
          browser: './browser.mjs',
          import: './index.mjs',
          require: './index.cjs',
        },
        './blocked': null,
      },
    });
    for (const file of ['index.d.ts', 'index.mjs', 'index.cjs', 'browser.mjs'])
      f.put(
        'node_modules/conditional/' + file,
        file.endsWith('.d.ts')
          ? 'export declare const value: number;'
          : "throw new Error('APPLICATION ENTRY EXECUTED');",
      );
    const esm = await f.ask('conditional');
    assert.ok(
      esm.observations.every((o) => o.status === 'resolved'),
      JSON.stringify(esm),
    );
    assert.match(esm.observations[0].target, /index\.d\.ts$/);
    assert.match(esm.observations[1].target, /browser\.mjs$/);
    assert.match(esm.observations[2].target, /index\.mjs$/);
    const identities = esm.observations.map(
      (o) => o.evidence.find((e) => e.label === 'Package identity')?.value,
    );
    assert.ok(identities[0] && identities.every((id) => id === identities[0]));
    const cjs = await f.ask('conditional', ['node'], { importer: 'src/main.cjs', mode: 'cjs' });
    assert.equal(
      cjs.observations[0].target,
      path.relative(
        f.root,
        createRequire(path.join(f.root, 'src/main.cjs')).resolve('conditional'),
      ),
    );
    const blocked = await f.ask('conditional/blocked', ['typescript', 'node']);
    assert.ok(blocked.observations.every((o) => o.status === 'unresolved'));
  } finally {
    f.close();
  }
});
test('nested importers resolve duplicate packages and symlinked workspace instances without execution', async () => {
  const f = fixture();
  try {
    for (const [prefix, version] of [
      ['', '1.0.0'],
      ['packages/child/', '2.0.0'],
    ]) {
      f.put(prefix + 'src/importer.cjs', "require('duplicate');");
      f.put(prefix + 'node_modules/duplicate/package.json', {
        name: 'duplicate',
        version,
        main: 'index.cjs',
      });
      f.put(prefix + 'node_modules/duplicate/index.cjs', "throw new Error('DO NOT EXECUTE');");
    }
    const a = (await f.ask('duplicate', ['node'], { importer: 'src/importer.cjs', mode: 'cjs' }))
      .observations[0];
    const b = (
      await f.ask('duplicate', ['node'], {
        importer: 'packages/child/src/importer.cjs',
        mode: 'cjs',
      })
    ).observations[0];
    assert.notEqual(a.target, b.target);
    assert.notEqual(
      a.evidence.find((e) => e.label === 'Package identity').value,
      b.evidence.find((e) => e.label === 'Package identity').value,
    );
    f.put('packages/linked/package.json', { name: 'linked', version: '1.0.0', main: 'index.cjs' });
    f.put('packages/linked/index.cjs', "throw new Error('DO NOT EXECUTE');");
    fs.symlinkSync(path.join(f.root, 'packages/linked'), path.join(f.root, 'node_modules/linked'));
    const linked = (await f.ask('linked', ['node'], { mode: 'cjs' })).observations[0];
    assert.equal(linked.target, 'packages/linked/index.cjs');
    assert.match(
      linked.evidence.find((e) => e.label === 'Package identity').value,
      /^packages\/linked\/package.json/,
    );
  } finally {
    f.close();
  }
});
test('Vite virtual/external IDs and plugin/config failures preserve actual capabilities', async () => {
  const f = fixture();
  try {
    f.put(
      'vite.config.mjs',
      "export default {plugins:[{name:'matrix',resolveId(id){if(id==='virtual:demo')return '\\0virtual:demo';if(id==='external:demo')return {id:'https://example.invalid/demo.mjs',external:true};if(id==='plugin:failure')throw new Error('Deliberate resolver failure');}}]};",
    );
    const virtual = (await f.ask('virtual:demo', ['vite'])).observations[0];
    assert.equal(virtual.status, 'resolved');
    assert.equal(virtual.target, 'virtual:virtual:demo');
    // Proves which installed tools answered, so one matrix run cannot silently repeat another.
    const typescript = (await f.ask('conditional', ['typescript'])).observations[0];
    const expected = process.env.MODULELENS_MATRIX_VERSIONS ?? '5.9.3 8.3.8';
    assert.equal(`${typescript.version} ${virtual.version}`, expected);
    assert.ok(virtual.evidence.some((e) => e.value.includes('Virtual ID')));
    const external = (await f.ask('external:demo', ['vite'])).observations[0];
    assert.equal(external.target, 'https://example.invalid/demo.mjs');
    assert.ok(external.evidence.some((e) => e.value.includes('External')));
    assert.equal((await f.ask('plugin:failure', ['vite'])).observations[0].status, 'failed');
    f.put('vite.config.mjs', "throw new Error('Deliberate config failure');");
    assert.equal((await f.ask('absent', ['vite'])).observations[0].status, 'failed');
    assert.ok(
      (await f.ask('definitely-missing-dependency', ['typescript', 'node'])).observations.every(
        (o) => o.status === 'unresolved',
      ),
    );
  } finally {
    f.close();
  }
});
test('scan covers supported literal forms, reports computed/skipped imports and every truncation budget', async () => {
  const f = fixture();
  try {
    f.put(
      'src/forms.cts',
      "import x = require('equals');\nexport * from 'reexport';\nconst a = import('dynamic'); const b = require(`template`);\nconst c = import(variable); require.resolve('not-executed');\ntype T = import('literal-type').Value;\n",
    );
    f.put('generated/ignored.ts', "import 'generated';");
    f.put('src/types.d.mts', "import 'declaration';");
    const scan = await handle({ root: f.root, operation: 'scan' });
    assert.deepEqual(
      scan.imports.map((i) => i.specifier).sort(),
      [
        'conditional',
        'conditional',
        'dynamic',
        'equals',
        'reexport',
        'template',
        'literal-type',
      ].sort(),
    );
    assert.equal(scan.skippedCount, 2);
    assert.deepEqual(scan.skipped.map((s) => s.reason).sort(), ['computed', 'unsupported']);
    f.put('src/broken.ts', "import 'before-error';\nconst a = ;\n");
    const broken = await handle({ root: f.root, operation: 'scan' });
    assert.ok(broken.imports.some((i) => i.specifier === 'before-error' && i.line === 1));
    assert.deepEqual(
      broken.skipped.filter((s) => s.reason === 'syntax').map((s) => s.importer),
      ['src/broken.ts'],
    );
    f.put('src/many.ts', Array.from({ length: 1001 }, (_, n) => `import 'item-${n}';`).join('\n'));
    const capped = await handle({ root: f.root, operation: 'scan' });
    assert.equal(capped.imports.length, 1000);
    assert.equal(capped.limited, true);
    f.put('a/b/c/d/e/f/g/h/i/j/k/l/deep.ts', "import 'too-deep';");
    const deep = await handle({ root: f.root, operation: 'scan' });
    assert.equal(deep.limited, true);
    assert.ok(!deep.imports.some((i) => i.specifier === 'too-deep'));
  } finally {
    f.close();
  }
});
test('extended configuration cannot read outside the authorized project root', async () => {
  const f = fixture();
  const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-config-'));
  try {
    fs.writeFileSync(
      path.join(outer, 'tsconfig.json'),
      '{"compilerOptions":{"moduleResolution":"NodeNext"}}',
    );
    f.put('tsconfig.json', { extends: path.join(outer, 'tsconfig.json') });
    const result = (await f.ask('missing', ['typescript'])).observations[0];
    assert.equal(result.status, 'failed');
    assert.match(result.evidence[0].value, /Extended tsconfig must be inside/);
  } finally {
    f.close();
    fs.rmSync(outer, { recursive: true, force: true });
  }
});
// The layout `npm create vite` generates: tsconfig.json only references the real projects.
test('a solution tsconfig resolves through the referenced project that includes the importer', async () => {
  const f = fixture();
  try {
    f.put('src/lib/money.ts', 'export const money = 1;');
    f.put('tools/build.ts', "import '@/lib/money';");
    f.put('tsconfig.json', {
      files: [],
      references: [{ path: './tsconfig.node.json' }, { path: './tsconfig.app.json' }],
    });
    f.put('tsconfig.node.json', {
      compilerOptions: { module: 'ESNext', moduleResolution: 'bundler' },
      include: ['tools'],
    });
    f.put('tsconfig.app.json', {
      compilerOptions: {
        module: 'ESNext',
        moduleResolution: 'bundler',
        paths: { '@/*': ['./src/*'] },
      },
      include: ['src'],
    });
    const value = (o, label) => o.evidence.find((e) => e.label === label)?.value;
    const app = (await f.ask('@/lib/money', ['typescript'])).observations[0];
    assert.equal(app.status, 'resolved', JSON.stringify(app));
    assert.equal(app.target, 'src/lib/money.ts');
    assert.equal(value(app, 'Configuration'), 'tsconfig.app.json');
    assert.equal(value(app, 'Project reference'), 'tsconfig.json → tsconfig.app.json');
    assert.equal(value(app, 'Path mapping'), '@/* → ./src/*');
    // The alias belongs to the app project only; it must not leak into another project's files.
    const node = (await f.ask('@/lib/money', ['typescript'], { importer: 'tools/build.ts' }))
      .observations[0];
    assert.equal(node.status, 'unresolved');
    assert.equal(value(node, 'Configuration'), 'tsconfig.node.json');
    // No referenced project includes this file, so the nearest configuration stays selected.
    f.put('other/file.ts', "import '@/lib/money';");
    const other = (await f.ask('@/lib/money', ['typescript'], { importer: 'other/file.ts' }))
      .observations[0];
    assert.equal(value(other, 'Configuration'), 'tsconfig.json');
    assert.equal(value(other, 'Project reference'), undefined);
  } finally {
    f.close();
  }
});
test('project references stay inside the root, tolerate cycles and never hide an unread owner', async () => {
  const f = fixture();
  const outer = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-ref-')));
  try {
    fs.writeFileSync(path.join(outer, 'tsconfig.json'), '{"compilerOptions":{"composite":true}}');
    const outside = { path: path.join(outer, 'tsconfig.json') };
    const ask = async (importer = 'src/main.ts') =>
      (await f.ask('missing', ['typescript'], { importer })).observations[0];
    const compilerOptions = { module: 'ESNext', moduleResolution: 'bundler' };
    // A solution cannot answer for a file that only the unread project may include.
    f.put('tsconfig.json', { files: [], references: [outside] });
    const solution = await ask();
    assert.equal(solution.status, 'failed');
    assert.match(solution.evidence[0].value, /must be inside the project/);
    // An ordinary project still answers for its own files, and names the gap for others.
    f.put('tsconfig.json', { compilerOptions, include: ['src'], references: [outside] });
    assert.ok((await ask()).evidence.every((e) => e.label !== 'Unchecked project reference'));
    f.put('other/file.ts', "import 'missing';");
    const other = await ask('other/file.ts');
    assert.equal(other.status, 'unresolved');
    assert.ok(other.evidence.some((e) => e.label === 'Unchecked project reference'));
    // References that point back at each other, or at nothing, end the search.
    f.put('tsconfig.json', { files: [], references: [{ path: './a.json' }, { path: './gone' }] });
    f.put('a.json', { compilerOptions, include: ['a'], references: [{ path: './tsconfig.json' }] });
    assert.equal((await ask()).status, 'unresolved');
  } finally {
    f.close();
    fs.rmSync(outer, { recursive: true, force: true });
  }
});
test('ESM importer URL preserves spaces/non-ASCII/hash and nonexistent files are not resolved', async () => {
  const f = fixture();
  try {
    f.put('src/special # ü.mjs', "import './target # ü.mjs';");
    fs.mkdirSync(path.join(f.root, 'src/directory'));
    const directory = (await f.ask('./directory', ['node'])).observations[0];
    assert.equal(directory.status, 'unresolved');
    assert.ok(directory.evidence.some((e) => e.value.includes('non-file')));
    f.put('src/target # ü.mjs', "throw new Error('DO NOT EXECUTE');");
    const r = (
      await f.ask('./target%20%23%20%C3%BC.mjs', ['node'], { importer: 'src/special # ü.mjs' })
    ).observations[0];
    assert.equal(r.target, 'src/target # ü.mjs');
    assert.equal((await f.ask('./missing.mjs', ['node'])).observations[0].status, 'unresolved');
    const oracle = spawnSync(
      process.execPath,
      [
        '--experimental-import-meta-resolve',
        '--input-type=module',
        '-e',
        'process.stdout.write(import.meta.resolve(process.argv[1],process.argv[2]))',
        './target%20%23%20%C3%BC.mjs',
        new URL('file://' + path.join(f.root, 'src/special%20%23%20%C3%BC.mjs')).href,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(oracle.status, 0, oracle.stderr);
    assert.match(oracle.stdout, /target%20%23%20%C3%BC\.mjs$/);
  } finally {
    f.close();
  }
});
test('Vite resolution opens no network port in the project process', async () => {
  const f = fixture();
  try {
    f.put(
      'vite.config.mjs',
      `export default { plugins: [{
        name: 'port-probe',
        enforce: 'pre',
        resolveId(id) {
          if (id !== 'virtual:ports') return;
          const servers = process.getActiveResourcesInfo().filter((r) => r === 'TCPServerWrap');
          return '\\0listening:' + servers.length;
        },
      }] };`,
    );
    const { observations } = await f.ask('virtual:ports', ['vite']);
    assert.match(JSON.stringify(observations[0]), /listening:0/);
  } finally {
    f.close();
  }
});
