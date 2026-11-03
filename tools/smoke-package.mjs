// Verifies a release archive the way a user receives it. See docs/RELEASING.md.
//
//   node tools/smoke-package.mjs [target/package/<name>.tar.gz]
//
// Checks the published checksum before running anything, extracts into a directory whose path
// contains spaces and non-ASCII characters, runs from an unrelated working directory with a PATH
// holding only Node (no Rust, pnpm or checkout), and removes the installation afterwards.
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from './package.mjs';
import { fileDigests } from './release-helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const name = 'modulelens';
const archive = path.resolve(
  process.argv[2] ??
    fs
      .readdirSync(path.join(root, 'target/package'))
      .filter((f) => f.endsWith('.tar.gz'))
      .map((f) => path.join(root, 'target/package', f))[0] ??
    '',
);
assert.ok(fs.existsSync(archive), 'Build an archive first: pnpm package');
const base = path.basename(archive, '.tar.gz');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

// 1. Checksum before extraction or execution.
const sums = fs.readFileSync(path.join(path.dirname(archive), `${base}.SHA256SUMS`), 'utf8');
const expected = sums.match(new RegExp(`^([0-9a-f]{64})  ${base}\\.tar\\.gz$`, 'm'))?.[1];
assert.equal(sha256(archive), expected, 'Archive checksum does not match SHA256SUMS.');

