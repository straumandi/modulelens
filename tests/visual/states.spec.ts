// Deterministic visual baselines for critical app/site views and launch-specific states.
// Live states use the production build with a mocked local API, a fixed clock and fixed
// data, so only rendering can change a screenshot. Run with `pnpm test:visual`.
import { test, expect, type Page } from '@playwright/test';
import { parseRecordedExamples, type Report } from '../../packages/contracts';
import { answer, opening } from '../../packages/ui/wording';
import { readFileSync } from 'node:fs';

const examples = parseRecordedExamples(
  JSON.parse(readFileSync('packages/contracts/demo.json', 'utf8')),
);
const alias = examples.reports.find(
  (r) =>
    r.importer === 'src/server.ts' && r.specifier === '@/lib/money' && r.observations.length === 3,
)!;
// The one sentence on top of the recorded example.
const summary = opening(
  examples.imports.map((i) =>
    examples.reports.find(
      (r) =>
        r.importer === i.importer && r.specifier === i.specifier && r.observations.length === 3,
    )!,
  ),
).title;
const app = 'http://127.0.0.1:4173/';
const site = 'http://127.0.0.1:4174/modulelens/';
type Theme = 'light' | 'dark';

async function open(page: Page, url: string, theme: Theme) {
  await page.clock.setFixedTime(new Date('2026-10-26T12:00:00Z'));
  await page.addInitScript((t) => localStorage.setItem('modulelens-theme', t), theme);
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
}
const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });

interface Live {
  trusted?: boolean;
  session?: 'ok' | 'down';
  imports?: { importer: string; specifier: string; line: number }[];
  report?: Report;
  analysis?: 'completed' | 'failed' | 'cancelled';
  watch?: unknown;
}
/** A local session served by the production bundle with every API response fixed. */
async function live(page: Page, theme: Theme, options: Live) {
  const imports = (options.imports ?? examples.imports).map((i) => ({
    ...i,
    id: `${i.importer}:${i.line}:${i.specifier}`,
  }));
  const report = options.report ?? alias;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (url.pathname === '/api/session')
      return options.session === 'down'
        ? json({ error: 'The local service is not responding. Restart `modulelens open`.' }, 503)
        : json({
            projectName: 'checkout-service',
            trusted: options.trusted ?? true,
            version: '0.1.0',
            preview: true,
          });
    if (url.pathname === '/api/imports')
      return json({ imports, limited: false, skipped: [], skippedCount: 0, generation: 1 });
    if (url.pathname === '/api/watch')
      return json(options.watch ?? { state: 'off', generation: 1 });
    if (url.pathname === '/api/analyses' && method === 'POST')
      return json({ status: 'queued', id: 'a1' });
    if (url.pathname.startsWith('/api/analyses/')) {
      if (method === 'DELETE') return json({ status: 'cancelled', id: 'a1' });
      if (options.analysis === 'failed')
        return json({
          status: 'failed',
          id: 'a1',
          error:
            'Vite configuration failed to load: Cannot find module "vite-plugin-legacy". Install the plugin or remove it from vite.config.ts, then Re-run.',
        });
      if (options.analysis === 'cancelled') return json({ status: 'cancelled', id: 'a1' });
      return json({ status: 'completed', id: 'a1', generation: 1, report });
    }
    return route.fulfill({ status: 404, json: { error: 'Not mocked' } });
  });
  await open(page, `${app}#session=visual-test`, theme);
}

for (const theme of ['light', 'dark'] as const) {
  test(`recorded inspector (${theme})`, async ({ page }) => {
    await open(page, app, theme);
    await expect(page.getByRole('heading', { name: answer(alias).title })).toBeVisible();
    await shot(page, `app-recorded-${theme}`);
  });
  test(`project site (${theme})`, async ({ page }) => {
    await open(page, site, theme);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, `site-${theme}`);
  });
  test(`live result (${theme})`, async ({ page }) => {
    await live(page, theme, {});
    await expect(page.getByText(/^Asked at /)).toBeVisible();
    await shot(page, `live-result-${theme}`);
  });
}

