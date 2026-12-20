/** Native API contract test. Only fixed internal fixture hosts are accepted. No real LLM. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { validateFixture } from './safety.mjs';
const fixture = JSON.parse(fs.readFileSync('/fixtures/runtime.json', 'utf8'));
validateFixture(fixture);
const aiHeaders = { 'x-api-key': fixture.apiKey };
const plHeaders = { Authorization: `Token ${fixture.paperlessToken}` };
async function request(base, path, headers, body, method = body === undefined ? 'GET' : 'POST', expected = 200) {
  const form = body instanceof FormData;
  const response = await fetch(base + path, { method, redirect: 'error', headers: { ...headers, ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: form ? body : JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, expected, `${method} ${path}: unexpected HTTP status`);
  return response.json();
}
const ai = (path, body, headers = aiHeaders, status = 200) => request(fixture.aiUrl, path, headers, body, undefined, status);
const pl = (path, body, method, status = 200) => request(fixture.paperlessUrl + '/api', path, plHeaders, body, method, status);
const pause = () => new Promise(resolve => setTimeout(resolve, 1000));
async function waitFor(operation, description, limit = 180) {
  for (let i = 0; i < limit; i++) { const result = await operation(); if (result) return result; await pause(); }
  throw new Error(`Timed out: ${description}`);
}
async function upload(content) {
  const name = `synthetic-v4-${Date.now()}.txt`;
  const form = new FormData(); form.set('document', new Blob([content], { type: 'text/plain' }), name);
  await pl('/documents/post_document/', form);
  return waitFor(async () => (await pl('/documents/?ordering=-id&page_size=100')).results.find(doc => doc.original_file_name === name), 'synthetic document ingestion');
}
async function drain() { await waitFor(async () => { const status = await ai('/api/processing/status'); return !status.running && !status.queued && !status.current.length; }, 'selected document processing'); }
const stats = async () => (await fetch('http://mock-ai:11434/stats', { signal: AbortSignal.timeout(20000) })).json();
const expectedFile = '/fixtures/expected.json';
if (fixture.legacyDocumentId) {
  const digest = path => createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  assert.equal(digest('/app/data/documents.db'), fixture.legacyDatabaseDigest, 'legacy database source changed');
  assert.equal(digest('/app/data/.env'), fixture.legacyEnvDigest, 'legacy configuration source changed');
}

if (process.argv[2] === 'restart') {
  const expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8'));
  assert.equal(expected.scope, fixture.scope);
  const pending = await ai('/api/learning/events?status=pending&limit=100');
  assert.ok(pending.events.some(row => row.id === expected.pendingEventId && row.document_id === expected.documentId), 'pending correction lost across restart');
  const examples = await ai('/api/learning/examples');
  assert.ok(examples.examples.some(row => row.document_id === expected.documentId), 'confirmed example/audit state lost across restart');
  assert.equal((await stats()).calls, expected.modelCalls, 'restart unexpectedly called the model');
  assert.equal((await ai('/api/learning/settings')).mode, expected.mode, 'learning mode lost across restart');
  if (expected.contractDocumentId) {
    const login = await fetch(fixture.aiUrl + '/api/auth/login', { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'fixture-user', password: 'isolated-v4-password' }), signal: AbortSignal.timeout(20000) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')?.split(';')[0]; assert.ok(cookie);
    const contracts = await ai('/api/contracts', undefined, { Cookie: cookie });
    assert.ok(contracts.documents.some(doc => doc.id === expected.contractDocumentId), 'contract mapping lost across restart');
    const options = await ai('/api/inventory/options', undefined, { Cookie: cookie });
    assert.equal(options.selection.review, expected.reviewField);
    const replay = await ai('/api/inventory/reconcile', { fields: options.selection, snapshotDigest: options.snapshotDigest }, { Cookie: cookie, Origin: fixture.aiUrl });
    assert.equal(replay.added, 0, 'inventory checkpoint lost across restart');
    assert.equal(replay.reviews.find(row => row.id === expected.contractDocumentId).values.review, '2032-02-29');
    if (expected.contractEventId) {
      const calendar = await ai('/api/calendar', undefined, { Cookie: cookie });
      assert.ok(calendar.events.some(e => e.id === expected.contractEventId && e.date === '2032-02-29' && e.origin === 'contract-confirmed'), 'confirmed contract snapshot lost across restart');
    }
  }
  console.log('PASS: real app restart preserved pending and confirmed learning without inference.');
  process.exit(0);
}
// Refuse a contaminated fixture before writing any document.
const existing = await pl('/documents/?page_size=100');
assert.ok(existing.results.every(doc => doc.original_file_name?.startsWith('synthetic-v4-')), 'non-fixture documents found; aborting');
const dashboard = await ai('/api/dashboard');
assert.equal(dashboard.paperless.connected, true);
assert.equal(dashboard.paperless.version, process.env.EXPECTED_PAPERLESS_VERSION ?? '3.5.1');
console.log(`Connected to official Paperless-ngx ${dashboard.paperless.version}, API ${dashboard.paperless.apiVersion}.`);
assert.ok(fixture.legacyDocumentId, 'fresh qualification must exercise legacy migration');
const imported = (await ai('/api/learning/legacy?limit=100')).examples.find(row => row.document_id === fixture.legacyDocumentId);
assert.equal(imported?.metadata.title, 'Confirmed imported legacy correction');
const beforeLegacyReplay = (await stats()).calls;
await ai('/api/processing/documents', { ids: [fixture.legacyDocumentId] }); await drain();
assert.equal((await stats()).calls, beforeLegacyReplay, 'legacy correction did not protect automatic replay');
assert.equal((await pl(`/documents/${fixture.legacyDocumentId}/`)).title, 'Confirmed imported legacy correction');
console.log('PASS: legacy user/configuration/correction/archive migrated; sources unchanged and correction protected.');

const longNote = 'Synthetic long text '.repeat(8).trim();
const content = 'SYNTHETIC TEST DATA ONLY\nInvoice number: NEW-42\nPrevious invoice: OLD-17\nTotal: CHF42.50\nCount: 0\nRatio: 1.25\nPaid: false\nCategory: Fixture\nDate: 2032-02-29\nFixture Supplier\nNote: ' + longNote;
const document = await upload(content);
const fields = {};
for (const [key, data_type] of Object.entries({ number: 'string', amount: 'monetary', count: 'integer', keep: 'string', ratio: 'float', flag: 'boolean', category: 'select', note: 'longtext', date: 'date', invalidDate: 'date' })) {
  const name = `Fixture ${key}`;
  fields[key] = (await pl('/custom_fields/?page_size=100')).results.find(row => row.name === name) ?? await pl('/custom_fields/', { name, data_type, ...(key === 'amount' ? { extra_data: { default_currency: 'EUR' } } : data_type === 'select' ? { extra_data: { select_options: [{ label: 'Fixture' }] } } : {}) }, 'POST', 201);
}
await pl(`/documents/${document.id}/`, { custom_fields: [{ field: fields.keep.id, value: 'untouched' }, { field: fields.invalidDate.id, value: '2030-01-01' }] }, 'PATCH');
await ai('/api/processing/documents', { ids: [document.id] }); await drain();
let current = await pl(`/documents/${document.id}/`);
assert.equal(current.title, 'Synthetic native invoice');
assert.ok(current.custom_fields.some(row => row.field === fields.keep.id && row.value === 'untouched'));
assert.ok(!(await ai('/api/learning/examples')).examples.some(row => row.document_id === document.id), 'automatic classification became confirmed human learning');
console.log('PASS: real document classification and preserved native fields, without false human feedback.');

const ordinary = await ai(`/api/documents/${document.id}/apply`, { customFields: [
  { field_name: fields.count.name, value: '1.5' }, { field_name: fields.amount.name, value: 'CHF42.50' },
] });
assert.ok(ordinary.notes.some(note => note.includes(fields.count.name) && note.includes('not valid')), 'fractional ordinary integer was not rejected');
current = await pl(`/documents/${document.id}/`);
assert.ok(!current.custom_fields.some(row => row.field === fields.count.id), 'ordinary integer write rounded 1.5');
assert.ok(current.custom_fields.some(row => row.field === fields.amount.id && row.value === 'CHF42.50'), 'ordinary write relabeled CHF as default EUR');
console.log('PASS: ordinary writes rejected fractional integers and preserved explicit CHF despite EUR default.');

const snapshot = await ai(`/api/documents/${document.id}/fields/preview`, { content: current.content.slice(0, 50000), suggestions: [
  { field_name: fields.number.name, value: 'NEW-42' }, { field_name: fields.amount.name, value: 'CHF42.50' }, { field_name: fields.count.name, value: '1.5' },
  { field_name: fields.ratio.name, value: 1.25 }, { field_name: fields.flag.name, value: false }, { field_name: fields.category.name, value: 'Fixture' },
  { field_name: fields.note.name, value: longNote }, { field_name: fields.date.name, value: '2032-2-29' }, { field_name: fields.invalidDate.name, value: '2031-02-30' },
] });
assert.equal(snapshot.readOnly, true);
assert.equal(snapshot.rows.find(row => row.fieldId === fields.count.id).canApply, false);
assert.equal(snapshot.rows.find(row => row.fieldId === fields.flag.id).normalizedValue, false);
assert.equal(snapshot.rows.find(row => row.fieldId === fields.invalidDate.id).canApply, false);
const review = { snapshotDigest: snapshot.snapshotDigest, reviewFieldIds: snapshot.reviewFieldIds };
await ai(`/api/documents/${document.id}/fields/apply`, { ...review, fields: [{ field: fields.count.id, value: '1.5' }] }, aiHeaders, 400);
await ai(`/api/documents/${document.id}/fields/apply`, { ...review, fields: [{ field: fields.invalidDate.id, value: '2031-02-30' }, { field: fields.number.id, value: 'SHOULD-NOT-SAVE' }] }, aiHeaders, 400);
assert.equal((await pl(`/documents/${document.id}/`)).modified, current.modified, 'preview/invalid value changed the document');
await ai(`/api/documents/${document.id}/fields/apply`, { ...review, fields: [{ field: fields.number.id, value: 'NEW-42' }, { field: fields.amount.id, value: 'CHF42.50' },
  { field: fields.count.id, value: 0 }, { field: fields.ratio.id, value: 1.25 }, { field: fields.flag.id, value: false },
  { field: fields.category.id, value: fields.category.extra_data.select_options.find(option => option.label === 'Fixture').id },
  { field: fields.note.id, value: longNote }, { field: fields.date.id, value: '2032-2-29' },
] });
current = await pl(`/documents/${document.id}/`);
assert.ok(current.custom_fields.some(row => row.field === fields.keep.id && row.value === 'untouched'));
assert.ok(current.custom_fields.some(row => row.field === fields.number.id && row.value === 'NEW-42'));
assert.ok(current.custom_fields.some(row => row.field === fields.amount.id && row.value === 'CHF42.50'));
const saved = new Map(current.custom_fields.map(row => [row.field, row.value]));
assert.equal(saved.get(fields.count.id), 0); assert.equal(saved.get(fields.ratio.id), 1.25);
assert.equal(saved.get(fields.flag.id), false); assert.equal(saved.get(fields.note.id), longNote);
assert.equal(saved.get(fields.category.id), fields.category.extra_data.select_options.find(option => option.label === 'Fixture').id);
assert.equal(saved.get(fields.date.id), '2032-02-29'); assert.equal(saved.get(fields.invalidDate.id), '2030-01-01');
await ai(`/api/documents/${document.id}/fields/apply`, { ...review, fields: [{ field: fields.number.id, value: 'STALE' }] }, aiHeaders, 409);
assert.ok(!(await ai('/api/learning/examples')).examples.some(row => row.document_id === document.id), 'API-key edit was automatically trusted as human');
const pending = (await ai('/api/learning/events?status=pending&limit=100')).events.find(row => row.document_id === document.id);
assert.ok(pending); assert.equal(pending.source, 'unknown');
const login = await fetch(fixture.aiUrl + '/api/auth/login', { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'fixture-user', password: 'isolated-v4-password' }), signal: AbortSignal.timeout(20000) });
assert.equal(login.status, 200);
const cookie = login.headers.get('set-cookie')?.split(';')[0]; assert.ok(cookie);
const session = { Cookie: cookie, Origin: fixture.aiUrl };
await ai(`/api/learning/events/${pending.id}/review`, { decision: 'confirmed' }, session);
assert.ok((await ai('/api/learning/examples')).examples.some(row => row.document_id === document.id));
const callsBefore = (await stats()).calls;
await ai('/api/processing/documents', { ids: [document.id] }); await drain();
assert.equal((await stats()).calls, callsBefore, 'protected correction caused another model request');
console.log('PASS: native typed fields, stale-write rejection, explicit review and confirmed-learning protection.');
const clearSnapshot = await ai(`/api/documents/${document.id}/fields/current`, { content: current.content.slice(0, 50000) });
await ai(`/api/documents/${document.id}/fields/clear`, { snapshotDigest: clearSnapshot.snapshotDigest, reviewFieldIds: clearSnapshot.reviewFieldIds, fields: [fields.count.id, fields.date.id, fields.flag.id] });
const cleared = new Map((await pl(`/documents/${document.id}/`)).custom_fields.map(row => [row.field, row.value]));
for (const key of ['count', 'date', 'flag']) assert.equal(cleared.get(fields[key].id), null, `explicit ${key} clear failed`);
assert.equal(cleared.get(fields.keep.id), 'untouched'); assert.equal(cleared.get(fields.invalidDate.id), '2030-01-01');
assert.equal(cleared.get(fields.number.id), 'NEW-42'); assert.equal(cleared.get(fields.amount.id), 'CHF42.50');
assert.equal((await stats()).calls, callsBefore, 'explicit field clearing called a model');
console.log('PASS: all eight typed fields including 0/false, real dates/select/longtext; explicit clears retained unselected values.');

await ai('/api/learning/settings', { mode: 'automatic' });
await pl(`/documents/${document.id}/`, { title: 'External automated title change' }, 'PATCH');
await ai('/api/learning/scan', {});
const external = (await ai('/api/learning/events?status=pending&limit=100')).events.find(row => row.document_id === document.id);
assert.ok(external); assert.equal(external.source, 'unknown');
const target = await upload('SYNTHETIC TEST DATA ONLY\nInvoice number: NEW-99\nPrior invoice: NEW-42\nFixture Supplier');
await pl(`/documents/${target.id}/`, { correspondent: current.correspondent, document_type: current.document_type }, 'PATCH');
const targetNow = await pl(`/documents/${target.id}/`);
const hints = await ai(`/api/documents/${target.id}/fields/hints`, { content: targetNow.content.slice(0, 50000) });
assert.ok(hints.rows.some(row => row.fieldId === fields.number.id && row.normalizedValue === 'NEW-99'), 'label pattern did not read the current document number');
assert.ok(!hints.rows.some(row => row.normalizedValue === 'NEW-42'), 'old learned value was copied into the new document');
assert.equal((await stats()).calls, callsBefore, 'field hints called a model');
// Real native workflow, scoped to a newly created fixture tag/document only.
const workflowTag = await pl('/tags/', { name: `Fixture workflow ${Date.now()}`, matching_algorithm: 0 }, 'POST', 201);
const workflowDoc = await upload('SYNTHETIC TEST DATA ONLY\nDeterministic native workflow provenance fixture.');
await pl(`/documents/${workflowDoc.id}/`, { tags: [workflowTag.id], custom_fields: [{ field: fields.keep.id, value: 'workflow untouched' }] }, 'PATCH');
await ai('/api/learning/scan', {}); // Baseline before either writer changes the document.
const workflowTitle = 'Fixture workflow-owned title';
const nativeWorkflow = await pl('/workflows/', {
  name: `Fixture assignment ${Date.now()}`, order: 1, enabled: true,
  triggers: [{ type: 3, filter_has_tags: [workflowTag.id] }],
  actions: [{ type: 1, assign_title: workflowTitle }],
}, 'POST', 201);
try {
  const response = await ai(`/api/documents/${workflowDoc.id}/apply`, { title: 'Explicit human requested title' }, session);
  assert.ok(['Explicit human requested title', workflowTitle].includes(response.document.title), 'unexpected app-save response');
  const workflowAfter = await waitFor(async () => {
    const doc = await pl(`/documents/${workflowDoc.id}/`);
    return doc.title === workflowTitle && doc;
  }, 'actual updated-document workflow assignment');
  assert.ok(workflowAfter.custom_fields.some(row => row.field === fields.keep.id && row.value === 'workflow untouched'));
  await ai('/api/learning/scan', {});
  const workflowEvents = (await ai(`/api/learning/events?limit=100&q=${workflowDoc.id}`)).events.filter(row => row.document_id === workflowDoc.id);
  assert.ok(workflowEvents.some(row => row.status === 'pending' && row.source === 'unknown' && row.metadata.title === workflowTitle), 'native workflow change was not pending/unverified');
  assert.ok(!workflowEvents.some(row => row.status === 'confirmed' && row.metadata.title === workflowTitle), 'native workflow value was falsely confirmed as human');
  assert.ok(!(await ai('/api/learning/examples')).examples.some(row => row.document_id === workflowDoc.id && row.active), 'native workflow result became active learned feedback');
  assert.equal((await stats()).calls, callsBefore, 'deterministic workflow fixture called a model');
  console.log('PASS: real native updated workflow after authenticated app save stayed unknown/pending; foreign values preserved without inference.');
} finally {
  await pl(`/workflows/${nativeWorkflow.id}/`, { enabled: false }, 'PATCH');
}
// Session-only metadata overview: real native type filter/field projection, no writer/model.
const contractType = await pl('/document_types/', { name: `Fixture contract ${Date.now()}`, matching_algorithm: 0 }, 'POST', 201);
const contractDoc = await upload('SYNTHETIC TEST DATA ONLY\nPrivate contract overview fixture.');
await pl(`/documents/${contractDoc.id}/`, { document_type: contractType.id, custom_fields: [
  { field: fields.number.id, value: 'CONTRACT-NEW-41' }, { field: fields.keep.id, value: 'Fixture private party' }, { field: fields.date.id, value: '2032-02-29' },
] }, 'PATCH');
await ai('/api/contracts', undefined, aiHeaders, 403);
const mappings = await ai('/api/contracts/settings', undefined, session);
await request(fixture.aiUrl, '/api/contracts/settings', session, { snapshotDigest: mappings.snapshotDigest, documentTypeIds: [contractType.id],
  fields: { number: fields.number.id, party: fields.keep.id, end: fields.date.id } }, 'PUT');
const learningBeforeContracts = await ai('/api/learning/summary');
const contracts = await ai('/api/contracts?page=1', undefined, session);
assert.equal(contracts.configured, true); assert.equal(contracts.count, 1); assert.equal(contracts.documents.length, 1);
assert.equal(contracts.documents[0].id, contractDoc.id);
assert.equal(contracts.documents[0].fields.number.value, 'CONTRACT-NEW-41');
assert.equal(contracts.documents[0].fields.party.value, 'Fixture private party');
assert.equal(contracts.documents[0].fields.end.value, '2032-02-29');
assert.deepEqual(await ai('/api/learning/summary'), learningBeforeContracts, 'contract reads changed learning');
assert.equal((await stats()).calls, callsBefore, 'contract overview called a model');
console.log('PASS: session-only contracts filtered native metadata/typed values without inference or learning changes.');
await request(fixture.aiUrl, '/api/settings', session, { config: { processing: { functions: { events: true } } } }, 'PUT');
const datePreview = await ai(`/api/contracts/${contractDoc.id}/calendar-preview`, undefined, session);
const selectedDate = datePreview.dates.find(d => d.role === 'end');
assert.equal(selectedDate.date, '2032-02-29'); assert.equal(selectedDate.state, 'value');
const confirmationBody = { entries: [{ role: 'end', snapshotDigest: selectedDate.snapshotDigest }] };
const confirmed = await ai(`/api/contracts/${contractDoc.id}/calendar-confirm`, confirmationBody, session);
const confirmedId = confirmed.events[0].id;
assert.equal((await ai(`/api/contracts/${contractDoc.id}/calendar-confirm`, confirmationBody, session)).events[0].id, confirmedId);
await pl(`/documents/${contractDoc.id}/`, { custom_fields: [{ field: fields.date.id, value: '2033-01-01' }] }, 'PATCH');
await ai(`/api/contracts/${contractDoc.id}/calendar-confirm`, confirmationBody, session, 409);
const changedPreview = await ai(`/api/contracts/${contractDoc.id}/calendar-preview`, undefined, session);
assert.equal(changedPreview.dates.find(d => d.role === 'end').confirmed.changed, true);
assert.equal((await ai('/api/calendar', undefined, session)).events.find(e => e.id === confirmedId).date, '2032-02-29');
const changedDate = changedPreview.dates.find(d => d.role === 'end');
assert.equal((await ai(`/api/contracts/${contractDoc.id}/calendar-confirm`, { entries: [{ role: 'end', snapshotDigest: changedDate.snapshotDigest }] }, session)).events[0].id, confirmedId);
await pl(`/documents/${contractDoc.id}/`, { custom_fields: [{ field: fields.date.id, value: '2032-02-29' }] }, 'PATCH');
await ai(`/api/contracts/${contractDoc.id}/calendar-confirm`, confirmationBody, session, 409);
const returnedDate = (await ai(`/api/contracts/${contractDoc.id}/calendar-preview`, undefined, session)).dates.find(d => d.role === 'end');
assert.equal((await ai(`/api/contracts/${contractDoc.id}/calendar-confirm`, { entries: [{ role: 'end', snapshotDigest: returnedDate.snapshotDigest }] }, session)).events[0].id, confirmedId);

await ai(`/api/calendar/${confirmedId}/dismiss`, {}, session);
await ai(`/api/calendar/${confirmedId}/restore`, {}, session);
const feedInfo = await ai('/api/calendar/feed', undefined, session);
const feedResponse = await fetch(fixture.aiUrl + feedInfo.path, { signal: AbortSignal.timeout(20000) });
assert.equal(feedResponse.status, 200);
const feedText = (await feedResponse.text()).replace(/\r\n /g, '');
assert.ok(feedText.includes(`UID:paperless-ai-event-${confirmedId}@paperless-ai`));
assert.ok(feedText.includes('DTSTART;VALUE=DATE:20320229'));
assert.deepEqual(await ai('/api/learning/summary'), learningBeforeContracts, 'calendar confirmation changed learning');
assert.equal((await stats()).calls, callsBefore, 'contract confirmation called a model');
console.log('PASS: explicit native-date confirmation/idempotency/stale-409/retained snapshot/iCal without inference or learning changes.');

const inventoryOptions = await ai('/api/inventory/options', undefined, session);
const reconcile = { fields: { review: fields.date.id }, snapshotDigest: inventoryOptions.snapshotDigest, rebuild: true };
const previewInventory = await ai('/api/inventory/reconcile', reconcile, session);
const inventorySnapshot = await ai('/api/inventory/reconcile', { ...reconcile, preview: false, previewToken: previewInventory.previewToken }, session);
assert.equal(inventorySnapshot.reviews.find(item => item.id === contractDoc.id).values.review, '2032-02-29');
const delta = await ai('/api/inventory/reconcile', { ...reconcile, rebuild: false }, session);
assert.equal(delta.added, 0);
assert.deepEqual(await ai('/api/learning/summary'), learningBeforeContracts, 'inventory changed learning');
assert.equal((await stats()).calls, callsBefore);
fs.writeFileSync(expectedFile, JSON.stringify({ reviewField: fields.date.id, scope: fixture.scope, documentId: document.id, pendingEventId: external.id, contractDocumentId: contractDoc.id, contractEventId: confirmedId, modelCalls: callsBefore, mode: (await ai('/api/learning/settings')).mode }), { mode: 0o600 });
console.log('PASS: external metadata stayed pending in automatic mode; learned pattern extracted NEW-99 instead of copying NEW-42.');
