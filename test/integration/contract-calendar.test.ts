import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analysisJson, createHarness, type Harness } from '../helpers/appHarness.js';
import type { ContractCalendarPreview } from '../../src/shared/contracts.js';
let h: Harness, headers: { cookie: string };
beforeEach(async () => {
  h = await createHarness({ config: { processing: { functions: { events: true } } } });
  headers = { cookie: await h.login() };
  h.paperless.addDocumentType('Contract', 10);
  h.paperless.addCustomField('Ends', 'date', null, 22);
  h.paperless.addCustomField('Cancel', 'date', null, 23);
  h.paperless.addDocument({ id: 1, title: '<img src=x> Contract', document_type: 10, custom_fields: [{ field: 22, value: '2032-02-29' }, { field: 23, value: '2031-12-31' }] });
  const metadata = (await h.inject({ method: 'GET', url: '/api/contracts/settings', headers })).json();
  expect((await h.inject({ method: 'PUT', url: '/api/contracts/settings', headers, payload: { snapshotDigest: metadata.snapshotDigest, documentTypeIds: [10], fields: { end: 22, cancelBy: 23 } } })).statusCode).toBe(200);
});
afterEach(async () => h.close());
const preview = async () => {
  const r = await h.inject({ method: 'GET', url: '/api/contracts/1/calendar-preview', headers });
  expect(r.statusCode).toBe(200); return r.json<ContractCalendarPreview>();
};
const confirm = (p: ContractCalendarPreview, roles = ['end']) => h.inject({ method: 'POST', url: '/api/contracts/1/calendar-confirm', headers,
  payload: { entries: p.dates.filter(d => roles.includes(d.role)).map(({ role, snapshotDigest }) => ({ role, snapshotDigest })) } });
