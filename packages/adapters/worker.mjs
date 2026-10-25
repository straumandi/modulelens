import { stripVTControlCharacters } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire, isBuiltin } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

// One request per process. Project configuration can execute code; the caller
// must establish project trust before invoking this worker.
const stdout = process.stdout.write.bind(process.stdout);
console.log = console.info = (...args) => process.stderr.write(args.join(' ') + '\n');
const LIMIT = 2 * 1024 * 1024;
const normalize = (p) => p.replaceAll(path.sep, '/');
const relative = (root, p) =>
  p && !path.isAbsolute(p) ? p : normalize(path.relative(root, p || root)) || '.';
const within = (root, file) => {
  const rel = path.relative(root, file);
  return !rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel);
};
function checkedFile(root, file) {
  if (typeof file !== 'string' || !file || file.includes('\0'))
    throw new Error('Choose an importing file inside the selected project.');
  // realpath follows symlinks, so a link that points outside the project is rejected too.
  const absolute = fs.realpathSync(path.resolve(root, file));
  if (!within(root, absolute)) throw new Error('The importer must be inside the selected project.');
  if (!fs.statSync(absolute).isFile() || fs.statSync(absolute).size > 256 * 1024)
    throw new Error('Choose a source file smaller than 256 KiB.');
  return absolute;
}
// Keep in sync with package.json engines and the CLI help text.
const NODE_MINIMUM = [22, 16, 0];
const nodeSupported = () => {
  const current = process.versions.node.split('.').map(Number);
  for (let i = 0; i < 3; i++)
    if (current[i] !== NODE_MINIMUM[i]) return current[i] > NODE_MINIMUM[i];
  return true;
};
const toolNames = { typescript: 'TypeScript', vite: 'Vite' };
const missingTool = (name) =>
  new Error(
    `${toolNames[name]} is not installed for this project. Install it as a project dependency to compare ${toolNames[name]} resolution, or exclude it from the comparison.`,
  );
const viteSupported = (version) => Number(version.split('.')[0]) === 7;
const viteUnsupported = (version) =>
  `Vite ${version} is installed. This preview validates Vite 7 only; other versions need adapter verification.`;
