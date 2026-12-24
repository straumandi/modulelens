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
// Versions that passed the real-tool matrix; expand only with that matrix and the CI pin.
export const supported = Object.freeze({
  node: ['22.21.0', '22.24.0', '24.22.1', '24.24.0', '26.3.0', '26.15.1'],
  typescript: ['5.9.3', '6.0.3', '7.1.2'],
  vite: ['7.3.7', '7.3.8', '8.3.5', '8.3.6', '8.3.8', '8.4.5'],
});
// Keep in sync with package.json engines and the CLI help text.
const NODE_MINIMUM = [22, 16, 0];
const reachesNodeMinimum = (version) => {
  const current = version.split('.').map(Number);
  for (let i = 0; i < 3; i++)
    if (current[i] !== NODE_MINIMUM[i]) return current[i] > NODE_MINIMUM[i];
  return true;
};
/**
 * `unverified`: close to a tested version. It runs, and every answer says so. For TypeScript and
 * Vite that is another patch of a tested minor version. For Node it is any release of a tested
 * major version from the minimum on; the resolver matrix passed on the first and on late ones.
 */
export function admission(tool, version) {
  const number = version.replace(/^v/, '');
  const tested = supported[tool] || [];
  if (tested.includes(number)) return 'verified';
  // Prereleases do not match.
  const [, major, minor] = /^(\d+\.)(\d+\.)\d+$/.exec(number) ?? [];
  if (!major) return null;
  if (tool === 'node' && !reachesNodeMinimum(number)) return null;
  const line = tool === 'node' ? major : major + minor;
  return tested.some((v) => v.startsWith(line)) ? 'unverified' : null;
}
const nodeMajors = [...new Set(supported.node.map((v) => v.split('.')[0]))].join(', ');
const nearby = (tool) =>
  tool === 'node'
    ? `Other releases of Node ${nodeMajors} from ${NODE_MINIMUM.join('.')} on run with a note.`
    : 'Other patch releases of these minor versions run with a note.';
export function capability(tool, version, mode = 'esm') {
  if (!admission('node', process.version))
    return `Resolver runtime Node ${process.versions.node} is not supported. Tested versions: ${supported.node.join(', ')}. ${nearby('node')}`;
  if (!admission(tool, version))
    return `Unsupported ${tool} ${version}. Tested versions: ${supported[tool]?.join(', ') || 'none'}. ${nearby(tool)}`;
  if (tool === 'vite' && mode !== 'esm')
    return 'Vite client development resolution supports ESM mode only; CJS/build/SSR execution is outside this adapter.';
  return null;
}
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
const toolNames = { typescript: 'TypeScript', vite: 'Vite', node: 'Node' };
const missingTool = (name) =>
  new Error(
    `${toolNames[name]} is not installed for this project. Install it as a project dependency to compare ${toolNames[name]} resolution, or exclude it from the comparison.`,
  );