test('recorded inspector on a phone (dark)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app, 'dark');
  await expect(page.getByRole('heading', { name: summary })).toBeVisible();
  await shot(page, 'app-mobile-dark');
});

test('one import on a phone (dark)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app, 'dark');
  await page.getByRole('option', { selected: true }).click();
  await expect(page.getByRole('heading', { name: answer(alias).title })).toBeVisible();
  // Full-page shots of a scrolled page would show the skip link in the middle.
  await page.evaluate(() => scrollTo(0, 0));
  await shot(page, 'app-mobile-detail-dark');
});

test('trust gate (light)', async ({ page }) => {
  await live(page, 'light', { trusted: false });
  await expect(page.getByRole('heading', { name: 'Do you trust checkout-service?' })).toBeVisible();
  await shot(page, 'trust-gate-light');
});

test('local service unavailable (dark)', async ({ page }) => {
  await live(page, 'dark', { session: 'down' });
  await expect(page.getByRole('alert')).toContainText('not responding');
  await shot(page, 'service-down-dark');
});

test('no literal imports discovered (light)', async ({ page }) => {
  await live(page, 'light', { imports: [] });
  await expect(page.getByRole('heading', { name: 'No imports to inspect yet.' })).toBeVisible();
  await shot(page, 'no-imports-light');
});

test('resolver failure keeps a next action (dark)', async ({ page }) => {
  await live(page, 'dark', { analysis: 'failed' });
  await expect(page.getByRole('alert')).toContainText('vite-plugin-legacy');
  await shot(page, 'analysis-failed-dark');
});

test('cancelled analysis (light)', async ({ page }) => {
  await live(page, 'light', { analysis: 'cancelled' });
  await expect(page.getByRole('heading', { name: 'Analysis cancelled.' })).toBeVisible();
  await shot(page, 'analysis-cancelled-light');
});

test('watching with a stale result (light)', async ({ page }) => {
  await live(page, 'light', {
    watch: {
      state: 'watching',
      generation: 1,
      observed: 214,
      limited: false,
      lastChange: { paths: ['tsconfig.json'], total: 3, configuration: true },
    },
  });
  await expect(page.locator('#watch-status')).toContainText('Configuration changed');
  // The watch line can appear while the analysis is still running.
  await expect(page.getByRole('heading', { name: answer(alias).title })).toBeVisible();
  await shot(page, 'watching-light');
});

test('long identifiers wrap instead of overflowing (dark)', async ({ page }) => {
  const specifier =
    '@acme/platform-observability-instrumentation/' + 'segments/'.repeat(8) + 'index';
  const importer =
    'packages/' + 'deeply-nested-workspace-package/'.repeat(5) + 'src/entry.server.ts';
  const report: Report = {
    ...alias,
    specifier,
    importer,
    observations: alias.observations.map((o) => ({
      ...o,
      target: o.target
        ? o.target.replace('src/', importer.replace('entry.server.ts', ''))
        : o.target,
    })),
  };
  await page.setViewportSize({ width: 1024, height: 900 });
  await live(page, 'dark', { imports: [{ importer, specifier, line: 12 }], report });
  await expect(page.getByText(/^Asked at /)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'long-identifiers-dark');
});

test('empty search (light)', async ({ page }) => {
  await open(page, app, 'light');
  await page.getByRole('textbox', { name: 'Search imports' }).fill('no-such-import');
  await expect(page.getByText('Nothing matches')).toBeVisible();
  await shot(page, 'empty-search-light');
});

test('export review dialog (dark)', async ({ page }) => {
  await open(page, app, 'dark');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveScreenshot('export-dialog-dark.png');
});

test('saved report as offline evidence (light)', async ({ page }) => {
  await open(page, app, 'light');
  await page.locator('input[type=file]').setInputFiles({
    name: 'saved-report.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(alias)),
  });
  await expect(page.getByText('Saved report.')).toBeVisible();
  // The toast disappears after three seconds; wait so it is not part of the baseline.
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 5000 });
  await shot(page, 'saved-report-light');
});
