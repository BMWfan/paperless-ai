import { afterEach, beforeEach, expect, it } from 'vitest';
import { createHarness, type Harness } from '../helpers/appHarness.js';

let h: Harness;
let headers: { cookie: string };
const url = '/api/inventory/reconcile';
const run = (options = {}) => h.inject({ method: 'POST', url, headers, payload: { preview: false, ...options } });
const options = async () => (await h.inject({ method: 'GET', url: '/api/inventory/options', headers })).json();

beforeEach(async () => {
  h = await createHarness();
  headers = { cookie: await h.login() };
});
afterEach(async () => {
  await h.close();
});

it('restricts reconciliation to same-origin sessions, with no writes to the source', async () => {
  expect((await h.inject({ method: 'POST', url, payload: {} })).statusCode).toBe(401);
  expect((await h.inject({ method: 'POST', url, headers: h.apiKeyHeaders(), payload: {} })).statusCode).toBe(403);
  expect(
    (await h.inject({ method: 'POST', url, headers: { ...headers, origin: 'https://other.invalid' }, payload: {} })).statusCode,
  ).toBe(403);
  expect((await run({ preview: true })).json()).toMatchObject({ total: 0, preview: true });
});

it('paginates tied timestamps, loads only deltas and never identifies disappeared records as deletions', async () => {
  const d = { title: 'Same title', document_type: 1, correspondent: 2, modified: '2025-01-01T10:00:00Z' };
  for (let id = 1; id <= 252; id++) h.paperless.addDocument({ ...d, id, title: id < 3 ? d.title : 'Unique ' + id });
  const first = (await run({ preview: true })).json();
  expect(first).toMatchObject({ total: 252, added: 252, changed: 0 });
  expect(first.duplicates).toHaveLength(1);
  expect(first.duplicates[0]).toMatchObject([{ id: 1, url: h.ctx.documentLink(1) }, { id: 2 }]);
  expect((await run()).json().added).toBe(252);
  const start = h.paperless.requests.length;
  h.paperless.editDocument(1, { title: 'Different' });
  h.paperless.deleteDocument(2);
  h.paperless.addDocument({ id: 253 });
  const next = (await run()).json();
  expect(next).toMatchObject({ total: 252, added: 1, changed: 1, unavailable: 1, duplicates: [] });
  const requests = h.paperless.requests.slice(start).filter((r) => r.path.endsWith('/documents/'));
  expect(requests.filter((r) => r.query.id__in).map((r) => r.query.id__in)).toEqual(['1,253']);
  expect(requests.every((r) => r.method === 'GET' && !r.query.fields.includes('content'))).toBe(true);
  expect((await run()).json()).toMatchObject({ added: 0, changed: 0, unavailable: 0 });
  expect(h.llm.chatRequests()).toHaveLength(0);
});

it('leaves the checkpoint intact on permission failure, count drift or an interrupted read', async () => {
  const doc = h.paperless.addDocument({ id: 1 });
  expect((await run()).statusCode).toBe(200);
  h.paperless.editDocument(1, { title: 'Edited' });
  h.paperless.intercept = (r) => (r.path.endsWith('/documents/') ? { status: 403 } : undefined);
  expect((await run()).statusCode).toBeGreaterThanOrEqual(400);
  h.paperless.intercept = (r) =>
    r.path.endsWith('/documents/') ? { status: 200, body: { count: 2, results: [doc], next: null } } : undefined;
  expect((await run()).statusCode).toBe(409);
  h.paperless.intercept = (r) => {
    if (r.query.id__in) h.paperless.editDocument(1, { title: 'Concurrent' });
    return undefined;
  };
  expect((await run()).statusCode).toBe(409);
  h.paperless.intercept = null;
  expect((await run()).json()).toMatchObject({ added: 0, changed: 1 });
});

it('projects only selected review fields, handles holds and ambiguity, and blocks definition drift', async () => {
  h.paperless.addCustomField('Check', 'date', null, 11);
  h.paperless.addCustomField('Warranty', 'date', null, 12);
  h.paperless.addCustomField('Hold', 'boolean', null, 13);
  h.paperless.addCustomField('Status', 'string', null, 14);
  h.paperless.addDocument({
    id: 1,
    custom_fields: [
      { field: 11, value: '2024-02-29' },
      { field: 12, value: '2025-02-29' },
      { field: 13, value: true },
      { field: 14, value: 'signed' },
      { field: 14, value: 'declined' },
    ],
  });
  const { snapshotDigest } = await options();
  const fields = { review: 11, warranty: 12, hold: 13, signature: 14 };
  expect((await run({ snapshotDigest, fields: { review: 11, warranty: 11 } })).statusCode).toBe(400);
  const res = await run({ snapshotDigest, fields });
  expect(res.json().reviews[0].values).toEqual({ review: '2024-02-29', warranty: null, hold: true, signature: null });
  expect((await options()).selection).toEqual(fields);
  h.paperless.addCustomField('Replaced', 'string', null, 14);
  expect((await run({ snapshotDigest, fields })).statusCode).toBe(409);
  expect(await options()).toMatchObject({ selection: {}, rebuild: true });
  expect((await run({ rebuild: true, preview: true })).json().reviews).toEqual([]);
  expect((await options()).rebuild).toBe(true);
});

it('requires a current preview for replacement, including when removing all mappings', async () => {
  await run();
  const preview = (await run({ rebuild: true, preview: true })).json();
  expect((await run({ rebuild: true })).statusCode).toBe(409);
  expect((await run()).statusCode).toBe(200);
  expect((await run({ rebuild: true, previewToken: preview.previewToken })).statusCode).toBe(409);
  const fresh = (await run({ rebuild: true, preview: true })).json();
  expect((await run({ rebuild: true, previewToken: fresh.previewToken })).statusCode).toBe(200);
});

it('allows confirmed local cleanup even when Paperless is offline', async () => {
  h.paperless.addDocument({ id: 1 });
  expect((await run()).json().added).toBe(1);
  h.paperless.intercept = () => ({ status: 503 });
  const forget = (confirm: boolean) => h.inject({ method: 'POST', url: '/api/inventory/forget', headers, payload: { confirm } });
  expect((await forget(false)).statusCode).toBe(400);
  expect((await forget(true)).statusCode).toBe(200);
  h.paperless.intercept = null;
  expect((await run()).json().added).toBe(1);
});