const untested = (name, version) =>
  `${toolNames[name]} ${version.replace(/^v/, '')} was not tested with ModuleLens. Tested versions: ${supported[name].join(', ')}.`;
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
/** Adds a note for each untested tool that took part in this answer. */
function withVersionNotes(observation) {
  if (observation.status === 'unsupported') return observation;
  const used = { [observation.context]: observation.version, node: process.version };
  const notes = Object.entries(used)
    .filter(([name, version]) => admission(name, version) === 'unverified')
    .map(([name, version]) => evidence('Unverified version', untested(name, version)));
  // The first entry of a failure is its error message.
  const all =
    observation.status === 'failed'
      ? [...observation.evidence, ...notes]
      : [...notes, ...observation.evidence];
  return { ...observation, evidence: all };
}
function packageIdentity(root, target) {
  if (!target || !path.isAbsolute(target)) return null;
  let directory = path.dirname(target);
  for (let i = 0; i < 16; i++, directory = path.dirname(directory)) {
    const file = path.join(directory, 'package.json');
    if (fs.existsSync(file)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (pkg.name && typeof pkg.version === 'string')
          return {
            name: pkg.name,
            identity: `${relative(root, fs.realpathSync(file))} @ ${pkg.version}`,
          };
      } catch {}
    }
    if (directory === path.dirname(directory)) break;
  }
  return null;
}
function result(context, version, target, root, entries) {
  const pkg = packageIdentity(root, target);
  return {
    context,
    version,
    status: 'resolved',
    target: relative(root, target),
    packageName: pkg?.name || null,
    evidence: [...entries, ...(pkg ? [evidence('Package identity', pkg.identity)] : [])],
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
/** Asks Node's ES module resolver in a clean process, as the application would start. */
function runNode(code, args, input = '') {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--experimental-import-meta-resolve', '--input-type=module', '--eval', code, '--', ...args],
      { env: { ...process.env, NODE_OPTIONS: '' }, stdio: ['pipe', 'pipe', 'pipe'] },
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
    child.stdin.on('error', () => {}); // A child that stops early reports through its exit code.
    child.stdin.end(input);
  });
}
const askNode = (importer, specifier) =>
  runNode('process.stdout.write(import.meta.resolve(process.argv[1],process.argv[2]))', [
    specifier,
    pathToFileURL(importer).href,
  ]);
