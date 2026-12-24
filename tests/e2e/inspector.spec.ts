import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  parseAnalysisTask,
  parseRecordedExamples,
  parseWatchStatus,
} from '../../packages/contracts';
import fs from 'node:fs/promises';
import path from 'node:path';
const preview = (file: string) =>
  path.join(process.env.MODULELENS_PREVIEW_DIR || 'test-results/preview', file);
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { answer } from '../../packages/ui/wording';
import { binary, startServer, workspace } from '../support/server.mjs';

// What the inspector says about the two imports that most journeys use.
const aliasAnswer = "Node can't find this import. TypeScript and Vite can.";
const pairAnswer = 'The tools find different files, and that is correct.';
const row = (page: Page, specifier: string) =>
  page.getByRole('option').filter({ has: page.getByText(specifier, { exact: true }) });
const answers = (page: Page) => page.locator('.tools tbody tr');
const toolRow = (page: Page, tool: string) => answers(page).filter({ hasText: tool });
/** On a narrow screen the list comes first; choosing the selected import opens its answer. */
const openAnswer = (page: Page) => page.getByRole('option', { selected: true }).click();

test('recorded results, scope changes, search, evidence, and privacy-aware export', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    "Node can't find 3 of these 6 imports.",
  );
  await page.getByRole('button', { name: 'With a problem' }).click();
  await expect(page.getByRole('option')).toHaveCount(3);
  await page.getByRole('group', { name: 'Tools to ask' }).getByText('Node').click();
  await expect(
    page.getByRole('heading', { name: 'TypeScript and Vite find the same target.' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('All 6 imports were found.');
  await page.getByRole('button', { name: /^All/ }).click();
  await row(page, '@modulelens/example-kit').click();
  await expect(page.getByRole('heading', { name: pairAnswer })).toBeVisible();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByLabel('Include source excerpt')).not.toBeChecked();
  const exportPreview = page.getByRole('region', { name: 'Export preview' });
  await expect(page.getByText(/Source excerpt excluded; compiler trace excluded\./)).toBeVisible();
  await expect(exportPreview).not.toContainText('"text"');
  await page.getByLabel('Include source excerpt').check();
  await expect(exportPreview).toContainText('"text"');
  await expect(page.getByText(/Source excerpt included;/)).toBeVisible();
  await page.getByLabel('Include source excerpt').uncheck();
  const previewed = await exportPreview.textContent();
  await exportPreview.focus();
  await expect(exportPreview).toBeFocused();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON', exact: true }).click();
  const filename = await (await download).path();
  expect(filename).toBeTruthy();
  const exportedText = await fs.readFile(filename!, 'utf8');
  expect(exportedText).toBe(previewed);
  const data: unknown = JSON.parse(exportedText);
  if (
    typeof data !== 'object' ||
    data === null ||
    !('source' in data) ||
    !('observations' in data) ||
    !Array.isArray(data.observations)
  ) {
    throw new Error('Export must contain source and observations.');
  }
  expect(data.source).toEqual([]);
  expect(
    data.observations.every((o: unknown) => {
      if (typeof o !== 'object' || o === null || !('evidence' in o) || !Array.isArray(o.evidence))
        return false;
      return o.evidence.every(
        (e: unknown) => typeof e === 'object' && e !== null && 'kind' in e && e.kind !== 'trace',
      );
    }),
  ).toBe(true);
  // Wait for dialog focus restoration before sending the next shortcut.
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('textbox', { name: 'Search imports' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Search imports' }).fill('not-an-import');
  await expect(page.getByText('Nothing matches')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const delayed of ['imports', 'watch'] as const) {
  test(`watch catches up after a late initial ${delayed} response`, async ({ page }) => {
    const project = await watchedProject();
    const server = await startServer(true, {}, project.root, ['--watch']);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let seen!: () => void;
    const requested = new Promise<void>((resolve) => {
      seen = resolve;
    });
    let first = true;
    await page.route(`**/api/${delayed}`, async (route) => {
      if (!first) return route.continue();
      first = false;
      if (delayed === 'imports') {
        const response = await route.fetch();
        seen();
        await held;
        await route.fulfill({ response });
      } else {
        seen();
        await held;
        await route.continue();
      }
    });
    try {
      await page.goto(server.url);
      await requested;
      if (delayed === 'watch') await expect(answers(page)).toHaveCount(3);
      if (delayed === 'imports')
        await fs.rename(
          path.join(project.root, 'src/main.ts'),
          path.join(project.root, 'src/new.ts'),
        );
      else await project.put('tsconfig.json', { compilerOptions: { moduleResolution: 'Bundler' } });
      await expect
        .poll(async () => {
          const response = await fetch(server.origin + '/api/watch', {
            headers: { Authorization: `Bearer ${server.token}` },
          });
          return parseWatchStatus(await response.json()).generation;
        })
        .toBe(2);
      release();
      if (delayed === 'imports') {
        await expect(page.getByText('src/new.ts', { exact: true })).toBeVisible();
        await expect(page.getByText('src/main.ts', { exact: true })).toHaveCount(0);
      }
      await expect(page.getByText('Up to date', { exact: true })).toBeVisible();
      await page.getByText('Where this comes from, and its limits').click();
      await expect(page.getByText(/project state 2\)/)).toBeVisible();
    } finally {
      release();
      server.close();
      await project.close();
    }
  });
}

for (const theme of ['dark', 'light'] as const) {
  test(`${theme} theme is accessible and captured for review`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem('modulelens-theme', theme), theme);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
      .analyze();
    expect(audit.violations).toEqual([]);
    await page.screenshot({ path: preview(`app-${theme}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Export preview' })).toBeVisible();
    const dialogAudit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
      .analyze();
    expect(dialogAudit.violations).toEqual([]);
    await page.screenshot({ path: preview(`export-${theme}.png`) });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('region', { name: 'Export preview' })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

for (const theme of ['dark', 'light'] as const) {
  test(`exported and CLI-saved reports reopen as offline evidence (${theme})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((theme) => localStorage.setItem('modulelens-theme', theme), theme);
    await page.goto('/');
    await row(page, '@modulelens/example-kit').click();
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON', exact: true }).click();
    const exported = (await (await download).path())!;
    await row(page, '@/lib/money').last().click();
    await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();

    // Keyboard-only: focus the footer action and choose the exported file.
    const open = page.getByRole('button', { name: 'Open report', exact: true });
    await open.focus();
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await chooser).setFiles(exported);
    const notice = page.getByRole('status').filter({ hasText: 'Saved report.' });
    await expect(notice).toContainText('no project tools ran');
    await expect(page.getByText('Saved report', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: pairAnswer })).toBeVisible();
    // Contexts cannot be changed or re-run: the report is shown as recorded.
    await expect(page.getByRole('button', { name: 'Re-run' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Tools to ask' })).toHaveCount(0);
    await expect(page.getByRole('option')).toHaveCount(0);
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
      .analyze();
    expect(audit.violations).toEqual([]);
    await page.screenshot({ path: preview(`saved-report-${theme}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Close report' }).click();
    await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
    await expect(page.getByText('Recorded example', { exact: true })).toBeVisible();

    // A report saved by the CLI opens in the browser through the same contract.
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'modulelens-e2e-'));
    try {
      const file = path.join(dir, 'cli-report.json');
      const saved = spawnSync(
        binary,
        [
          'explain',
          '--project',
          path.join(workspace, 'fixtures/demo'),
          '--file',
          'src/server.ts',
          '--import',
          '@/lib/money',
          '--contexts',
          'typescript,node',
          '--trust',
          '--output',
          file,
        ],
        { encoding: 'utf8', timeout: 60_000 },
      );
      expect(saved.status, saved.stderr).toBe(1);
      await page.locator('input[type=file]').setInputFiles(file);
      await expect(notice).toContainText('cli-report.json');
      await expect(answers(page)).toHaveCount(2);

      // Newer formats and non-JSON files are refused before anything renders.
      const newer = path.join(dir, 'newer.json');
      await fs.writeFile(
        newer,
        JSON.stringify({ ...JSON.parse(await fs.readFile(file, 'utf8')), schemaVersion: 2 }),
      );
      await page.locator('input[type=file]').setInputFiles(newer);
      await expect(page.getByRole('alert')).toContainText(
        'The selected report uses report format 2. This ModuleLens build reads format 1 only.',
      );
      await expect(notice).toContainText('cli-report.json');
      await page.getByRole('button', { name: 'Dismiss' }).click();
      await page.locator('input[type=file]').setInputFiles({
        name: 'notes.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{'),
      });
      await expect(page.getByRole('alert')).toContainText('The selected file is not JSON.');
      // Closing the saved report leads back to the recorded example.
      await page.getByRole('button', { name: 'Close report' }).click();
      await expect(notice).toHaveCount(0);
      await expect(page.getByText('Recorded example', { exact: true })).toBeVisible();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(errors).toEqual([]);
  });
}

test('mobile layout stays within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  // The list and the answer take turns: choose an import, then go back to the same row.
  await expect(page.getByRole('heading', { name: aliasAnswer })).toBeHidden();
  await openAnswer(page);
  await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
  await expect(page.getByRole('option')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByText('Node1 fact').click();
  await expect(page.getByText('Resolver response')).toBeVisible();
  await page.getByRole('button', { name: 'All imports' }).click();
  await expect(page.getByRole('option', { selected: true })).toBeFocused();
  await page.screenshot({ path: preview('app-mobile.png'), fullPage: true });
});

test('live local session gates trust and queries actual project tools @live', async ({ page }) => {
  const server = await startServer();
  try {
    await page.goto(server.url);
    await expect(
      page.getByRole('heading', { name: 'Do you trust @modulelens/demo?' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Trust project for this session' }).click();
    await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
    await expect(page.getByText(/^Asked at /)).toBeVisible();
    expect(page.url()).not.toContain('session=');
    await expect(toolRow(page, 'Node')).toContainText('not found');
    // Marks appear only for imports that were asked about.
    await expect(page.locator('.wb-row .marks')).toHaveCount(1);
    await page.locator('.evidence summary').filter({ hasText: 'Node' }).click();
    await expect(page.getByText('Resolver response')).toBeVisible();
    // The live tools give the same hint as the recorded example.
    await row(page, './lib/amount').click();
    await expect(row(page, './lib/amount')).toContainText('Node needs the file extension');
    await expect(toolRow(page, 'Node')).toContainText('There is no file src/lib/amount');
  } finally {
    server.close();
  }
});

test('live session rejects responses outside the contract before rendering them', async ({
  page,
}) => {
  const server = await startServer(true);
  const recorded: unknown = JSON.parse(await fs.readFile('packages/contracts/demo.json', 'utf8'));
  if (
    typeof recorded !== 'object' ||
    recorded === null ||
    !('reports' in recorded) ||
    !Array.isArray(recorded.reports)
  ) {
    throw new Error('Recorded examples must contain reports.');
  }
  const report: unknown = recorded.reports[0];
  if (typeof report !== 'object' || report === null) throw new Error('Missing recorded report.');
  let body: unknown = {
    status: 'completed',
    id: 'contract-test',
    report: { ...report, schemaVersion: 2 },
  };
  let polls = 0;
  await page.route(/\/api\/analyses\/[^/]+$/, (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    polls++;
    return route.fulfill({
      json: polls === 1 ? { id: 'contract-test', status: 'resolving' } : body,
    });
  });
  try {
    await page.goto(server.url);
    await expect(page.getByRole('alert')).toContainText(
      'uses report format 2. This ModuleLens build reads format 1 only.',
    );
    await expect(answers(page)).toHaveCount(0);
    await page.waitForTimeout(1000); // More than two polling intervals.
    expect(polls).toBe(2);
    body = { status: 'completed', id: 'contract-test', report: { ...report, extra: true } };
    await page.getByRole('button', { name: 'Re-run', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      'The analysis report did not match the expected format at the top level',
    );
    await expect(answers(page)).toHaveCount(0);
  } finally {
    server.close();
  }
});
test('project site explains the tool and contains a working recorded inspector', async ({
  page,
}) => {
  await page.goto('http://127.0.0.1:5174/modulelens/');
  await expect(page.getByRole('heading', { name: 'One import. Three realities.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download the latest release' })).toHaveAttribute(
    'href',
    /\/releases\/latest$/,
  );
  await page.getByRole('link', { name: 'Try it in the browser' }).click();
  await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
  const audit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze();
  expect(audit.violations).toEqual([]);
  await page.screenshot({ path: preview('site-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: preview('site-mobile.png'), fullPage: true });
});

test('project site uses only bundled recorded data', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('http://127.0.0.1:5174/modulelens/');
  await page.getByRole('link', { name: 'Try it in the browser' }).click();
  await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
  await row(page, 'node:path').click();
  // No visitor source upload, hosted execution or local session: one origin and no API calls.
  expect(requests.filter((url) => new URL(url).origin !== 'http://127.0.0.1:5174')).toEqual([]);
  expect(requests.filter((url) => new URL(url).pathname.includes('/api/'))).toEqual([]);
});

test('the opening example answers for every import line', async ({ page }) => {
  await page.goto('http://127.0.0.1:5174/modulelens/');
  const example = page.getByRole('figure', { name: 'Four imports' });
  const answers = example.getByRole('list').last();
  const answer = (tool: string) => answers.getByRole('listitem').filter({ hasText: tool });
  await expect(example.getByRole('button')).toHaveCount(4);
  await expect(answer('TypeScript')).toContainText('Found src/lib/money.ts');
  await expect(answer('Node')).toContainText('Not found');
  await example.getByRole('button', { name: '@modulelens/example-kit' }).press('Enter');
  await expect(
    example.getByRole('heading', { name: 'Where is @modulelens/example-kit?' }),
  ).toBeVisible();
  await expect(answer('TypeScript')).toContainText('../example-kit/index.d.ts');
  await expect(answer('Node')).toContainText('../example-kit/index.mjs');
  await expect(example.getByText('Different files. The same package.')).toBeVisible();
  // A tool that was not asked must not look like a tool that found nothing.
  await example.getByRole('button', { name: 'node:path' }).click();
  await expect(answer('TypeScript')).toContainText('Not checked');
  await expect(answer('TypeScript')).not.toContainText('Not found');
});

test('install commands and agent setup work with the keyboard', async ({ page }) => {
  await page.goto('http://127.0.0.1:5174/modulelens/');
  const install = page.getByRole('region', { name: 'Install commands' });
  await page.getByRole('tab', { name: 'macOS' }).click();
  await expect(install).toContainText('/modulelens/releases/download/v');
  await expect(install).toContainText('aarch64-apple-darwin');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Linux' })).toBeFocused();
  await expect(install).toContainText('x86_64-unknown-linux-gnu');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'From source' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(install).toContainText('pnpm install --frozen-lockfile');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'macOS' })).toBeFocused();
  const agents = page.getByRole('region', { name: 'Agent setup' });
  await expect(agents).toContainText('claude mcp add modulelens -- modulelens mcp');
  await page.getByRole('tab', { name: 'Codex' }).click();
  await expect(agents).toContainText('codex mcp add modulelens -- modulelens mcp');
});

async function smallestVisibleFontSize(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    let min = Infinity;
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const hasText = [...el.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
      );
      if (!hasText || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || el.closest('.sr-only,[aria-hidden="true"]')) continue;
      min = Math.min(min, parseFloat(style.fontSize));
    }
    return min;
  });
}

test('accessibility baseline: text floor and arrow keys in the list', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
  expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
  const first = page.getByRole('option').first();
  const last = page.getByRole('option').last();
  await expect(last).toHaveAttribute('tabindex', '-1');
  await page.getByRole('option', { selected: true }).focus();
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.getByRole('heading', { name: 'Node has this module. The browser does not.' }),
  ).toBeVisible();
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(first).toBeFocused();
});

test('theme follows the system and survives blocked storage', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await page.goto('http://127.0.0.1:5174/modulelens/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Switch to dark theme' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('site keeps one heading outline and the text floor', async ({ page }) => {
  await page.goto('http://127.0.0.1:5174/modulelens/');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 3, name: /imports\.$/ })).toBeVisible();
  expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
});

test('creator attribution is accessible on app and site with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const url of ['http://127.0.0.1:5173/', 'http://127.0.0.1:5174/modulelens/']) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width: colorScheme === 'light' ? 390 : 1536, height: 960 });
      await page.goto(url);
      const credit = page.getByRole('link', {
        name: 'Made with love by Andreas Armanious — GitHub profile',
      });
      await expect(credit).toHaveCount(1);
      await expect(credit).toHaveAttribute('href', 'https://github.com/straumandi');
      await credit.scrollIntoViewIfNeeded();
      await expect(credit).toBeVisible();
      await credit.focus();
      await expect(credit).toBeFocused();
      await expect(credit).toHaveCSS('outline-style', 'solid');
      await credit.hover();
      await expect(credit.locator('.creator-heart')).toHaveCSS('animation-name', 'none');
      const heartRed = colorScheme === 'dark' ? 'rgb(255, 59, 59)' : 'rgb(225, 29, 46)';
      await expect(credit.locator('.creator-heart')).toHaveCSS('color', heartRed);
      await expect(credit.locator('.creator-heart')).toHaveCSS('fill', heartRed);
      const box = await credit.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: preview(
          'creator-modulelens-' + colorScheme + (url.includes('5174') ? '-site.png' : '-app.png'),
        ),
        fullPage: false,
      });
    }
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`design matrix: ${theme} app and site remain readable across screen sizes`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    await page.addInitScript((theme) => localStorage.setItem('modulelens-theme', theme), theme);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const surface of ['app', 'site']) {
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 960 });
        await page.goto(surface === 'app' ? '/' : 'http://127.0.0.1:5174/modulelens/');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await openAnswer(page);
        await expect(page.getByRole('heading', { name: aliasAnswer })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
        const logo = page.locator('img.brand-mark').first();
        await expect(logo).toBeVisible();
        expect(await logo.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(
          0,
        );
        await page.locator('.evidence summary').filter({ hasText: 'Node' }).click();
        const response = page.getByRole('region', { name: 'Node: Resolver response' });
        await expect(response).toBeVisible();
        expect(await response.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(320);
        await response.focus();
        await expect(response).toBeFocused();
        await page.keyboard.press('End');
        await expect.poll(() => response.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        await page.getByText('Where this comes from, and its limits').click();
        const audit = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
          .analyze();
        expect(audit.violations, `${surface}, ${theme}, ${width}px`).toEqual([]);
        await page.goto(surface === 'app' ? '/' : 'http://127.0.0.1:5174/modulelens/');
        await page.screenshot({
          path: preview(`${surface}-${theme}-${width}.png`),
          fullPage: true,
        });
        if (surface === 'app' && width === 1280) {
          await page.setViewportSize({ width: 1536, height: 1024 });
          await page.screenshot({ path: preview(`inspector-${theme}.png`), fullPage: true });
        }
        if (surface === 'site' && width === 1280) {
          const hero = await page.locator('.s-hero').boundingBox();
          if (!hero) throw new Error('Expected the resolution story hero.');
          await page.screenshot({
            path: preview(`hero-${theme}.png`),
            fullPage: true,
            clip: { x: 0, y: 0, width, height: Math.ceil(hero.y + hero.height) },
          });
        }
      }
    }
    expect(errors).toEqual([]);
  });
}

test('setup reports clipboard failure and leaves the commands available', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) },
    });
  });
  await page.goto('http://127.0.0.1:5174/modulelens/');
  await page.getByRole('button', { name: 'Copy install commands' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Select the text to copy it' }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Install commands' })).toContainText(
    'modulelens demo',
  );
});

test('a saved report is usable without trusting the current live project', async ({ page }) => {
  const server = await startServer(false);
  const examples = parseRecordedExamples(
    JSON.parse(await fs.readFile('packages/contracts/demo.json', 'utf8')),
  );
  let starts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/analyses')) starts++;
  });
  try {
    await page.goto(server.url);
    await expect(
      page.getByRole('heading', { name: 'Do you trust @modulelens/demo?' }),
    ).toBeVisible();
    await page.locator('input[type=file]').setInputFiles({
      name: 'offline.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(examples.reports[0])),
    });
    await expect(page.getByRole('status').filter({ hasText: 'Saved report.' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Do you trust @modulelens/demo?' })).toHaveCount(
      0,
    );
    await expect(answers(page)).toHaveCount(examples.reports[0].observations.length);
    await expect(
      page.getByRole('heading', { name: answer(examples.reports[0]).title, exact: true }),
    ).toBeVisible();
    expect(starts).toBe(0);
  } finally {
    server.close();
  }
});

for (const delayed of ['imports', 'analysis'] as const) {
  test(`saved report stops live work after a late ${delayed} response`, async ({ page }) => {
    const server = await startServer(true);
    const examples = parseRecordedExamples(
      JSON.parse(await fs.readFile('packages/contracts/demo.json', 'utf8')),
    );
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let seen!: () => void;
    const requested = new Promise<void>((resolve) => {
      seen = resolve;
    });
    let starts = 0,
      polls = 0,
      cancellations = 0;
    await page.route(/\/api\/analyses(?:\/[^/]+)?$/, async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        starts++;
        if (delayed === 'analysis') {
          seen();
          await held;
        }
        return route.fulfill({ json: { id: 'offline-race', status: 'resolving' } });
      }
      if (method === 'DELETE') {
        cancellations++;
        return route.fulfill({ json: { id: 'offline-race', status: 'cancelled' } });
      }
      polls++;
      return route.fulfill({ json: { id: 'offline-race', status: 'resolving' } });
    });
    if (delayed === 'imports')
      await page.route('**/api/imports', async (route) => {
        seen();
        await held;
        await route.continue();
      });
    try {
      await page.goto(server.url);
      await requested;
      await page.locator('input[type=file]').setInputFiles({
        name: 'offline.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(examples.reports[0])),
      });
      await expect(page.getByRole('status').filter({ hasText: 'Saved report.' })).toBeVisible();
      release();
      if (delayed === 'analysis') await expect.poll(() => cancellations).toBe(1);
      await page.waitForTimeout(800); // More than two polling intervals after the held response.
      expect(starts).toBe(delayed === 'imports' ? 0 : 1);
      expect(polls).toBe(0);
      await expect(answers(page)).toHaveCount(examples.reports[0].observations.length);
      await expect(
        page.getByRole('heading', { name: answer(examples.reports[0]).title, exact: true }),
      ).toBeVisible();
    } finally {
      release();
      server.close();
    }
  });
}

test('late starts are cancelled and refresh keeps a visibly stale matching result', async ({
  page,
}) => {
  const server = await startServer(true);
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let firstId = '';
  let starts = 0;
  const deleted: string[] = [];
  await page.route('**/api/analyses', async (route) => {
    const response = await route.fetch();
    const body = parseAnalysisTask(await response.json());
    starts++;
    if (starts === 1) {
      firstId = body.id;
      await held;
    }
    await route.fulfill({ response });
  });
  await page.route(/\/api\/analyses\/[^/]+$/, async (route) => {
    if (route.request().method() === 'DELETE')
      deleted.push(route.request().url().split('/').at(-1) || '');
    await route.continue();
  });
  try {
    await page.goto(server.url);
    await expect.poll(() => firstId).not.toBe('');
    await row(page, '@modulelens/example-kit').click();
    await expect(page.getByRole('heading', { name: pairAnswer })).toBeVisible();
    release!();
    await expect.poll(() => deleted).toContain(firstId);
    await expect(page.getByRole('heading', { name: aliasAnswer })).toBeHidden();
    let finish: (() => void) | undefined;
    const refresh = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route('**/api/analyses', async (route) => {
      const response = await route.fetch();
      await refresh;
      await route.fulfill({ response });
    });
    await page.getByRole('button', { name: 'Re-run', exact: true }).click();
    await expect(page.getByText('Asking again…', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: pairAnswer })).toBeVisible();
    await page.getByText('Where this comes from, and its limits').click();
    await expect(page.getByText(/request 1\)/)).toBeVisible();
    finish!();
    await expect(page.getByText(/^Asked at /)).toBeVisible();
    await expect(page.getByText(/request 2\)/)).toBeVisible();
  } finally {
    release?.();
    server.close();
  }
});

test('cancellation failure remains actionable while resolving polls succeed', async ({ page }) => {
  const server = await startServer(true);
  let polls = 0;
  await page.route(/\/api\/analyses\/[^/]+$/, (route) => {
    if (route.request().method() === 'DELETE')
      return route.fulfill({ status: 503, json: { error: 'Worker cleanup unavailable.' } });
    polls++;
    return route.fulfill({ json: { id: 'held', status: 'resolving' } });
  });
  try {
    await page.goto(server.url);
    await page.getByRole('button', { name: 'Cancel analysis', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Cancellation failed: Worker cleanup unavailable.',
    );
    const before = polls;
    await expect.poll(() => polls).toBeGreaterThan(before + 1);
    await expect(page.getByRole('alert')).toContainText('Retry Cancel');
    await expect(page.getByRole('button', { name: 'Cancel analysis', exact: true })).toBeEnabled();
  } finally {
    server.close();
  }
});

test('saved evidence never inherits a previous live observation time or revision', async ({
  page,
}) => {
  const server = await startServer(true);
  const examples = parseRecordedExamples(
    JSON.parse(await fs.readFile('packages/contracts/demo.json', 'utf8')),
  );
  try {
    await page.goto(server.url);
    await expect(page.getByText(/^Asked at /)).toBeVisible();
    await page.getByText('Where this comes from, and its limits').click();
    await expect(page.getByText(/request 1\)/)).toBeVisible();
    await page.locator('input[type=file]').setInputFiles({
      name: 'offline.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(examples.reports[0])),
    });
    await expect(page.getByText('Saved report.', { exact: true })).toBeVisible();
    await page.getByText('Where this comes from, and its limits').click();
    await expect(page.getByText(/^Saved report from the project/)).toBeVisible();
    await expect(page.getByText(/request \d+/)).toHaveCount(0);
    await expect(page.getByText(/^Asked at /)).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: answer(examples.reports[0]).title, exact: true }),
    ).toBeVisible();
  } finally {
    server.close();
  }
});

test('a saved report marks only the resolvers whose version was not tested', async ({ page }) => {
  const examples = parseRecordedExamples(
    JSON.parse(await fs.readFile('packages/contracts/demo.json', 'utf8')),
  );
  const report = structuredClone(examples.reports.find((r) => r.observations.length === 3));
  if (!report) throw new Error('The recorded examples must contain a report with every resolver.');
  const note = (value: string) => ({
    kind: 'observation' as const,
    label: 'Unverified version',
    value: `${value} was not tested with ModuleLens.`,
  });
  for (const o of report.observations) {
    if (o.context === 'vite') {
      o.version = '8.4.99';
      o.evidence.unshift(note('Vite 8.4.99'));
    }
    if (o.context === 'node') o.version = 'v24.24.99';
    // The runtime is noted in every answer. It must not mark the TypeScript version.
    o.evidence.unshift(note('Node.js 24.24.99'));
  }
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({
    name: 'untested.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(report)),
  });
  await expect(page.getByText('8.4.99 · not tested', { exact: true })).toBeVisible();
  await expect(page.getByText('v24.24.99 · not tested', { exact: true })).toBeVisible();
  await expect(answers(page).filter({ hasText: 'not tested' })).toHaveCount(2);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  }
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(page.getByText('8.4.99 · not tested', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: preview('untested-version.png'), fullPage: true });
});

test('live discovery exposes skipped forms and scan limits without invented imports', async ({
  page,
}) => {
  const server = await startServer(true);
  await page.route('**/api/imports', async (route) => {
    const response = await route.fetch();
    const data: unknown = await response.json();
    if (typeof data !== 'object' || data === null) throw new Error('Expected discovery response.');
    await route.fulfill({
      json: {
        ...data,
        limited: true,
        skippedCount: 2,
        skipped: [
          { importer: 'src/computed.ts', line: 2, reason: 'computed' },
          { importer: 'src/unsupported.ts', line: 3, reason: 'unsupported' },
        ],
      },
    });
  });
  try {
    await page.goto(server.url);
    await expect(
      page.getByText('This project is large, so the list is not complete.', { exact: false }),
    ).toBeVisible();
    await page.getByText('2 imports or files skipped', { exact: true }).click();
    await expect(page.getByText('src/computed.ts:2 · computed', { exact: true })).toBeVisible();
    await expect(
      page.getByText('src/unsupported.ts:3 · unsupported', { exact: true }),
    ).toBeVisible();
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(audit.violations).toEqual([]);
  } finally {
    server.close();
  }
});

/** A writable copy of a small aliased project; the installed resolvers are linked from the demo. */
async function watchedProject() {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'modulelens-watch-ui-')));
  const put = async (name: string, content: unknown) => {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await fs.writeFile(
      path.join(root, name),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  };
  await put('package.json', { name: 'watched-ui', type: 'module' });
  await put('tsconfig.json', {
    compilerOptions: { moduleResolution: 'Bundler', baseUrl: '.', paths: { '@/*': ['src/*'] } },
  });
  await put('src/main.ts', "import { money } from '@/lib/money';\n");
  await put('src/other.ts', "import { money } from './lib/money';\n");
  await put('src/lib/money.ts', 'export const money = 1;\n');
  await fs.mkdir(path.join(root, 'node_modules'));
  for (const name of ['typescript', 'vite'])
    await fs.symlink(
      await fs.realpath(path.join(workspace, 'fixtures/demo/node_modules', name)),
      path.join(root, 'node_modules', name),
    );
  return { root, put, close: () => fs.rm(root, { recursive: true, force: true }) };
}

for (const theme of ['dark', 'light'] as const) {
  test(`watch mode marks results stale, refreshes them and survives a renamed import (${theme}) @live`, async ({
    page,
  }) => {
    const project = await watchedProject();
    const server = await startServer(true, {}, project.root, ['--watch']);
    await page.addInitScript((theme) => localStorage.setItem('modulelens-theme', theme), theme);
    try {
      await page.goto(server.url);
      const toggle = page.getByRole('button', { name: 'Watch project' });
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      const status = page.locator('#watch-status');
      await expect(status).toContainText('Watching 5 source, config and lock files.');
      // Discovery order follows the filesystem, so choose the aliased import explicitly.
      await row(page, '@/lib/money').click();
      const ask = page.getByRole('group', { name: 'Tools to ask' });
      await ask.getByRole('button', { name: 'TypeScript' }).click();
      await ask.getByRole('button', { name: 'Vite' }).click();
      await expect(answers(page)).toHaveCount(1);
      await expect(toolRow(page, 'Node')).toContainText('not found');
      // The last tool cannot be switched off.
      await expect(ask.getByRole('button', { name: 'Node' })).toBeDisabled();
      await ask.getByRole('button', { name: 'TypeScript' }).click();
      await expect(toolRow(page, 'TypeScript')).toContainText('src/lib/money.ts');
      await expect(page.getByText('Up to date', { exact: true })).toBeVisible();
      await page.getByText('Where this comes from, and its limits').click();
      await expect(page.getByText(/project state 1\)/)).toBeVisible();

      // Hold the refreshed analysis so the stale state is observable.
      let finish: (() => void) | undefined;
      const held = new Promise<void>((resolve) => {
        finish = resolve;
      });
      await page.route('**/api/analyses', async (route) => {
        const response = await route.fetch();
        await held;
        await route.fulfill({ response });
      });
      await project.put('tsconfig.json', { compilerOptions: { moduleResolution: 'Bundler' } });
      await expect(status).toContainText('Configuration changed: tsconfig.json.');
      await expect(page.getByText('Asking again…', { exact: true })).toBeVisible();
      await expect(toolRow(page, 'TypeScript')).toContainText('src/lib/money.ts');
      const audit = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
        .analyze();
      expect(audit.violations).toEqual([]);
      await page.screenshot({ path: preview(`watch-stale-${theme}.png`), fullPage: true });
      finish!();
      await expect(toolRow(page, 'TypeScript')).toContainText('not found');
      await expect(page.getByText('Up to date', { exact: true })).toBeVisible();
      await expect(page.getByText(/project state 2\)/)).toBeVisible();

      // The selected file disappears: the list says so instead of silently switching.
      await row(page, './lib/money').click();
      await fs.rename(
        path.join(project.root, 'src/other.ts'),
        path.join(project.root, 'src/renamed.ts'),
      );
      await expect(status).toContainText('Source changed: src/other.ts and 1 other file.');
      await expect(
        page.getByText('The import you chose is no longer in the project.'),
      ).toBeVisible();
      await expect(page.getByText('src/renamed.ts', { exact: true })).toBeVisible();

      // Keyboard: turning watching off is announced and keeps the last result.
      await toggle.focus();
      await page.keyboard.press('Enter');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await expect(status).toHaveText('Off. Results refresh when you select Re-run.');
      // Without watching the inspector cannot know whether the answer is still true.
      await expect(page.getByText('Up to date', { exact: true })).toHaveCount(0);
      await expect(page.getByText(/^Asked at /)).toBeVisible();
    } finally {
      server.close();
      await project.close();
    }
  });
}

test('reflow at 320 CSS pixels (400% zoom) keeps app and site usable without sideways scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const url of ['/', 'http://127.0.0.1:5174/modulelens/']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), url).toBe(
      true,
    );
  }
  await page.goto('/');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 320).toBe(true);
});

test('keyboard only: choose an import, inspect evidence, export and return focus', async ({
  page,
}) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to import inspection' })).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('textbox', { name: 'Search imports' })).toBeFocused();
  await page.keyboard.type('example-kit');
  // Search, filters, then one stop for the whole list.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(row(page, '@modulelens/example-kit')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: pairAnswer })).toBeVisible();
  const exportButton = page.getByRole('button', { name: 'Export', exact: true });
  await exportButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(exportButton).toBeFocused();
  // Open the help dialog with the keyboard; focus returns to its trigger as well.
  const help = page.getByRole('button', { name: 'Use your project' });
  await help.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
});

test('reduced motion: nothing keeps moving', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await openAnswer(page);
  const transitions = await page.evaluate(
    () =>
      [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => {
        const s = getComputedStyle(el);
        return (
          parseFloat(s.animationDuration) > 0.01 &&
          s.animationIterationCount === 'infinite' &&
          !el.closest('.spin')
        );
      }).length,
  );
  expect(transitions).toBe(0);
});

test('a project without literal imports explains discovery and offers the CLI next step', async ({
  page,
}) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'modulelens-empty-')));
  await fs.writeFile(path.join(root, 'package.json'), '{"name":"empty"}');
  await fs.mkdir(path.join(root, 'node_modules'));
  await fs.symlink(
    await fs.realpath(path.join(workspace, 'fixtures/demo/node_modules/typescript')),
    path.join(root, 'node_modules/typescript'),
  );
  const server = await startServer(true, {}, root);
  try {
    await page.goto(server.url);
    await expect(page.getByRole('heading', { name: 'No imports to inspect yet.' })).toBeVisible();
    await expect(
      page.getByText(/^ModuleLens reads .* and found no import with a fixed name\.$/),
    ).toBeVisible();
    await expect(
      page.getByText('modulelens explain --file src/index.ts --import <specifier> --trust'),
    ).toBeVisible();
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
      .analyze();
    expect(audit.violations).toEqual([]);
  } finally {
    server.close();
    await fs.rm(root, { recursive: true, force: true });
  }
});
