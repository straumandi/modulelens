// Plain sentences for resolver answers, derived only from the report's structured observations.
// The limits of the evidence stay in the words: a tool that gave no answer is not a broken
// import, an import that was not checked is not found, and a found file was never loaded.
import type { Context, Observation, Report, ResolverStatus } from '../contracts';
import type { Tone } from './workbench';

export const toolNames: Record<Context, string> = {
  typescript: 'TypeScript',
  vite: 'Vite',
  node: 'Node',
};
export const statusWords: Record<ResolverStatus, { word: string; tone: Tone; mark: string }> = {
  resolved: { word: 'found', tone: 'good', mark: '✓' },
  unresolved: { word: 'not found', tone: 'bad', mark: '✕' },
  unsupported: { word: 'not available', tone: 'warn', mark: '!' },
  failed: { word: 'no answer', tone: 'warn', mark: '!' },
  not_applicable: { word: 'not checked', tone: 'neutral', mark: '–' },
};

const joined = (parts: string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
const names = (list: readonly Observation[]) => joined(list.map((o) => toolNames[o.context]));
const value = (o: Observation | undefined, label: string) =>
  o?.evidence.find((e) => e.label === label)?.value;
const tool = (r: Report, context: Context) => r.observations.find((o) => o.context === context);

function split(r: Report) {
  const is = (...wanted: ResolverStatus[]) =>
    r.observations.filter((o) => wanted.includes(o.status));
  return {
    found: is('resolved'),
    missing: is('unresolved'),
    silent: is('unsupported', 'failed'),
    outside: is('not_applicable'),
  };
}
export const hasProblem = (r: Report) => {
  const { missing, silent } = split(r);
  return missing.length + silent.length > 0;
};

/** The path mapping that matches the import, as `pattern` and `targets`. */
function mapping(r: Report): { pattern: string; targets: string } | null {
  const [pattern, targets] = (value(tool(r, 'typescript'), 'Path mapping') ?? '').split(' → ');
  return pattern && targets ? { pattern, targets } : null;
}
/** The path that Node computed for the import and that has no file. */
const noFile = (o: Observation | undefined) =>
  /^Missing: (.+)$/.exec(value(o, 'File existence') ?? '')?.[1];
/**
 * True only when the evidence shows it: Node's ES module resolver computed a path without a file,
 * and another tool found exactly that path with an extension added.
 */
function lacksExtension(r: Report): boolean {
  const node = tool(r, 'node');
  const path = noFile(node);
  if (!path || value(node, 'Runtime mode') !== 'ES modules') return false;
  return split(r).found.some((o) => o.target?.startsWith(`${path}.`));
}
const nodeMissing = (r: Report) => tool(r, 'node')?.status === 'unresolved';
const browserStandIn = (r: Report) =>
  !!tool(r, 'vite')?.target?.startsWith('__vite-browser-external');
const targets = (list: readonly Observation[]) => new Set(list.map((o) => o.target));

/** One line for the list. */
export function reason(r: Report): string {
  const { found, missing, silent, outside } = split(r);
  if (missing.length) {
    const alias = r.finding.ruleId === 'alias-runtime-gap' && mapping(r);
    if (missing.length === 1 && alias) return `Node doesn't know the alias ${alias.pattern}`;
    if (missing.length === 1 && nodeMissing(r) && lacksExtension(r))
      return 'Node needs the file extension';
    return `${names(missing)} can't find it`;
  }
  if (silent.length) return `${names(silent)} gave no answer`;
  if (r.finding.ruleId === 'expected-type-runtime-pair') return 'Types and code of one package';
  if (!found.length) return `Not checked by ${names(outside)}`;
  if (browserStandIn(r)) return 'A module of Node, not of the browser';
  if (targets(found).size > 1) return 'Found in different places';
  return `Found by ${names(found)}`;
}

/** The finding for one import: a headline and why. */
export function answer(r: Report): { title: string; why: string } {
  const { found, missing, silent, outside } = split(r);
  const partial = silent.length
    ? ` ${names(silent)} gave no answer, so this is not the whole picture.`
    : '';
  if (missing.length) {
    const title = `${names(missing)} can't find this import.${found.length ? ` ${names(found)} can.` : ''}`;
    const alias = r.finding.ruleId === 'alias-runtime-gap' && mapping(r);
    if (alias) {
      const config = value(tool(r, 'typescript'), 'Configuration');
      return {
        title,
        why: `The import matches the path mapping ${alias.pattern} → ${alias.targets}${config ? ` in ${config}` : ''}. Node doesn't read TypeScript's path mappings, so the alias means nothing to it.${partial}`,
      };
    }
    if (nodeMissing(r) && lacksExtension(r))
      return {
        title,
        why: `The import has no file extension. Node wants the full file name in ES modules, and ${names(found)} ${found.length === 1 ? 'adds' : 'add'} what is missing.${partial}`,
      };
    return {
      title,
      why: `${
        found.length
          ? 'Every tool has its own rules for finding a file.'
          : 'No file was found under the recorded configuration.'
      } The table shows what ${names(missing)} answered.${partial}`,
    };
  }
  if (silent.length)
    return {
      title: `${names(silent)} gave no answer for this import.`,
      why: `The tool is missing, not supported or stopped with an error. That doesn't mean that the import is broken.${found.length ? ` ${names(found)} found it.` : ''}`,
    };
  if (r.finding.ruleId === 'expected-type-runtime-pair') {
    const others = found.filter((o) => o.context !== 'typescript');
    return {
      title: 'The tools find different files, and that is correct.',
      why: `TypeScript reads the type declarations of the package. ${names(others)} ${others.length === 1 ? 'uses' : 'use'} its JavaScript.`,
    };
  }
  if (!found.length)
    return {
      title: `${names(outside)} was not asked about this import.`,
      why: "ModuleLens doesn't check Node's own modules or files such as CSS with TypeScript.",
    };
  const left = outside.length ? ` ${names(outside)} is not asked about this kind of import.` : '';
  const loaded = 'ModuleLens looked for the target and did not load it.';
  if (browserStandIn(r))
    return {
      title: 'Node has this module. The browser does not.',
      why: `It belongs to Node, so Vite puts a stand-in in its place for the browser.${left}`,
    };
  if (targets(found).size > 1)
    return {
      title: 'The tools find this import in different places.',
      why: `That can be correct, for example when a package has one file for browsers and one for Node. Check that each target is the one you expect.${left}`,
    };
  return {
    title:
      found.length === 1
        ? `${names(found)} finds this import.`
        : `${names(found)} find the same target.`,
    why: `${loaded}${left}`,
  };
}

/** What to do. `canSwitch` is false for a saved report, where the tools are fixed. */
export function next(r: Report, canSwitch: boolean): string {
  const { found, missing, silent } = split(r);
  if (missing.length) {
    const browser = canSwitch
      ? ' If it only runs in the browser, switch Node off above.'
      : ' If it only runs in the browser, Node does not matter here.';
    if (r.finding.ruleId === 'alias-runtime-gap')
      return `If this code runs directly in Node, use a mapping that Node supports, for example "imports" in package.json, or import the built file.${browser}`;
    if (nodeMissing(r) && lacksExtension(r))
      return `If this code runs directly in Node, write the full file name in the import. If you build it first, check the built file instead.${browser}`;
    if (nodeMissing(r) && found.length)
      return `Read Node's answer before you change your configuration.${browser}`;
    return 'Check the file name, the configuration in the table, and whether the package is installed.';
  }
  if (silent.length)
    return `Read the answer of ${names(silent)} below${canSwitch ? ', or switch it off above' : ''}.`;
  if (!found.length)
    return canSwitch ? 'Switch on another tool above.' : 'Ask another tool about this import.';
  if (browserStandIn(r))
    return 'If this code runs in the browser, remove this import from it. In code for Node there is nothing to fix.';
  return 'Nothing to fix here. Whether the module loads and exports what you need is not checked.';
}

/** The line of a tool's message that says what went wrong, without its stack. */
export function message(text: string): string {
  const line =
    /^[A-Za-z]*Error(?: \[[A-Z_]+\])?: (.+)$/m.exec(text)?.[1] ??
    text
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ??
    '';
  return line.length > 300 ? `${line.slice(0, 299)}…` : line;
}
/** The setting or rule behind one tool's answer. */
export function decidedBy(o: Observation): string {
  const path = noFile(o);
  if (o.status === 'unresolved' && path) return `There is no file ${path}`;
  const response = value(o, 'Resolver response') ?? value(o, 'File existence');
  if (o.status !== 'resolved' && response) return message(response);
  const config = value(o, 'Configuration');
  switch (o.context) {
    case 'typescript': {
      if (o.status === 'not_applicable') return value(o, 'Scope') ?? '';
      const by = config === 'Compiler defaults' ? "TypeScript's defaults" : (config ?? '');
      const mapped = value(o, 'Path mapping')?.replace(' → ', ' to ');
      return mapped ? `${by} maps ${mapped}` : by;
    }
    case 'vite':
      return `${config === 'Vite defaults' ? "Vite's defaults" : (config ?? 'Vite')}, client development`;
    case 'node':
      return `Node's own resolver${value(o, 'Runtime mode') ? `, ${value(o, 'Runtime mode')}` : ''}`;
  }
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** The whole example in one sentence: every listed import has an answer. */
export function opening(reports: readonly Report[]): { title: string; rest: string } {
  const n = reports.length;
  const parts = reports.map(split);
  const broken = parts.filter((p) => p.missing.length);
  const silent = parts.filter((p) => !p.missing.length && p.silent.length);
  const unchecked = parts.filter((p) => !p.missing.length && !p.silent.length && !p.found.length);
  const asked = names(reports[0]?.observations ?? []);
  const open = [
    silent.length > 0 && `For ${count(silent.length, 'import', 'imports')} a tool gave no answer.`,
    unchecked.length > 0 && `${unchecked.length} could not be checked with ${asked}.`,
  ].filter((s): s is string => !!s);
  if (broken.length) {
    const who = new Set(broken.map((p) => names(p.missing)));
    const finders = new Set(broken.map((p) => names(p.found)));
    const [finder] = finders;
    const [k, it] = [broken.length, broken.length === 1 ? 'it' : `these ${broken.length}`];
    const typescript = broken.every((p) => p.found.some((o) => o.context === 'typescript'));
    return {
      title:
        who.size === 1
          ? `${[...who][0]} can't find ${k} of these ${n} imports.`
          : `${k} of these ${n} imports ${k === 1 ? 'has' : 'have'} a problem.`,
      rest: [
        finders.size === 1 &&
          !!finder &&
          `${finder} ${finder.includes(' and ') ? 'find' : 'finds'} ${it}${typescript ? ', so your editor may show no error' : ''}.`,
        ...open,
      ]
        .filter(Boolean)
        .join(' '),
    };
  }
  if (silent.length)
    return {
      title: `${silent.length} of these ${n} imports could not be checked fully.`,
      rest: open.slice(1).join(' '),
    };
  if (unchecked.length)
    return {
      title: `${asked} finds ${n - unchecked.length} of these ${n} imports.`,
      rest: `The other ${unchecked.length === 1 ? 'one was' : `${unchecked.length} were`} not checked, because ModuleLens doesn't ask TypeScript about Node's own modules or files such as CSS.`,
    };
  return {
    title: `All ${n} imports were found.`,
    rest: 'ModuleLens looked for the targets and did not load them.',
  };
}
/** A local session asks only about the imports you choose, so it never sums up the rest. */
export function liveOpening(
  total: number,
  answered: readonly Report[],
): { title: string; rest: string } {
  const problems = answered.filter(hasProblem).length;
  return {
    title: `${count(total, 'import', 'imports')} in this project.`,
    rest:
      answered.length < 2
        ? total === 1
          ? ''
          : 'Choose one to see where each tool finds it.'
        : `You asked about ${answered.length} so far, and ${problems ? `${problems} ${problems === 1 ? 'has' : 'have'} a problem` : 'none has a problem'}.`,
  };
}