/** Asks about many imports in one Node process and returns a function like `askNode`. */
async function askNodeOnce(items) {
  const key = (importer, specifier) => JSON.stringify([specifier, pathToFileURL(importer).href]);
  const keys = [...new Set(items.map((i) => key(i.importer, i.specifier)))];
  let answers;
  try {
    const out = await runNode(
      `let text = '';
      for await (const chunk of process.stdin) text += chunk;
      const answers = JSON.parse(text).map((key) => {
        try { return { target: import.meta.resolve(...JSON.parse(key)) }; }
        catch (error) { return { error: String(error?.message ?? error).slice(0, 300) }; }
      });
      process.stdout.write(JSON.stringify(answers));`,
      [],
      JSON.stringify(keys),
    );
    const list = JSON.parse(out);
    answers = new Map(keys.map((k, i) => [k, list[i]]));
  } catch (error) {
    // Nobody was asked, so no import may be called unresolved.
    const noAnswer = Object.assign(new Error(`Node gave no answer. ${error.message}`), {
      noAnswer: true,
    });
    return () => Promise.reject(noAnswer);
  }
  return async (importer, specifier) => {
    const { target, error } = answers.get(key(importer, specifier));
    if (error !== undefined) throw new Error(error);
    return target;
  };
}
async function nodeResolve(root, importer, specifier, mode, ask = askNode) {
  const version = process.version;
  const unsupported = capability('node', version, mode);
  if (unsupported) return failure('node', unsupported, version, 'unsupported');
  try {
    let target;
    if (mode === 'cjs') target = createRequire(importer).resolve(specifier);
    else {
      target = await ask(importer, specifier);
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
    if (
      !builtin &&
      path.isAbsolute(target) &&
      (!fs.existsSync(target) || !fs.statSync(target).isFile())
    )
      return {
        ...failure(
          'node',
          new Error(
            `Node resolved ${relative(root, target)}, but it is not an existing regular file.`,
          ),
          version,
        ),
        evidence: [
          ...entries,
          evidence('File existence', 'Missing or non-file target: ' + relative(root, target)),
        ],
      };
    return result(
      'node',
      version,
      builtin && !target.startsWith('node:') ? 'node:' + target : target,
      root,
      entries,
    );
  } catch (e) {
    return failure('node', e, version, e.noAnswer ? 'failed' : 'unresolved');
  }
}
// One interface over the two compiler APIs: TypeScript 5/6 run in this process, TypeScript 7
// is a native compiler reached through its own `typescript/sync` client.
async function loadTypeScript(req, root, version) {
  return Number(version.split('.')[0]) >= 7
    ? nativeTypeScript(req, root)
    : classicTypeScript(req('typescript'), root);
}
const outsideConfig = (root, file) => fs.existsSync(file) && !within(root, fs.realpathSync(file));
const EXTENDED_OUTSIDE = 'Extended tsconfig must be inside the selected project.';
function classicTypeScript(ts, root) {
  const flatten = (diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
  return {
    parse(config) {
      const read = config
        ? ts.readConfigFile(config, ts.sys.readFile)
        : { config: { compilerOptions: {} } };
      if (read.error) throw new Error(flatten(read.error));
      const parsed = ts.parseJsonConfigFileContent(
        read.config,
        {
          ...ts.sys,
          readFile(file) {
            if (outsideConfig(root, file)) throw new Error(EXTENDED_OUTSIDE);
            return ts.sys.readFile(file);
          },
        },
        config ? path.dirname(config) : root,
      );
      return {
        options: parsed.options,
        errors: parsed.errors.map((e) => ({ code: e.code, message: flatten(e) })),
        fileNames: parsed.fileNames,
        references: (parsed.projectReferences ?? []).map((r) => ts.resolveProjectReferencePath(r)),
      };
    },
    resolve(specifier, importer, options, mode) {
      const trace = [];
      const { resolvedModule } = ts.resolveModuleName(
        specifier,
        importer,
        { ...options, traceResolution: true },
        { ...ts.sys, trace: (message) => trace.push(message) },
        undefined,
        undefined,
        mode === 'cjs' ? ts.ModuleKind.CommonJS : ts.ModuleKind.ESNext,
      );
      return { target: resolvedModule?.resolvedFileName, trace };
    },
    source(file, text) {
      const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      return { ast, syntax: ast.parseDiagnostics.length > 0 };
    },
    syntax: ts,
    close() {},
  };
}
async function nativeTypeScript(req, root) {
  const load = (name) => import(pathToFileURL(req.resolve(name)).href);
  const [{ API, flattenDiagnosticMessage }, { serverFS }, syntax] = await Promise.all([
    load('typescript/sync'),
    load('typescript/fs'),
    load('typescript/ast'),
  ]);
  let parsing = false;
  let refused = false;
  const { useOS } = serverFS;
  const api = new API({
    cwd: root,
    fs: {
      directoryExists: useOS,
      fileExists: useOS,
      getAccessibleEntries: useOS,
      readFile(file) {
        if (!parsing || !outsideConfig(root, file)) return useOS;
        refused = true;
        return undefined;
      },
      realpath: useOS,
      stat: useOS,
      writeFile: serverFS.error,
      removeFile: serverFS.error,
    },
  });
  return {
    parse(config) {
      if (!config) return { options: {}, errors: [], fileNames: [], references: [] };
      parsing = true;
      refused = false;
      try {
        const parsed = api.parseConfigFile(config);
        if (refused) throw new Error(EXTENDED_OUTSIDE);
        return {
          options: parsed.options,
          errors: parsed.errors.map((e) => ({
            code: e.code,
            message: flattenDiagnosticMessage(e, ' '),
          })),
          fileNames: parsed.fileNames,
          references: (parsed.projectReferences ?? []).map((r) =>
            r.path.endsWith('.json') ? r.path : path.join(r.path, 'tsconfig.json'),
          ),
        };
      } finally {
        parsing = false;
      }
    },
    resolve(specifier, importer, options, mode) {
      const resolver = api.createModuleResolver({ ...options, traceResolution: true });
      try {
        const { resolvedModule, trace } = resolver.resolveModuleName(
          specifier,
          path.dirname(importer),
          mode === 'cjs' ? 1 : 99,
        );
        return { target: resolvedModule?.resolvedFileName, trace: trace ?? [] };
      } finally {
        resolver.dispose();
      }
    },
    source(file, text) {
      const { diagnostics } = api.transpileModule(text, {
        fileName: file,
        reportDiagnostics: true,
      });
      return {
        ast: api.createSourceFile(file, text).sourceFile,
        // Syntax errors are TS1000-TS1999; the field is absent when there are none.
        syntax: !!diagnostics?.some((d) => d.code >= 1000 && d.code < 2000),
      };
    },
    syntax,
    close: () => api.close(),
  };
}
function parseConfig(ts, root, config) {
  if (config && !within(root, fs.realpathSync(config)))
    throw new Error('The selected tsconfig must be inside the project.');
  return { config, ...ts.parse(config) };
}
function findConfig(directory) {
  for (let current = directory; ; current = path.dirname(current)) {
    const file = path.join(current, 'tsconfig.json');
    if (fs.existsSync(file)) return file;
    if (current === path.dirname(current)) return null;
  }
}
const REFERENCED_CONFIG_LIMIT = 64;
// A "solution" tsconfig only lists references; its own options never apply to the importer.
// Like the TypeScript language service, use the referenced project that includes the file.
function configFor(nearest, importer, parse) {
  const first = { ...parse(nearest), via: [] };
  const seen = new Set([path.resolve(nearest)]);
  const queue = [first];
  let unread = null;
  for (let project; (project = queue.shift());) {
    if (project.fileNames.some((file) => path.resolve(file) === importer)) return project;
    for (const reference of project.references) {
      const file = path.resolve(reference);
      if (seen.has(file) || !fs.existsSync(file)) continue;
      if (seen.size > REFERENCED_CONFIG_LIMIT) {
        unread ??= new Error(
          `Only the first ${REFERENCED_CONFIG_LIMIT} referenced projects were checked for this file.`,
        );
        break;
      }
      seen.add(file);
      try {
        queue.push({ ...parse(file), via: [...project.via, project.config] });
      } catch (error) {
        unread ??= error;
      }
    }
  }
  // An unread reference may own the file. A solution has no usable options, so fail instead of
  // guessing; otherwise keep the nearest configuration and say what was not checked.
  if (unread && !first.fileNames.length) throw unread;
  return { ...first, unread };
}
/** The project's TypeScript and Vite, each started at most once for a request. */
function projectTools(root, req) {
  let compiler, vite;
  const configs = new Map();
  return {
    find: (name) => installed(req, name),
    typescript: (version) => (compiler ??= loadTypeScript(req, root, version)),
    parse(ts, file) {
      // An unusable configuration stays unusable, so its error is kept as well.
      if (!configs.has(file)) {
        try {
          configs.set(file, { config: parseConfig(ts, root, file) });
        } catch (error) {
          configs.set(file, { error });
        }
      }
      const { config, error } = configs.get(file);
      if (error) throw error;
      return config;
    },
    vite: (entry) => (vite ??= startVite(root, entry)),
    async close() {
      await compiler?.then(
        (ts) => ts.close(),
        () => {},
      );
      await vite?.then(
        ({ server }) => server.close(),
        () => {},
      );
    },
  };
}
async function typeScriptResolve(root, importer, specifier, tools, mode) {
  let tool;
  try {
    tool = tools.find('typescript');
  } catch {
    return failure('typescript', missingTool('typescript'), 'not installed', 'unsupported');
  }
  try {
    const unsupported = capability('typescript', tool.pkg.version, mode);
    if (unsupported) return failure('typescript', unsupported, tool.pkg.version, 'unsupported');
    const { version } = tool.pkg;
    if (isBuiltin(specifier))
      return {
        context: 'typescript',
        version,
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
        version,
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
    const ts = await tools.typescript(version);
    const nearest = findConfig(path.dirname(importer));
    const project = nearest
      ? configFor(nearest, importer, (file) => tools.parse(ts, file))
      : { ...tools.parse(ts, null), via: [] };
    const { config } = project;
    const errors = project.errors.filter((e) => e.code !== 18003);
    if (errors.length) throw new Error(errors[0].message);
    const { options } = project;
    const resolved = ts.resolve(specifier, importer, options, mode);
    const trace = resolved.trace
      .slice(0, 100)
      .map((message) => evidence('Compiler trace', message, 'trace'));
    const entries = [
      evidence('Configuration', config ? relative(root, config) : 'Compiler defaults'),
      ...(project.via.length
        ? [
            evidence(
              'Project reference',
              [...project.via, config].map((file) => relative(root, file)).join(' → '),
            ),
          ]
        : []),
      ...(project.unread
        ? [evidence('Unchecked project reference', project.unread.message || project.unread)]
        : []),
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
    if (!resolved.target)
      return {
        ...failure(
          'typescript',
          new Error('No module target found under the recorded compiler configuration.'),
          version,
        ),
        evidence: [...entries, ...trace],
      };
    return result('typescript', version, resolved.target, root, [...entries, ...trace]);
  } catch (e) {
    return failure('typescript', e, tool.pkg.version, 'failed');
  }
}
async function startVite(root, entry) {
  const { createServer } = await import(pathToFileURL(entry).href);
  const options = {
    root,
    // `hmr: false` alone still opens Vite's websocket port (24678) on every interface.
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: 'custom',
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true, include: [] },
  };
  try {
    return { server: await createServer(options), loader: null };
  } catch (e) {
    // Vite's default loader writes a bundled config to node_modules/.vite-temp. In a read-only
    // project (for example an installed demo) retry with Vite's own native config loader.
    if (!['EACCES', 'EPERM', 'EROFS'].includes(e?.code)) throw e;
    return { server: await createServer({ ...options, configLoader: 'native' }), loader: e.code };
  }
}
async function viteResolve(root, importer, specifier, tools, mode) {
  let tool;
  try {
    tool = tools.find('vite');
  } catch {
    return failure('vite', missingTool('vite'), 'not installed', 'unsupported');
  }
  try {
    const unsupported = capability('vite', tool.pkg.version, mode);
    if (unsupported) return failure('vite', unsupported, tool.pkg.version, 'unsupported');
    const { server, loader } = await tools.vite(tool.entry);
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
    const virtual = resolved.id.startsWith('\0');
    entries.push(
      evidence(
        'Resolution kind',
        resolved.external
          ? 'External; loading is not checked'
          : virtual
            ? 'Virtual ID; not a filesystem path'
            : 'Client resolver target',
      ),
    );
    entries.push(evidence('Native resolved ID', JSON.stringify(resolved.id)));
    return result(
      'vite',
      tool.pkg.version,
      virtual ? `virtual:${resolved.id.slice(1)}` : resolved.id,
      root,
      entries,
    );
  } catch (e) {
    return failure('vite', e, tool.pkg.version, 'failed');
  }
}
const isSource = (name) => /\.(?:[cm]?[jt]sx?)$/.test(name);
/**
 * Finds literal imports in a file, or in the source files of a folder. `cjs` marks imports that
 * are written as `require()`.
 */
async function discover(root, tools, start = root) {
  const files = [];
  let inspected = 0,
    limited = false,
    skippedCount = 0;
  const skipped = [];
  const notice = (file, line, reason) => {
    skippedCount++;
    if (skipped.length < 64) skipped.push({ importer: relative(root, file), line, reason });
  };
  const add = (file) => {
    if (fs.statSync(file).size <= 256 * 1024) files.push(file);
    else notice(file, 0, 'oversized');
  };
  const visit = (dir, depth) => {
    if (depth > 10) {
      limited = true;
      return;
    }
    const directory = fs.opendirSync(dir);
    try {
      for (let entry; (entry = directory.readSync()) !== null;) {
        if (files.length >= 500 || inspected >= 10000) {
          limited = true;
          break;
        }
        inspected++;
        if (
          entry.isSymbolicLink() ||
          entry.name.startsWith('.') ||
          [
            'node_modules',
            'dist',
            'target',
            'coverage',
            'build',
            'out',
            'generated',
            '__generated__',
          ].includes(entry.name)
        )
          continue;
        const absolute = path.join(dir, entry.name);
        if (entry.isDirectory()) visit(absolute, depth + 1);
        else if (
          isSource(entry.name) &&
          !entry.name.includes('.config.') &&
          !/\.d\.[cm]?ts$/.test(entry.name)
        )
          add(absolute);
      }
    } finally {
      directory.closeSync();
    }
  };
  if (fs.statSync(start).isDirectory()) visit(start, 0);
  else add(start);
  const imports = [];
  const tool = tools.find('typescript');
  const unsupported = capability('typescript', tool.pkg.version);
  if (unsupported) throw new Error(unsupported);
  const compiler = await tools.typescript(tool.pkg.version);
  const ts = compiler.syntax;
  const literal = (node) =>
    ts.isStringLiteral(node) || node.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral;
  for (const file of files) {
    // Discovery never follows a linked importer across the selected root.
    checkedFile(root, relative(root, file));
    const source = fs.readFileSync(file, 'utf8');
    const { ast, syntax } = compiler.source(file, source);
    if (syntax) notice(file, 0, 'syntax');
    const record = (node, cjs = false) => {
      const line = ast.getLineAndCharacterOfPosition((node || ast).getStart(ast)).line + 1;
      if (node && literal(node)) {
        if (imports.length >= 1000) {
          limited = true;
          return;
        }
        imports.push({
          id: `${relative(root, file)}:${line}:${node.text}`,
          importer: relative(root, file),
          specifier: node.text,
          line,
          cjs,
        });
      } else notice(file, line, 'computed');
    };
    const walk = (node) => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier) record(node.moduleSpecifier);
      }
      if (ts.isImportTypeNode(node))
        record(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument);
      if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
        record(node.moduleReference.expression, true);
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      )
        record(node.arguments[0], node.expression.kind !== ts.SyntaxKind.ImportKeyword);
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ['require', 'import'].includes(node.expression.expression.getText(ast))
      )
        notice(file, ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1, 'unsupported');
      node.forEachChild(walk);
    };
    walk(ast);
  }
  return { imports, limited, skipped, skippedCount };
}
async function scan(root, tools) {
  const { imports, ...rest } = await discover(root, tools);
  return {
    imports: imports.map(({ id, importer, specifier, line }) => ({
      id,
      importer,
      specifier,
      line,
    })),
    ...rest,
  };
}
const isCommonJs = (file) => /\.c(?:js|ts)$/.test(file);
async function observe(root, importer, specifier, contexts, tools, mode, ask) {
  const observations = [];
  for (const context of contexts) {
    if (context === 'typescript')
      observations.push(await typeScriptResolve(root, importer, specifier, tools, mode));
    if (context === 'vite')
      observations.push(await viteResolve(root, importer, specifier, tools, mode));
    if (context === 'node')
      observations.push(await nodeResolve(root, importer, specifier, mode, ask));
  }
  return observations.map(withVersionNotes);
}
const DISTINCT_MAX = 8;
/**
 * Asks about every import below `start` and returns only what is wrong or unknown. An import
 * without a complete answer is counted as not checked, never as fine.
 */
