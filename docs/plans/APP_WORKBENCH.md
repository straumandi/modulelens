# Inspector redesign

The owner asked for a better inspector UI and UX on 23 December 2026 and chose one of three mockups: a list next to the answer, with the whole result in one sentence on top.

## Problem

The inspector showed three panes with numbered stages, one card per tool and evidence behind tabs. The list of imports did not say which import had a problem, so the reader had to open them one by one. The reason was spread over a finding, a card and a tab.

## Acceptance criteria

- The first line answers the question for the whole example: how many imports have a problem and for which tool. In a local session it counts only the imports that were asked about.
- The list shows every tool's answer and gives the reason in a few words. A filter shows only the imports with a problem.
- The selected import shows, in this order: the finding, why, what every tool answered and what decided it, the next step, the source line, and everything the tools recorded. Nothing essential is behind a tab.
- Every existing function stays: trust question, tool selection, re-run, cancel, watch mode, stale results, saved reports, search, copy, reviewed export.
- On a narrow screen the list and the answer take turns, and focus follows.
- The list is one tab stop with arrow keys, Home and End. Axe finds nothing in both themes. Nothing scrolls sideways at 320 px.

## Approach

`packages/ui/workbench.tsx` and `workbench.css` hold the layout, search, filters, keyboard handling and the narrow-screen behavior. They know nothing about imports and are identical in the three Lens repositories. `packages/ui/wording.ts` turns the structured observations of a report into sentences; it is pure and tested on its own. The report format, the engine and the CLI texts do not change.

## Risks

- Short sentences can claim too much. The wording follows the project invariants: a tool without an answer is not a broken import, a found file was not loaded, different targets are not a problem by themselves, and a missing file extension is named only when the recorded paths show it. `tests/e2e/wording.spec.ts` checks these cases.
- An earlier answer in the list can be out of date. In a local session, the list shows only answers for the current state of the project and the selected tools.
- The shared files can drift between the repositories. `docs/DESIGN.md` says to change them in all three.
- The project site embeds the inspector, so it changes the next time the site is published.

## Verification

`pnpm check`, `pnpm check:ui`, `pnpm test:visual` with every changed baseline reviewed.
