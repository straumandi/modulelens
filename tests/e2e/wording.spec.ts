// The inspector's sentences, checked against recorded and constructed reports without a browser.
// They must not claim more than the tools answered.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parseRecordedExamples, type Observation, type Report } from '../../packages/contracts';
import {
  answer,
  decidedBy,
  hasProblem,
  liveOpening,
  message,
  next,
  opening,
  reason,
} from '../../packages/ui/wording';

const examples = parseRecordedExamples(
  JSON.parse(readFileSync('packages/contracts/demo.json', 'utf8')),
);
const recorded = (specifier: string, ...asked: Observation['context'][]) =>
  examples.reports.find(
    (r) =>
      r.importer === 'src/server.ts' &&
      r.specifier === specifier &&
      r.observations.map((o) => o.context).join() === asked.join(),
  )!;
const all = ['typescript', 'vite', 'node'] as const;
const change = (r: Report, edit: (r: Report) => void) => {
  const copy = structuredClone(r);
  edit(copy);
  return copy;
};
const node = (r: Report) => r.observations.find((o) => o.context === 'node')!;

test('an alias that Node does not know names the mapping and the file it comes from', () => {
  const r = recorded('@/lib/money', ...all);
  expect(reason(r)).toBe("Node doesn't know the alias @/*");
  expect(answer(r).title).toBe("Node can't find this import. TypeScript and Vite can.");
  expect(answer(r).why).toContain('@/* → src/* in tsconfig.json');
  expect(next(r, true)).toContain('switch Node off above');
  expect(next(r, false)).not.toContain('switch');
  expect(r.observations.map(decidedBy)).toEqual([
    'tsconfig.json maps @/* to src/*',
    'vite.config.mjs, client development',
    "Cannot find package '@/lib' imported from ./src/server.ts",
  ]);
});

test('a missing extension is explained with the words of the finding', () => {
  const r = recorded('./lib/amount', ...all);
  expect(reason(r)).toBe('Node needs the file extension');
  expect(answer(r).title).toBe("Node can't find this import. TypeScript and Vite can.");
  expect(answer(r).why).toBe(r.finding.description);
  expect(answer(r).why).toContain('Node wants the full file name in ES modules');
  expect(next(r, true)).toBe(r.finding.nextStep);
  expect(decidedBy(node(r))).toBe('There is no file src/lib/amount');
  // The inspector has no rule of its own: another finding gives other words.
  const other = change(r, (x) => {
    x.finding.title = "Node can't find this import.";
    x.finding.description = 'At least one other tool found it.';
  });
  expect(reason(other)).toBe("Node can't find this import");
  expect(answer(other).why).toBe('At least one other tool found it.');
  // Reports from before 0.2.0 name the missing file in other words.
  const early = change(r, (x) => {
    node(x).evidence.find((e) => e.label === 'File existence')!.value = 'Missing: src/lib/amount';
  });
  expect(decidedBy(node(early))).toBe('There is no file src/lib/amount');
});

test('different targets are not a problem by themselves', () => {
  const pair = recorded('@modulelens/example-kit', ...all);
  expect(answer(pair).title).toBe('The tools find different files, and that is correct.');
  expect(hasProblem(pair)).toBe(false);
  const builtin = recorded('node:path', ...all);
  expect(answer(builtin).title).toBe('Node has this module. The browser does not.');
  expect(answer(builtin).why).toContain('TypeScript is not asked about this kind of import.');
  // With Vite alone the stand-in must not read like a found module.
  const viteOnly = recorded('node:path', 'vite');
  expect(reason(viteOnly)).toBe('A module of Node, not of the browser');
  const apart = change(pair, (r) => (r.finding.ruleId = 'resolved-contexts'));
  expect(answer(apart).title).toBe('The tools find this import in different places.');
  expect(answer(apart).why).toContain('That can be correct');
});

test('a tool without an answer is not a broken import', () => {
  for (const status of ['unsupported', 'failed'] as const) {
    const r = change(recorded('@modulelens/example-kit', ...all), (x) => {
      x.finding.ruleId = 'partial-analysis';
      Object.assign(x.observations[1], { status, target: null });
    });
    expect(hasProblem(r)).toBe(true);
    expect(reason(r)).toBe('Vite gave no answer');
    expect(answer(r).title).toBe('Vite gave no answer for this import.');
    expect(answer(r).why).toContain("That doesn't mean that the import is broken.");
    expect(`${answer(r).title} ${answer(r).why}`).not.toContain("can't find");
  }
  // Next to a real miss the gap stays visible.
  const both = change(recorded('@/lib/money', ...all), (x) =>
    Object.assign(x.observations[1], { status: 'failed', target: null }),
  );
  expect(answer(both).title).toBe("Node can't find this import. TypeScript can.");
  expect(answer(both).why).toContain('Vite gave no answer, so this is not the whole picture.');
});

test('found never means loaded, and not checked never means found', () => {
  const found = recorded('./lib/amount', 'typescript', 'vite');
  expect(answer(found).title).toBe('TypeScript and Vite find the same target.');
  expect(answer(found).why).toContain('did not load it');
  expect(next(found, true)).toContain('is not checked');
  const unchecked = recorded('node:path', 'typescript');
  expect(answer(unchecked).title).toBe('TypeScript was not asked about this import.');
  expect(reason(unchecked)).toBe('Not checked by TypeScript');
});

test('the opening sentence counts what the chosen tools answered', () => {
  const asked = (...tools: Observation['context'][]) =>
    opening(
      examples.imports.map((i) =>
        examples.reports.find(
          (r) =>
            r.importer === i.importer &&
            r.specifier === i.specifier &&
            r.observations.map((o) => o.context).join() === tools.join(),
        )!,
      ),
    );
  expect(asked(...all)).toEqual({
    title: "Node can't find 3 of these 6 imports.",
    rest: 'TypeScript and Vite find these 3, so your editor may show no error.',
  });
  expect(asked('node')).toEqual({ title: "Node can't find 3 of these 6 imports.", rest: '' });
  expect(asked('vite', 'node').rest).toBe('Vite finds these 3.');
  expect(asked('typescript', 'vite').title).toBe('All 6 imports were found.');
  expect(asked('typescript').title).toBe('TypeScript finds 4 of these 6 imports.');
  expect(asked('typescript').rest).toContain('The other 2 were not checked');
});

test('a local session only counts the imports that were asked about', () => {
  const bad = recorded('@/lib/money', ...all);
  const good = recorded('@modulelens/example-kit', ...all);
  expect(liveOpening(214, [bad])).toEqual({
    title: '214 imports in this project.',
    rest: 'Choose one to see where each tool finds it.',
  });
  expect(liveOpening(214, [bad, good]).rest).toBe('You asked about 2 so far, and 1 has a problem.');
  expect(liveOpening(214, [good, good]).rest).toBe(
    'You asked about 2 so far, and none has a problem.',
  );
  expect(liveOpening(1, [bad])).toEqual({ title: '1 import in this project.', rest: '' });
});

test('a tool message is shortened to the line that says what went wrong', () => {
  const stack =
    "node:internal/x:301\n  throw new E();\n        ^\n\nError [ERR_MODULE_NOT_FOUND]: Cannot find package 'a'\n    at b";
  expect(message(stack)).toBe("Cannot find package 'a'");
  expect(message('\n  no error line here\nmore')).toBe('no error line here');
  expect(message('')).toBe('');
  expect(message('x'.repeat(5000))).toHaveLength(300);
});