async function check(root, tools, request) {
  const until = Date.now() + request.budgetMs;
  const start = fs.realpathSync(path.resolve(root, request.path ?? '.'));
  if (!within(root, start)) throw new Error('The path must be inside the selected project.');
  if (!fs.statSync(start).isDirectory() && !isSource(start))
    throw new Error('Choose a folder or a JavaScript or TypeScript file.');
  const { imports, limited, skippedCount } = await discover(root, tools, start);
  const items = imports.map((item) => {
    const importer = checkedFile(root, item.importer);
    // Node loads .mjs and .mts as ES modules whatever the request says.
    const asked = request.mode === 'cjs' && !/\.m[jt]s$/.test(importer);
    const mode = item.cjs || asked || isCommonJs(importer) ? 'cjs' : 'esm';
    return { ...item, file: item.importer, importer, mode };
  });
  const esm = items.filter((i) => i.mode === 'esm');
  const ask =
    request.contexts.includes('node') && !capability('node', process.version) && esm.length
      ? await askNodeOnce(esm)
      : undefined;
  const gaps = new Map();
  const gap = (context, reason, imports = 1) => {
    let key = JSON.stringify([context, reason]);
    // Messages can differ for every import. Their number stays right without all of their texts.
    if (gaps.size >= DISTINCT_MAX && !gaps.has(key)) {
      key = 'other';
      context = null;
      reason = 'Other reasons. Explain one of these imports to see its reason.';
    }
    gaps.set(key, { context, reason, imports: (gaps.get(key)?.imports ?? 0) + imports });
  };
  const notes = new Set();
  const problems = [];
  let checked = 0,
    problemCount = 0;
  for (const [i, { file, importer, specifier, line, mode }] of items.entries()) {
    if (Date.now() >= until) {
      gap(null, 'The time for one check was over.', items.length - i);
      break;
    }
    const observations = await observe(
      root,
      importer,
      specifier,
      request.contexts,
      tools,
      mode,
      ask,
    );
    const is = (...states) => observations.filter((o) => states.includes(o.status));
    for (const { evidence } of observations)
      for (const { label, value } of evidence)
        if (['Unverified version', 'Unchecked project reference'].includes(label)) notes.add(value);
    const silent = is('unsupported', 'failed');
    const answered = is('resolved', 'unresolved');
    for (const o of silent) gap(o.context, o.evidence[0].value);
    if (!silent.length && !answered.length) {
      const [{ context, evidence }] = observations;
      gap(context, evidence[0].value);
    }
    if (!silent.length && answered.length) checked++;
    if (!is('unresolved').length) continue;
    problemCount++;
    if (problems.length < request.problems)
      problems.push({
        importer: file,
        specifier,
        line,
        mode,
        observations: observations.map((o) => ({
          ...o,
          evidence: o.evidence.filter((e) => e.kind !== 'trace'),
        })),
      });
  }
  return {
    checked,
    notChecked: items.length - checked,
    problems,
    problemsOmitted: problemCount - problems.length,
    gaps: [...gaps.values()],
    notes: [...notes].slice(0, DISTINCT_MAX),
    limited,
    skippedCount,
  };
}
// Locates each tool by module resolution and reads its package.json. Nothing from the
// project is loaded, so this runs before trust.
function capabilities(req) {
  // Same gate as `capability`, so doctor never calls a version available that analysis refuses.
  const described = (name, version, detail) => {
    const admitted = admission(name, version);
    if (admitted === 'verified') return { context: name, status: 'available', version, detail };
    return admitted
      ? { context: name, status: 'unverified', version, detail: untested(name, version) }
      : {
          context: name,
          status: 'unsupported',
          version,
          detail: `${untested(name, version)} ${nearby(name)}`,
        };
  };
  const tool = (name) => {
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
      return described(name, pkg.version, 'Installed.');
    } catch {
      return { context: name, status: 'missing', version: null, detail: missingTool(name).message };
    }
  };
  return {
    nodeMinimum: NODE_MINIMUM.join('.'),
    tools: [
      tool('typescript'),
      tool('vite'),
      reachesNodeMinimum(process.versions.node)
        ? described('node', process.version, 'Runs the selected Node on PATH.')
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
  if (!reachesNodeMinimum(process.versions.node))
    throw new Error(
      `Node ${process.version} is older than ${NODE_MINIMUM.join('.')}. Install Node ${NODE_MINIMUM.join('.')} or later and put it first on PATH.`,
    );
  const tools = projectTools(root, req);
  try {
    if (request.operation === 'scan') return await scan(root, tools);
    if (request.operation === 'check') return await check(root, tools, request);
    return await explain(root, tools, request);
  } finally {
    await tools.close();
  }
}
async function explain(root, tools, request) {
  const importer = checkedFile(root, request.importer);
  const specifier = request.specifier;
  if (typeof specifier !== 'string' || specifier.length > 2048 || specifier.includes('\0'))
    throw new Error('Choose an import string of at most 2048 characters.');
  const contexts = request.contexts || ['typescript', 'vite', 'node'];
  const mode = request.mode === 'cjs' || isCommonJs(importer) ? 'cjs' : 'esm';
  const observations = await observe(root, importer, specifier, contexts, tools, mode);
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
