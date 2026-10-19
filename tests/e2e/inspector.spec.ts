import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
const preview = (file: string) =>
  path.join(process.env.MODULELENS_PREVIEW_DIR || 'test-results/preview', file);
import { startServer } from '../support/server.mjs';

test('recorded results, scope changes, search, evidence, and privacy-aware export', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'The alias stops before the runtime.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Node · ESM', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'The selected resolvers found a target.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '@modulelens/example-kit', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Different files. The same package.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Export report', exact: true }).click();
  await expect(page.getByLabel('Include source excerpt')).not.toBeChecked();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON', exact: true }).click();
  const filename = await (await download).path();
  expect(filename).toBeTruthy();
  const data: unknown = JSON.parse(await fs.readFile(filename!, 'utf8'));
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
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('textbox', { name: 'Search imports' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Search imports' }).fill('not-an-import');
  await expect(page.getByText('No matching literal imports.')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const theme of ['dark', 'light'] as const) {
  test(`${theme} theme is accessible and captured for review`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem('modulelens-theme', theme), theme);
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'The alias stops before the runtime.' }),
    ).toBeVisible();
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(audit.violations).toEqual([]);
    await page.screenshot({ path: preview(`app-${theme}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test('mobile layout stays within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'The alias stops before the runtime.' }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Inspect Node · ESM evidence: Unresolved' }).click();
  await expect(page.getByRole('tabpanel').getByText('Resolver response')).toBeVisible();
  await page.screenshot({ path: preview('app-mobile.png'), fullPage: true });
});

test('live local session gates trust and queries actual project tools', async ({ page }) => {
  const server = await startServer();
  try {
    await page.goto(server.url);
    await expect(
      page.getByRole('heading', { name: 'Your project, your permission.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Trust project for this session' }).click();
    await expect(
      page.getByRole('heading', { name: 'The alias stops before the runtime.' }),
    ).toBeVisible();
    await expect(page.getByText('Live observations', { exact: true })).toBeVisible();
    expect(page.url()).not.toContain('session=');
    await page.getByRole('button', { name: 'Inspect Node · ESM evidence: Unresolved' }).click();
    await expect(page.getByRole('tabpanel').getByText('Resolver response')).toBeVisible();
  } finally {
    server.close();
  }
});

test('project site explains the tool and contains a working recorded inspector', async ({
  page,
}) => {
  await page.goto('http://127.0.0.1:5174/modulelens/');
  await expect(page.getByRole('heading', { name: 'One import. Three realities.' })).toBeVisible();
  await page.getByRole('link', { name: 'Explore the inspector' }).click();
  await expect(
    page.getByRole('heading', { name: 'The alias stops before the runtime.' }),
  ).toBeVisible();
  const audit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(audit.violations).toEqual([]);
  await page.screenshot({ path: preview('site-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: preview('site-mobile.png'), fullPage: true });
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

test('accessibility baseline: text floor and keyboard tabs', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'The alias stops before the runtime.' }),
  ).toBeVisible();
  expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
  const first = page.getByRole('tab', { name: 'Configuration' });
  const last = page.getByRole('tab', { name: 'Trace' });
  await expect(last).toHaveAttribute('tabindex', '-1');
  await first.focus();
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(last).toBeFocused();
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
  await expect(page.getByRole('heading', { level: 3, name: 'Follow the import.' })).toBeVisible();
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
