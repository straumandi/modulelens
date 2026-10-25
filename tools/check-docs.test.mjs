import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { check, slug } from './check-docs.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('heading anchors follow GitHub slugs', () => {
  assert.equal(slug('Save and reopen reports'), 'save-and-reopen-reports');
  assert.equal(slug('Support, security and conduct'), 'support-security-and-conduct');
  assert.equal(
    slug('CLI bridge versus typed Engine client'),
    'cli-bridge-versus-typed-engine-client',
  );
});

test('broken links, missing anchors and personal paths are reported', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modulelens-docs-check-'));
  const rel = path.relative(root, dir);
  try {
    fs.writeFileSync(
      path.join(dir, 'a.md'),
      '# Title\n\n[ok](b.md#real-heading) [gone](missing.md) [anchor](b.md#nope) [self](#title)\n\nSee /Users/someone/project.\n',
    );
    fs.writeFileSync(path.join(dir, 'b.md'), '## Real heading\n\n```sh\n# not a heading\n```\n');
    const problems = check([`${rel}/a.md`, `${rel}/b.md`]);
    assert.deepEqual(problems.sort(), [
      `${rel}/a.md: broken link missing.md`,
      `${rel}/a.md: contains a personal home-directory path`,
      `${rel}/a.md: missing anchor b.md#nope`,
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