const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${name} smoke `)));
const prefix = path.join(sandbox, 'Programme ünd Tools');
const cwd = path.join(sandbox, 'some other project');
const home = path.join(sandbox, 'home');
for (const dir of [prefix, cwd, home]) fs.mkdirSync(dir, { recursive: true });
const steps = [];
const step = (label) => steps.push(label) && console.log(`  ✓ ${label}`);
try {
  const extracted = spawnSync('tar', ['-xzf', archive, '-C', prefix], { encoding: 'utf8' });
  assert.equal(extracted.status, 0, extracted.stderr);
  const install = path.join(prefix, base);
  const bin = path.join(install, 'bin', name);
  const listing = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).sort();
  const before = listing(install);
  const originalFiles = fileDigests(install);
  const readme = fs.readFileSync(path.join(install, 'README.md'), 'utf8');
  for (const match of readme.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const link = match[1];
    if (/^(https?:|mailto:|#)/.test(link)) continue;
    assert.ok(
      fs.existsSync(path.resolve(install, link.split('#')[0])),
      `Packaged README link missing: ${link}`,
    );
  }
  for (const file of [
    'LICENSE',
    'README.md',
    'THIRD_PARTY_NOTICES.md',
    'sbom.cdx.json',
    `share/${name}/web/index.html`,
    `share/${name}/adapters/worker.mjs`,
    `share/${name}/demo/node_modules/typescript/package.json`,
    `share/${name}/demo/node_modules/vite/package.json`,
  ])
    assert.ok(fs.existsSync(path.join(install, file)), `Archive is missing ${file}`);
  assert.equal(
    before.some((f) => f.includes('._') || f.endsWith('.DS_Store')),
    false,
    'Archive contains macOS metadata files.',
  );
  const binary = fs.readFileSync(bin);
  assert.equal(binary.includes(Buffer.from(root)), false, 'Binary embeds the build checkout path.');
  if (os.homedir().length > 1)
    assert.equal(
      binary.includes(Buffer.from(os.homedir() + '/')),
      false,
      'Binary embeds the build home.',
    );
  // Every shipped file, not only the binary: a release audit found pnpm .bin shims in the demo
  // carrying the build checkout path. The checkout path is unique and checked everywhere. The
  // home directory is not checked inside prebuilt third-party native addons (*.node): on CI it is
  // /home/runner/, which addons built on GitHub's own runners also contain.
  const checkout = Buffer.from(root.replace(/\/$/, ''));
  const buildHome = os.homedir().length > 1 ? Buffer.from(os.homedir() + '/') : null;
  for (const file of before) {
    const full = path.join(install, file);
    if (!fs.lstatSync(full).isFile()) continue;
    const bytes = fs.readFileSync(full);
    assert.equal(bytes.includes(checkout), false, `${file} embeds the build checkout path.`);
    if (buildHome && !file.endsWith('.node'))
      assert.equal(bytes.includes(buildHome), false, `${file} embeds the build home directory.`);
  }
  step(`checksum, layout and ${before.length} files; no build-machine paths in any file`);

  // Node is a documented prerequisite. Rust, pnpm, the checkout and asset overrides are not available.
  const nodeOnly = path.join(sandbox, 'node only');
  fs.mkdirSync(nodeOnly);
  fs.symlinkSync(process.execPath, path.join(nodeOnly, 'node'));
  const env = {
    // Only Node: system directories can hold pnpm, cargo or other tools on some hosts.
    PATH: nodeOnly,
    HOME: home,
    NO_COLOR: '1',
    LANG: process.env.LANG ?? 'C.UTF-8',
  };
  const cli = (args, timeout = 60_000) =>
    spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout });
  for (const tool of ['cargo', 'pnpm', 'npm', 'docker'])
    assert.notEqual(spawnSync(tool, ['--version'], { env }).status, 0, `${tool} is reachable`);

  const versionOut = cli(['--version']);
  assert.equal(versionOut.status, 0, versionOut.stderr);
  assert.equal(versionOut.stdout.trim(), `${name} ${version}`);
  const help = cli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Node\.js 22\.16/);
  const schema = cli(['schema', '--contract', 'report']);
  assert.equal(schema.status, 0);
  assert.equal(JSON.parse(schema.stdout).title, 'Report');
  step('--version, --help and schema JSON');

  const demo = path.join(install, `share/${name}/demo`);
  const explain = cli([
    'explain',
    '--project',
    demo,
    '--file',
    'src/server.ts',
    '--import',
    '@/lib/money',
    '--trust',
    '--json',
  ]);
  assert.equal(explain.status, 1, explain.stderr);
  const report = JSON.parse(explain.stdout);
  assert.equal(report.finding.ruleId, 'alias-runtime-gap');
  assert.deepEqual(
    report.observations.map((o) => `${o.context}:${o.status}`),
    ['typescript:resolved', 'vite:resolved', 'node:unresolved'],
  );
  assert.equal(explain.stdout.includes(prefix), false, 'Report leaks the install path.');
  const kit = JSON.parse(
    cli([
      'explain',
      '--project',
      demo,
      '--file',
      'src/server.ts',
      '--import',
      '@modulelens/example-kit',
      '--trust',
      '--json',
    ]).stdout,
  );
  assert.equal(kit.finding.ruleId, 'expected-type-runtime-pair');
  const scan = cli(['scan', demo, '--trust', '--json']);
  assert.equal(scan.status, 0, scan.stderr);
  assert.equal(JSON.parse(scan.stdout).imports.length, 6);
  step('real TypeScript/Vite/Node workflow on the bundled demo (explain, scan)');

  const doctor = cli(['doctor', demo, '--json']);
  assert.equal(doctor.status, 0, doctor.stderr);
  const caps = JSON.parse(doctor.stdout);
  const demoTool = (tool) =>
    JSON.parse(fs.readFileSync(path.join(demo, `node_modules/${tool}/package.json`), 'utf8'))
      .version;
  assert.deepEqual(
    caps.tools.map((t) => `${t.context}:${t.status}:${t.version}`),
    [
      `typescript:available:${demoTool('typescript')}`,
      `vite:available:${demoTool('vite')}`,
      `node:available:${process.version}`,
    ],
  );
  const bare = cli(['doctor', cwd]);
  assert.equal(bare.status, 2, 'missing tools are incomplete availability');
  assert.match(bare.stdout, /TypeScript is not installed for this project/);
  step('doctor reports the installed adapter and runtime capabilities');

  const saved = path.join(cwd, 'money report.json');
  const save = cli([
    'explain',
    '--project',
    demo,
    '--file',
    'src/server.ts',
    '--import',
    '@/lib/money',
    '--trust',
    '--output',
    saved,
  ]);
  assert.equal(save.status, 1, save.stderr);
  assert.match(save.stderr, /Saved report to/);
  const savedReport = JSON.parse(fs.readFileSync(saved, 'utf8'));
  assert.deepEqual(savedReport.source, [], 'saved reports exclude source by default');
  // Reopening needs neither Node nor the project: run it with an empty PATH.
  const noTools = path.join(sandbox, 'no tools');
  fs.mkdirSync(noTools);
  const reopen = spawnSync(bin, ['report', saved], {
    cwd,
    env: { ...env, PATH: noTools },
    encoding: 'utf8',
  });
  assert.equal(reopen.status, 1, reopen.stderr);
  assert.match(reopen.stdout, /saved report · offline evidence/);
  assert.match(reopen.stdout, /Project tools were not run/);
  const again = cli([
    'explain',
    '--project',
    demo,
    '--file',
    'src/server.ts',
    '--import',
    'x',
    '--trust',
    '--output',
    saved,
  ]);
  assert.equal(again.status, 2);
  assert.match(again.stderr, /already exists/);
  const missing = cli([
    'explain',
    '--project',
    path.join(cwd, 'absent'),
    '--file',
    'a.ts',
    '--import',
    'x',
    '--json',
  ]);
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /could not be opened/);
  fs.rmSync(saved);
  step('report save/reopen round trip and actionable error exits');

  await new Promise((resolve, reject) => {
    const child = spawn(bin, ['demo', '--no-browser'], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('demo did not start: ' + err));
    }, 20_000);
    child.stderr.on('data', (d) => (err += d));
    child.stdout.on('data', async (d) => {
      out += d;
      const match = out.match(/http:\/\/127\.0\.0\.1:\d+\/#session=[a-f0-9-]+/);
      if (!match || child.started) return;
      child.started = true;
      clearTimeout(timer);
      try {
        const url = new URL(match[0]);
        const token = url.hash.slice('#session='.length);
        const page = await (await fetch(url.origin + '/')).text();
        assert.match(page, /<div id="root">/);
        const headers = { Authorization: 'Bearer ' + token };
        const session = await (await fetch(url.origin + '/api/session', { headers })).json();
        assert.equal(session.projectName, '@modulelens/demo');
        assert.equal(session.trusted, true);
        const imports = await (await fetch(url.origin + '/api/imports', { headers })).json();
        assert.equal(imports.imports.length, 6);
        child.once('exit', () => resolve());
        child.kill('SIGINT');
      } catch (error) {
        child.kill('SIGKILL');
        reject(error);
      }
    });
    child.once('error', reject);
  });
  step('packaged demo serves the UI and an authenticated live session');

  // A read-only installation (for example under /usr/local) must still work.
  spawnSync('chmod', ['-R', 'a-w', install]);
  const readonly = cli([
    'explain',
    '--project',
    demo,
    '--file',
    'src/server.ts',
    '--import',
    '@/lib/money',
    '--contexts',
    'typescript,vite',
    '--trust',
    '--json',
  ]);
  spawnSync('chmod', ['-R', 'u+w', install]);
  assert.equal(readonly.status, 0, readonly.stderr || readonly.stdout);
  // Vite leaves an empty node_modules/.vite-temp in any project whose config it bundles.
  const viteTemp = `share/${name}/demo/node_modules/.vite-temp`;
  const after = listing(install).filter((f) => f !== viteTemp);
  if (fs.existsSync(path.join(install, viteTemp)))
    assert.deepEqual(
      fs.readdirSync(path.join(install, viteTemp)),
      [],
      'Vite left temporary files.',
    );
  assert.deepEqual(after, before, 'Running the tool changed the installation.');
  assert.deepEqual(
    fileDigests(install),
    originalFiles,
    'Running the tool rewrote an installed file.',
  );
  step('read-only installation works and is left unchanged');

  fs.rmSync(install, { recursive: true, force: true });
  assert.equal(fs.existsSync(install), false);
  assert.deepEqual(fs.readdirSync(home), [], 'The tool wrote into the home directory.');
  step('uninstall by removing the directory leaves no files in HOME');
  console.log(
    `\n${base}: ${steps.length} smoke checks passed on ${os.platform()}-${os.arch()} with Node ${process.version}.`,
  );
} finally {
  spawnSync('chmod', ['-R', 'u+w', sandbox]);
  fs.rmSync(sandbox, { recursive: true, force: true });
}
