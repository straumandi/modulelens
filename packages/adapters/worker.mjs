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
async function nodeResolve(root, importer, specifier, mode) {
  const version = process.version;
  const unsupported = capability('node', version, mode);
  if (unsupported) return failure('node', unsupported, version, 'unsupported');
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
    return failure('node', e, version);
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
async function typeScriptResolve(root, importer, specifier, req, mode) {
  let tool, ts;
  try {
    tool = installed(req, 'typescript');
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
    ts = await loadTypeScript(req, root, version);
    const nearest = findConfig(path.dirname(importer));
    const project = nearest
      ? configFor(nearest, importer, (file) => parseConfig(ts, root, file))
      : { ...parseConfig(ts, root, null), via: [] };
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
  } finally {
    ts?.close();
  }
}
async function viteResolve(root, importer, specifier, req, mode) {
  let tool;
  try {
    tool = installed(req, 'vite');
  } catch {
    return failure('vite', missingTool('vite'), 'not installed', 'unsupported');
  }
  let server;
  try {
    const unsupported = capability('vite', tool.pkg.version, mode);
    if (unsupported) return failure('vite', unsupported, tool.pkg.version, 'unsupported');
    const { createServer } = await import(pathToFileURL(tool.entry).href);
    const options = {
      root,
      // `hmr: false` alone still opens Vite's websocket port (24678) on every interface.
      server: { middlewareMode: true, watch: null, hmr: false, ws: false },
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
  } finally {
    if (server) await server.close();
  }
}
async function scan(root) {
  const files = [];
  let inspected = 0,
    limited = false,
    skippedCount = 0;
  const skipped = [];
  const notice = (file, line, reason) => {
    skippedCount++;
    if (skipped.length < 64) skipped.push({ importer: relative(root, file), line, reason });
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
          /\.(?:[cm]?[jt]sx?)$/.test(entry.name) &&
          !entry.name.includes('.config.') &&
          !/\.d\.[cm]?ts$/.test(entry.name)
        ) {
          if (fs.statSync(absolute).size <= 256 * 1024) files.push(absolute);
          else notice(absolute, 0, 'oversized');
        }
      }
    } finally {
      directory.closeSync();
    }
  };
  visit(root, 0);
  const imports = [];
  const req = createRequire(path.join(root, 'package.json'));
  const tool = installed(req, 'typescript');
  const unsupported = capability('typescript', tool.pkg.version);
  if (unsupported) throw new Error(unsupported);
  const compiler = await loadTypeScript(req, root, tool.pkg.version);
  try {
    const ts = compiler.syntax;
    const literal = (node) =>
      ts.isStringLiteral(node) || node.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral;
    for (const file of files) {
      // Discovery never follows a linked importer across the selected root.
      checkedFile(root, relative(root, file));
      const source = fs.readFileSync(file, 'utf8');
      const { ast, syntax } = compiler.source(file, source);
      if (syntax) notice(file, 0, 'syntax');
      const add = (node) => {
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
          });
        } else notice(file, line, 'computed');
      };
      const walk = (node) => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
          if (node.moduleSpecifier) add(node.moduleSpecifier);
        }
        if (ts.isImportTypeNode(node))
          add(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument);
        if (
          ts.isImportEqualsDeclaration(node) &&
          ts.isExternalModuleReference(node.moduleReference)
        )
          add(node.moduleReference.expression);
        if (
          ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
        )
          add(node.arguments[0]);
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          ['require', 'import'].includes(node.expression.expression.getText(ast))
        )
          notice(
            file,
            ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1,
            'unsupported',
          );
        node.forEachChild(walk);
      };
      walk(ast);
    }
  } finally {
    compiler.close();
  }
  return { imports, limited, skipped, skippedCount };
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
    if (context === 'vite')
      observations.push(await viteResolve(root, importer, specifier, req, mode));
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
    observations: observations.map(withVersionNotes),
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
