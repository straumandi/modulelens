// Checks tracked Markdown: relative links point at existing files, #anchors match a heading,
// and no personal home-directory paths are published. External URLs are not fetched.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const listed = () =>
  execFileSync('git', ['ls-files', '*.md'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    // .engineering/ holds templates rendered into AGENTS.md, whose links resolve from the root.
    .filter(
      (f) =>
        f &&
        !f.includes('node_modules/') &&
        !f.startsWith('fixtures/') &&
        !f.startsWith('.engineering/'),
    );

/** GitHub's heading anchor: lowercase, punctuation removed, spaces to hyphens. */
export const slug = (heading) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
const anchors = new Map();
function anchorsOf(file) {
  if (!anchors.has(file)) {
    const text = fs.readFileSync(path.join(root, file), 'utf8').replace(/```[\s\S]*?```/g, '');
    anchors.set(
      file,
      new Set([...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => slug(m[1].replace(/`/g, '')))),
    );
  }
  return anchors.get(file);
}

/** Problems in the given Markdown files (paths relative to the repository root). */
export function check(files) {
  const problems = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    if (/\/Users\/[a-z]|\/home\/[a-z][a-z0-9_-]*\//i.test(prose))
      problems.push(`${file}: contains a personal home-directory path`);
    const links = [
      ...[...prose.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1]),
      ...[...prose.matchAll(/href="([^"]+)"/g)].map((m) => m[1]),
    ];
    for (const link of links) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue;
      const [target, anchor] = link.split('#');
      const resolved = target ? path.normalize(path.join(path.dirname(file), target)) : file;
      if (target && !fs.existsSync(path.join(root, resolved))) {
        problems.push(`${file}: broken link ${link}`);
        continue;
      }
      if (anchor && resolved.endsWith('.md') && !anchorsOf(resolved).has(anchor))
        problems.push(`${file}: missing anchor ${link}`);
    }
  }
  return problems;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = listed();
  const problems = check(files);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(`Checked links and anchors in ${files.length} Markdown files.`);
}