describe('Explicit contract calendar confirmation', () => {
  it('previews only native metadata, requires explicit valid selection and rejects API keys/cross-origin requests', async () => {
    h.paperless.clearRequests(); const p = await preview();
    expect(p.dates.find(d => d.role === 'end')).toMatchObject({ state: 'value', date: '2032-02-29', confirmed: null });
    expect(h.ctx.repos.calendar.list()).toEqual([]);
    const calls = h.paperless.calls('GET', '/api/documents/');
    expect(calls[0].query).toMatchObject({ id__in: '1', page_size: '2' }); expect(calls[0].query.fields).not.toContain('content');
    const payload = { entries: [{ role: 'end', snapshotDigest: p.dates[1].snapshotDigest }] };
    expect((await h.inject({ method: 'GET', url: '/api/contracts/1/calendar-preview', headers: h.apiKeyHeaders() })).statusCode).toBe(403);
    expect((await h.inject({ method: 'POST', url: '/api/contracts/1/calendar-confirm', headers: h.apiKeyHeaders(), payload })).statusCode).toBe(403);
    expect((await h.inject({ method: 'POST', url: '/api/contracts/1/calendar-confirm', headers: { ...headers, origin: 'https://other.invalid' }, payload })).statusCode).toBe(403);
    expect((await confirm(p, [])).statusCode).toBe(400);
    expect((await h.inject({ method: 'POST', url: '/api/contracts/1/calendar-confirm', headers, payload: { entries: [payload.entries[0], payload.entries[0]] } })).statusCode).toBe(400);
    expect(h.ctx.repos.calendar.list()).toHaveLength(0);
  });
  it('is idempotent, preserves IDs/dismissals on repeat or replacement, and survives AI rescans with no learning or model calls', async () => {
    const learning = h.ctx.learning.summary(); const p = await preview(); h.paperless.clearRequests();
    const [first, second] = await Promise.all([confirm(p), confirm(p)]);
    expect(first.statusCode).toBe(200); expect(second.json().events[0].id).toBe(first.json().events[0].id);
    const id = first.json().events[0].id;
    expect(h.ctx.repos.calendar.list()).toHaveLength(1); expect(h.ctx.repos.calendar.scannedCount()).toBe(0);
    expect(h.ctx.repos.calendar.get(id)).toMatchObject({ origin: 'contract-confirmed', confirmed_by: 'user:1', time: null });
    await h.inject({ method: 'POST', url: `/api/calendar/${id}/dismiss`, headers });
    expect((await confirm(p)).json().events[0].dismissed).toBe(true);
    h.ctx.repos.calendar.replaceForDocument(1, 'AI retitle', [{ title: 'AI date', date: '2030-01-01', time: null, kind: 'other' }]);
    expect(h.ctx.repos.calendar.get(id)).toMatchObject({ date: '2032-02-29', document_title: '<img src=x> Contract' });
    h.paperless.docs.get(1)!.custom_fields[0].value = '2033-01-01';
    expect((await preview()).dates[1].confirmed).toMatchObject({ date: '2032-02-29', changed: true, dismissed: true });
    expect((await confirm(p)).statusCode).toBe(409);
    expect((await confirm(await preview())).json().events[0]).toMatchObject({ id, date: '2033-01-01', dismissed: true });
    expect(h.ctx.repos.calendar.get(id)?.dismissed_at).not.toBeNull();
    // Native A→B→A must not make the original intent valid after a newer local acceptance.
    h.paperless.docs.get(1)!.custom_fields[0].value = '2032-02-29';
    expect((await confirm(p)).statusCode).toBe(409);
    expect(h.ctx.repos.calendar.get(id)?.date).toBe('2033-01-01');
    expect((await confirm(await preview())).json().events[0]).toMatchObject({ id, date: '2032-02-29', dismissed: true });
    expect(h.paperless.requests.every(r => r.method === 'GET')).toBe(true);
    expect(h.llm.chatRequests()).toHaveLength(0); expect(h.ctx.learning.summary()).toEqual(learning);
  });
  it('rejects a stale or invalid multi-date selection atomically', async () => {
    const p = await preview(); h.paperless.customFields.get(23)!.name = 'Renamed';
    expect((await confirm(p, ['end', 'cancelBy'])).statusCode).toBe(409); expect(h.ctx.repos.calendar.list()).toHaveLength(0);
    h.paperless.customFields.get(23)!.name = 'Cancel'; h.paperless.docs.get(1)!.custom_fields[0].value = '2031-02-30';
    expect((await confirm(await preview())).statusCode).toBe(409);
    h.paperless.docs.get(1)!.custom_fields = [{ field: 22, value: '2032-02-29' }, { field: 22, value: '2033-01-01' }];
    expect((await preview()).dates[1].state).toBe('ambiguous'); expect((await confirm(p)).statusCode).toBe(409);
    expect(h.ctx.repos.calendar.list()).toHaveLength(0);
  });
  it('preserves existing AI hide semantics and separates origin in the feed; confirmed writes require session', async () => {
    const result = await confirm(await preview()); const id = result.json().events[0].id;
    expect((await h.inject({ method: 'POST', url: `/api/calendar/${id}/dismiss`, headers: h.apiKeyHeaders() })).statusCode).toBe(403);
    const feed = (await h.inject({ method: 'GET', url: '/api/calendar/feed', headers })).json().path;
    const ics = (await h.inject({ method: 'GET', url: feed })).body.replace(/\r\n /g, '');
    expect(ics).toContain(`UID:paperless-ai-event-${id}@paperless-ai`); expect(ics).toContain('DTSTART;VALUE=DATE:20320229'); expect(ics).toContain('DTEND;VALUE=DATE:20320301'); expect(ics).toContain('Explicitly confirmed contract snapshot');
    h.ctx.repos.calendar.replaceForDocument(1, 'AI', [{ title: 'AI', date: '2032-01-01', time: null, kind: 'other' }]);
    const ai = h.ctx.repos.calendar.list().find(e => e.origin === 'ai')!;
    expect((await h.inject({ method: 'POST', url: `/api/calendar/${ai.id}/dismiss`, headers: h.apiKeyHeaders() })).statusCode).toBe(200);
    h.ctx.repos.calendar.replaceForDocument(1, 'AI', [{ title: 'AI', date: '2032-01-01', time: null, kind: 'other' }]);
    expect(h.ctx.repos.calendar.list().map(e => e.id)).toEqual([id]);
    h.ctx.config.update({ paperless: { url: 'http://changed.invalid' } });
    expect((await h.inject({ method: 'GET', url: '/api/calendar', headers })).json().events).toHaveLength(0);
    expect((await h.inject({ method: 'POST', url: `/api/calendar/${id}/restore`, headers })).statusCode).toBe(404);
    expect((await h.inject({ method: 'GET', url: feed })).body).not.toContain(`UID:paperless-ai-event-${id}@paperless-ai`);
  });
  it('retains a confirmed snapshot through the real processing engine with a deterministic provider fixture', async () => {
    const id = (await confirm(await preview())).json().events[0].id;
    h.paperless.docs.get(1)!.content = 'SYNTHETIC CONTRACT: renewal date 2034-01-01. Test fixture only.';
    h.llm.reply(analysisJson({ title: 'AI retitle', events: [{ title: 'AI renewal', date: '2034-01-01', time: '', kind: 'expiry' }] }));
    await h.inject({ method: 'POST', url: '/api/processing/documents', headers: h.apiKeyHeaders(), payload: { ids: [1] } });
    await h.engine.drain(10_000);
    expect(h.llm.chatRequests()).toHaveLength(1);
    expect(h.ctx.repos.calendar.get(id)).toMatchObject({ origin: 'contract-confirmed', date: '2032-02-29', document_title: '<img src=x> Contract' });
    expect(h.ctx.repos.calendar.list().some(e => e.origin === 'ai' && e.date === '2034-01-01')).toBe(true);
  });
  it('disabled calendar and disconnected mappings cannot start confirmation or native reads', async () => {
    h.ctx.config.update({ processing: { functions: { events: false } } }); h.paperless.clearRequests();
    expect((await h.inject({ method: 'GET', url: '/api/contracts/1/calendar-preview', headers })).statusCode).toBe(409);
    expect(h.paperless.requests).toHaveLength(0);
  });
  it('rejects missing/out-of-scope/inaccessible documents and in-flight configuration changes without writes', async () => {
    const p = await preview(); h.paperless.docs.get(1)!.document_type = null;
    expect((await confirm(p)).statusCode).toBe(404);
    h.paperless.docs.get(1)!.document_type = 10;
    h.paperless.intercept = record => record.path === '/api/documents/' ? { status: 403, body: { detail: 'synthetic denied' } } : undefined;
    expect((await confirm(p)).statusCode).toBe(502);
    h.paperless.intercept = record => { if (record.path === '/api/documents/') h.ctx.config.update({ processing: { functions: { events: false } } }); return undefined; };
    expect((await confirm(p)).statusCode).toBe(409); expect(h.ctx.repos.calendar.list()).toHaveLength(0);
  });
});
