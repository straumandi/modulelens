import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from './support/server.mjs';
import {
  validateAnalysisTask,
  validateApiError,
  validateImportList,
  validateSessionInfo,
  validateTrustGranted,
} from '../packages/contracts/generated/validators.js';
// Every real response must satisfy the generated browser contract before the UI may use it.
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors) + ' ' + JSON.stringify(body));
  return body;
};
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
    const unauthorized = await fetch(server.origin + '/api/session');
    assert.equal(unauthorized.status, 401);
    valid(validateApiError, await unauthorized.json());
    valid(validateSessionInfo, await (await request('/session')).json());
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
    const untrusted = await request('/imports');
    assert.equal(untrusted.status, 403);
    valid(validateApiError, await untrusted.json());
    const trust = await request('/trust', { method: 'POST', body: '{}' });
    assert.equal(trust.status, 200);
    valid(validateTrustGranted, await trust.json());
    const imports = valid(validateImportList, await (await request('/imports')).json());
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
    const { id } = valid(validateAnalysisTask, await start.json());
    let result;
    for (let i = 0; i < 60; i++) {
      result = valid(validateAnalysisTask, await (await request('/analyses/' + id)).json());
      if (!['queued', 'resolving'].includes(result.status)) break;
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
      invalid = valid(
        validateAnalysisTask,
        await (await request('/analyses/' + traversal.id)).json(),
      );
      if (!['queued', 'resolving'].includes(invalid.status)) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(invalid.status, 'failed');
    const pending = valid(
      validateAnalysisTask,
      await (
        await request('/analyses', {
          method: 'POST',
          body: JSON.stringify({
            importer: 'src/server.ts',
            specifier: 'node:path',
            contexts: ['node'],
          }),
        })
      ).json(),
    );
    let stopped = valid(
      validateAnalysisTask,
      await (await request('/analyses/' + pending.id, { method: 'DELETE' })).json(),
    );
    for (let i = 0; i < 60 && ['queued', 'resolving'].includes(stopped.status); i++) {
      await new Promise((r) => setTimeout(r, 50));
      stopped = valid(
        validateAnalysisTask,
        await (await request('/analyses/' + pending.id)).json(),
      );
    }
    assert.ok(['cancelled', 'completed', 'failed'].includes(stopped.status), stopped.status);
    assert.match(invalid.error, /inside the selected project/);
    const security = await fetch(server.origin);
    assert.match(security.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  } finally {
    server.close();
  }
});