function installed(req, name) {
  const entry = req.resolve(name);
  let directory = path.dirname(entry);
  for (let i = 0; i < 12; i++, directory = path.dirname(directory)) {
    const file = path.join(directory, 'package.json');
    if (fs.existsSync(file)) {
      const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (pkg.name === name) return { entry, pkg };
    }
  }
  throw new Error(`Cannot identify installed ${name}.`);
}
const evidence = (label, value, kind = 'observation') => ({ label, value: String(value), kind });
function packageIdentity(target) {
  if (!target || !path.isAbsolute(target)) return null;
  let directory = path.dirname(target);
  for (let i = 0; i < 16; i++, directory = path.dirname(directory)) {
    const file = path.join(directory, 'package.json');
    if (fs.existsSync(file)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (pkg.name) return pkg.name;
      } catch {}
    }
    if (directory === path.dirname(directory)) break;
  }
  return null;
}
function result(context, version, target, root, entries) {
  return {
    context,
    version,
    status: 'resolved',
    target: relative(root, target),
    packageName: packageIdentity(target),
    evidence: entries,
  };
}
function failure(context, error, version = 'unavailable', status = 'unresolved') {
  return {
    context,
    version,
    status,
    target: null,
    packageName: null,
    evidence: [evidence('Resolver response', String(error.message || error).slice(0, 2000))],
  };
}
async function nodeResolve(root, importer, specifier, mode) {
  const version = process.version;
  try {
    let target;
    if (mode === 'cjs') target = createRequire(importer).resolve(specifier);
    else {
      target = await new Promise((resolve, reject) => {
        const code = 'process.stdout.write(import.meta.resolve(process.argv[1],process.argv[2]))';
        const child = spawn(
          process.execPath,
          [
            '--experimental-import-meta-resolve',
            '--input-type=module',
            '--eval',
            code,
            '--',
            specifier,
            pathToFileURL(importer).href,
          ],
          { env: { ...process.env, NODE_OPTIONS: '' }, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let out = '',
          err = '';
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          reject(new Error('Native Node resolution exceeded 5 seconds.'));
        }, 5000);
        child.stdout.on('data', (c) => {
          out += c;
          if (out.length > LIMIT) child.kill('SIGKILL');
        });
        child.stderr.on('data', (c) => {
          if (err.length < 4000) err += c;
        });
        child.once('error', (e) => {
          clearTimeout(timer);
          reject(e);
        });
        child.once('close', (code) => {
          clearTimeout(timer);
          if (code === 0) resolve(out);
          else reject(new Error(stripVTControlCharacters(err).slice(0, 1500)));
        });
      });
      if (target.startsWith('file:')) target = fileURLToPath(target);
    }
    const builtin = isBuiltin(target);
    const entries = [
      evidence(
        'Native API',
        mode === 'cjs'
          ? 'createRequire(importer).resolve(specifier)'
          : 'import.meta.resolve(specifier, importerURL)',
      ),
      evidence('Importer', relative(root, importer)),
      evidence('Runtime mode', mode === 'cjs' ? 'CommonJS' : 'ES modules'),
      evidence('Execution', 'Resolution only. The application module was not loaded.'),
    ];
    if (!builtin && path.isAbsolute(target) && !fs.existsSync(target))
      return {
        ...failure(
          'node',
          new Error(`Node resolved ${relative(root, target)}, but that file does not exist.`),
          version,
        ),
        evidence: [...entries, evidence('File existence', 'Missing: ' + relative(root, target))],
      };
    return result(
      'node',
      version,
      builtin && !target.startsWith('node:') ? 'node:' + target : target,
      root,
      entries,
    );
  } catch (e) {
    return failure('node', e, version);
  }
}
async function typeScriptResolve(root, importer, specifier, req, mode) {
  let tool;
  try {
    tool = installed(req, 'typescript');
  } catch {
    return failure('typescript', missingTool('typescript'), 'not installed', 'unsupported');
  }
  try {
    const ts = req('typescript');
    if (isBuiltin(specifier))
      return {
        context: 'typescript',
        version: ts.version,
        status: 'not_applicable',
        target: null,
        packageName: null,
        evidence: [
          evidence(
            'Scope',
            'Node built-in ambient declarations are not validated by this adapter.',
          ),
        ],
      };
    if (/\.(?:css|scss|sass|less|svg|png|jpg|webp)$/.test(specifier))
      return {
        context: 'typescript',
        version: ts.version,
        status: 'not_applicable',
        target: null,
        packageName: null,
        evidence: [
          evidence(
            'Scope',
            'Bundler assets and their ambient type declarations are not validated by this adapter.',
          ),
        ],
      };
    const config = ts.findConfigFile(path.dirname(importer), ts.sys.fileExists);
    if (config && !within(root, fs.realpathSync(config)))
      throw new Error('The selected tsconfig must be inside the project.');
    const read = config
      ? ts.readConfigFile(config, ts.sys.readFile)
      : { config: { compilerOptions: {} } };
    if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, ' '));
    const parsed = ts.parseJsonConfigFileContent(
      read.config,
      ts.sys,
      config ? path.dirname(config) : root,
    );
    const errors = parsed.errors.filter((e) => e.code !== 18003);
    if (errors.length) throw new Error(ts.flattenDiagnosticMessageText(errors[0].messageText, ' '));
    const trace = [];
    const host = {
      ...ts.sys,
      trace: (message) => {
        if (trace.length < 100) trace.push(evidence('Compiler trace', message, 'trace'));
      },
    };
    const options = { ...parsed.options, traceResolution: true };
    const resolved = ts.resolveModuleName(
      specifier,
      importer,
      options,
      host,
      undefined,
      undefined,
      mode === 'cjs' ? ts.ModuleKind.CommonJS : ts.ModuleKind.ESNext,
    ).resolvedModule;
    const entries = [
      evidence('Configuration', config ? relative(root, config) : 'Compiler defaults'),
      evidence('Resolution mode', mode === 'cjs' ? 'require' : 'import'),
    ];
    for (const [pattern, values] of Object.entries(options.paths || {})) {
      const escaped = pattern
        .split('*')
        .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*');
      if (new RegExp('^' + escaped + '$').test(specifier))
        entries.push(evidence('Path mapping', `${pattern} → ${values.join(', ')}`, 'mapping'));
    }
    if (!resolved)
      return {
        ...failure(
          'typescript',
          new Error('No module target found under the recorded compiler configuration.'),
          ts.version,
        ),
        evidence: [...entries, ...trace],
      };
    return result('typescript', ts.version, resolved.resolvedFileName, root, [
      ...entries,
      ...trace,
    ]);
  } catch (e) {
    return failure('typescript', e, tool.pkg.version, 'failed');
  }
}
async function viteResolve(root, importer, specifier, req) {
  let tool;
  try {
    tool = installed(req, 'vite');
  } catch {
    return failure('vite', missingTool('vite'), 'not installed', 'unsupported');
  }
  let server;
  try {
    if (!viteSupported(tool.pkg.version))
      return failure(
        'vite',
        new Error(viteUnsupported(tool.pkg.version)),
        tool.pkg.version,
        'unsupported',
      );
    const { createServer } = await import(pathToFileURL(tool.entry).href);
    const options = {
      root,
      server: { middlewareMode: true, watch: null, hmr: false },
      appType: 'custom',
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true, include: [] },
    };
    let loader = null;
    try {
      server = await createServer(options);
    } catch (e) {
      // Vite's default loader writes a bundled config to node_modules/.vite-temp. In a read-only
      // project (for example an installed demo) retry with Vite's own native config loader.
      if (!['EACCES', 'EPERM', 'EROFS'].includes(e?.code)) throw e;
      server = await createServer({ ...options, configLoader: 'native' });
      loader = e.code;
    }
    const environment = server.environments?.client;
    if (!environment) throw new Error('The client environment API is unavailable.');
    const resolved = await environment.pluginContainer.resolveId(specifier, importer);
    const entries = [
      evidence('Environment', 'Vite client development'),
      evidence('API', 'client.pluginContainer.resolveId(specifier, importer)'),
      ...(loader
        ? [
            evidence(
              'Configuration loader',
              `native import; the project is not writable for Vite's bundled config (${loader})`,
            ),
          ]
        : []),
      evidence(
        'Configuration',
        server.config.configFile ? relative(root, server.config.configFile) : 'Vite defaults',
      ),
      evidence('Scope', 'Resolution only; build, SSR, and browser execution are not checked.'),
    ];
    if (!resolved)
      return {
        ...failure(
          'vite',
          new Error('The Vite client resolver returned no target.'),
          tool.pkg.version,
        ),
        evidence: entries,
      };
    return result('vite', tool.pkg.version, resolved.id, root, entries);
  } catch (e) {
    return failure('vite', e, tool.pkg.version, 'failed');
  } finally {
    if (server) await server.close();
  }
}
function scan(root) {
  const files = [];
  let inspected = 0;
  const visit = (dir, depth) => {
    if (depth > 10 || files.length > 500 || inspected > 10000) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (files.length > 500 || inspected > 10000) break;
      inspected++;
      if (
        entry.isSymbolicLink() ||
        entry.name.startsWith('.') ||
        ['node_modules', 'dist', 'target', 'coverage', 'build'].includes(entry.name)
      )
        continue;
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(absolute, depth + 1);
      else if (
        /\.(?:[cm]?[jt]sx?)$/.test(entry.name) &&
        !entry.name.includes('.config.') &&
        !entry.name.endsWith('.d.ts') &&
        fs.statSync(absolute).size < 256 * 1024
      )
        files.push(absolute);
    }
  };
  visit(root, 0);
  const imports = [];
  const req = createRequire(path.join(root, 'package.json'));
  const ts = req('typescript');
  for (const file of files.slice(0, 500)) {
    const source = fs.readFileSync(file, 'utf8');
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const add = (node) => {
      if (node && ts.isStringLiteralLike(node)) {
        const loc = ast.getLineAndCharacterOfPosition(node.getStart(ast));
        imports.push({
          id: `${relative(root, file)}:${loc.line + 1}:${node.text}`,
          importer: relative(root, file),
          specifier: node.text,
          line: loc.line + 1,
        });
      }
    };
    const walk = (node) => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      )
        add(node.arguments[0]);
      ts.forEachChild(node, walk);
    };
    walk(ast);
  }
  return { imports: imports.slice(0, 1000), limited: files.length > 500 || inspected > 10000 };
}
// Locates each tool by module resolution and reads its package.json. Nothing from the
// project is loaded, so this runs before trust.
function capabilities(req) {
  const tool = (name, supported, unsupported) => {
    try {
      const { pkg } = installed(req, name);
      if (
        typeof pkg.version !== 'string' ||
        !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(pkg.version)
      ) {
        return {
          context: name,
          status: 'unsupported',
          version: null,
          detail: `The installed ${name} package has no valid version metadata. Reinstall it before analysis.`,
        };
      }
      return supported(pkg.version)
        ? { context: name, status: 'available', version: pkg.version, detail: 'Installed.' }
        : {
            context: name,
            status: 'unsupported',
            version: pkg.version,
            detail: unsupported(pkg.version),
          };
    } catch {
      return { context: name, status: 'missing', version: null, detail: missingTool(name).message };
    }
  };
  return {
    nodeMinimum: NODE_MINIMUM.join('.'),
    tools: [
      tool('typescript', () => true),
      tool('vite', viteSupported, viteUnsupported),
      nodeSupported()
        ? {
            context: 'node',
            status: 'available',
            version: process.version,
            detail: 'Runs the selected Node on PATH.',
          }
        : {
            context: 'node',
            status: 'unsupported',
            version: process.version,
            detail: `Node ${process.version} is older than ${NODE_MINIMUM.join('.')}. Install Node ${NODE_MINIMUM.join('.')} or later and put it first on PATH.`,
          },
    ],
  };
}
export async function handle(request) {
  const root = fs.realpathSync(request.root);
  const req = createRequire(path.join(root, 'package.json'));
  if (request.operation === 'capabilities') return capabilities(req);
  if (!nodeSupported())
    throw new Error(
      `Node ${process.version} is older than ${NODE_MINIMUM.join('.')}. Install Node ${NODE_MINIMUM.join('.')} or later and put it first on PATH.`,
    );
  if (request.operation === 'scan') return scan(root);
  const importer = checkedFile(root, request.importer);
  const specifier = request.specifier;
  if (typeof specifier !== 'string' || specifier.length > 2048 || specifier.includes('\0'))
    throw new Error('Choose an import string of at most 2048 characters.');
  const contexts = request.contexts || ['typescript', 'vite', 'node'];
  const mode = request.mode === 'cjs' || /\.c(?:js|ts)$/.test(importer) ? 'cjs' : 'esm';
  const observations = [];
  for (const context of contexts) {
    if (context === 'typescript')
      observations.push(await typeScriptResolve(root, importer, specifier, req, mode));
    if (context === 'vite') observations.push(await viteResolve(root, importer, specifier, req));
    if (context === 'node') observations.push(await nodeResolve(root, importer, specifier, mode));
  }
  let projectName = path.basename(root);
  try {
    projectName =
      JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).name || projectName;
  } catch {}
  const source = fs.readFileSync(importer, 'utf8').split('\n');
  const line = source.findIndex((s) => s.includes(specifier)) + 1;
  return {
    projectName,
    importer: relative(root, importer),
    specifier,
    line,
    source: source
      .slice(Math.max(0, line - 3), line + 4)
      .map((text, i) => ({ line: Math.max(1, line - 2) + i, text })),
    observations,
  };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input = '';
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > LIMIT) throw new Error('Request too large.');
  }
  try {
    const data = await handle(JSON.parse(input));
    stdout(JSON.stringify({ protocolVersion: 1, data }) + '\n');
  } catch (error) {
    stdout(
      JSON.stringify({ protocolVersion: 1, error: String(error.message || error).slice(0, 2000) }) +
        '\n',
    );
    process.exitCode = 1;
  }
}
