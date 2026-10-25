import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const workspace = fileURLToPath(new URL('../..', import.meta.url));
export const binary =
  process.env.MODULELENS_BINARY ||
  path.join(workspace, 'target/debug/modulelens' + (process.platform === 'win32' ? '.exe' : ''));
export async function startServer(
  trusted = false,
  env = {},
  project = path.join(workspace, 'fixtures/demo'),
  args = [],
) {
  const root = workspace;
  const child = spawn(
    binary,
    ['open', project, '--no-browser', ...(trusted ? ['--trust'] : []), ...args],
    {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
    },
  );
  let output = '',
    stderr = '';
  child.stderr.on('data', (c) => {
    stderr += c;
  });
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Local server did not start: ' + stderr));
    }, 12000);
    child.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Local server exited (${code}): ${stderr}`));
    });
    child.stdout.on('data', (c) => {
      output += c;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\/#session=[a-z0-9-]+/);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    });
  });
  const parsed = new URL(url);
  const token = new URLSearchParams(parsed.hash.slice(1)).get('session');
  return { url, origin: parsed.origin, token, child, close: () => child.kill('SIGINT') };
}
