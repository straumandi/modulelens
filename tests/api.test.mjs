import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from './support/server.mjs';
test('local API requires credentials, validates origin, gates trust, and resolves real imports', async () => {
  const server = await startServer();
  const request = (url, options = {}) =>
    fetch(server.origin + '/api' + url, {
      ...options,
      headers: {
        Authorization: 'Bearer ' + server.token,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
  try {
    assert.equal((await fetch(server.origin + '/api/session')).status, 401);
    assert.equal(
      (await request('/session', { headers: { Origin: 'https://other.example' } })).status,
      403,
    );
    const badHost = await new Promise((resolve, reject) => {
      const req = http.request(
        server.origin + '/api/session',
        { headers: { Host: 'other.example', Authorization: 'Bearer ' + server.token } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(badHost, 403);
    assert.equal((await request('/imports')).status, 403);
    assert.equal((await request('/trust', { method: 'POST', body: '{}' })).status, 200);
    const imports = await (await request('/imports')).json();
    assert.equal(imports.imports.length, 6);
    const start = await request('/analyses', {
      method: 'POST',
      body: JSON.stringify({
        importer: 'src/server.ts',
        specifier: '@/lib/money',
        contexts: ['typescript', 'vite', 'node'],
        mode: 'esm',
      }),
    });
    const { id } = await start.json();
    let result;
    for (let i = 0; i < 60; i++) {
      result = await (await request('/analyses/' + id)).json();
      if (result.status !== 'resolving') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(result.status, 'completed', JSON.stringify(result));
    assert.equal(result.report.finding.ruleId, 'alias-runtime-gap');
    assert.equal(JSON.stringify(result).includes(server.token), false);
    const traversal = await (
      await request('/analyses', {
        method: 'POST',
        body: JSON.stringify({
          importer: '../../README.md',
          specifier: 'x',
          contexts: ['node'],
          mode: 'esm',
        }),
      })
    ).json();
    let invalid;
    for (let i = 0; i < 50; i++) {
      invalid = await (await request('/analyses/' + traversal.id)).json();
      if (invalid.status !== 'resolving') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(invalid.status, 'failed');
    assert.match(invalid.error, /inside the selected project/);
    const security = await fetch(server.origin);
    assert.match(security.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  } finally {
    server.close();
  }
});
