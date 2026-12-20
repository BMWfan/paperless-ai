import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { measureLiveCurrency, maxResponseBytes } from './helpers/currencyLiveMeasurement.js';
import { auditLiveCurrency } from './helpers/currencyLiveAudit.js';
import { currencyCases } from './helpers/currencyContractRegression.js';
import { endpoint } from './helpers/modelRegressionBudget.js';
const sha = 'a'.repeat(40), key = 'synthetic-only-live-test-key';
const source = { sha, fixture: readFileSync(new URL('./processing/currency-contract-v2.fixture.json', import.meta.url), 'utf8'),
  normalizer: readFileSync(new URL('../src/server/learning/legacy/customFieldUpdates.cjs', import.meta.url), 'utf8'),
  applier: readFileSync(new URL('../src/server/processing/applier.ts', import.meta.url), 'utf8') };
const values = ['63.28', '12.50', 'CHF12.50', 'EUR63.28', null, null, null, null];
const serialize = (v: unknown) => JSON.parse(JSON.stringify(v));
function transport(respond?: (n: number, body: Record<string, unknown>) => Response) {
  const local = globalThis.fetch; let calls = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    if (String(input) !== endpoint) {
      const url = new URL(String(input));
      if (url.hostname !== '127.0.0.1' || (init?.method && init.method !== 'GET')) throw Error('External call or write refused');
      return local(input, init);
    }
    expect(init?.redirect).toBe('error');
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe('gpt-4.1-mini-2025-04-14');
    const n = calls++;
    if (respond) return respond(n, body);
    return Response.json({ model: body.model, choices: [{ message: { content: JSON.stringify({ custom_fields: values[n] === null ? [] : [{ field_name: 'Amount', value: values[n] }] }) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 200, completion_tokens: 20, total_tokens: 220 } });
  };
  return { fetch, calls: () => calls };
}

it('captures raw bounded request/response evidence, reproduces all stages offline and preserves transport', async () => {
  const original = globalThis.fetch, t = transport();
  const report = serialize(await measureLiveCurrency(sha, key, t.fetch));
  expect(globalThis.fetch).toBe(original); expect(t.calls()).toBe(8);
  expect(JSON.stringify(report)).not.toContain(key);
  const audit = auditLiveCurrency(report, source);
  expect(audit).toMatchObject({ integrity: 'valid', complete: true, samplePass: true,
    summary: { positive: { total: 4, correct: 4 }, negative: { total: 4, correctOmissions: 4 } }, totals: { attempts: 8, reportedInputTokens: 1600, reportedOutputTokens: 160 } });
  expect(report.rows[0]).toMatchObject({ analyzerSuggestions: [{ field_name: 'Amount', value: '63.28' }], sharedNormalized: ['63.28'], applicationConverted: ['EUR63.28'] });
  expect(report.budget.reservedDollars).toBeLessThan(0.05);
  for (const change of [
    (r: typeof report) => { r.rows[0].applicationConverted[0] = 'EUR999.00'; },
    (r: typeof report) => { r.rows[0].captures[0].responseSha256 = 'b'.repeat(64); },
    (r: typeof report) => { r.rows[0].attempts[0].usage.prompt_tokens++; },
    (r: typeof report) => { r.rows[0].case.expected = 'EUR1.00'; },
    (r: typeof report) => { r.rows[4].contract.processingField.currency = 'EUR'; },
    (r: typeof report) => { r.rows[0].captures[0].requestBody += ' '; },
  ]) {
    const copy = structuredClone(report); change(copy);
    expect(auditLiveCurrency(copy, source).integrity).toBe('invalid');
  }
  report.rows.pop();
  const partial = auditLiveCurrency(report, source);
  expect(partial.samplePass).toBe(false); // Lost attempt/budget cannot be silently dropped.
});

it('retains a real mismatching source answer rather than cleaning the result to expected values', async () => {
  const t = transport((_, body) => Response.json({ model: body.model, choices: [{ message: { content: '{"custom_fields":[{"field_name":"Amount","value":"EUR999.00"}]}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 200, completion_tokens: 20 } }));
  const report = serialize(await measureLiveCurrency(sha, key, t.fetch));
  const audit = auditLiveCurrency(report, source);
  expect(audit).toMatchObject({ integrity: 'valid', samplePass: false }); expect(t.calls()).toBe(8);
});

it('stops after oversized streamed source data and retains a capped explicitly incomplete prefix', async () => {
  let cancelled = false;
  const t = transport(() => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(maxResponseBytes + 1).fill(65)); }, cancel() { cancelled = true; } })));
  const report = serialize(await measureLiveCurrency(sha, key, t.fetch));
  expect(t.calls()).toBe(1); expect(cancelled).toBe(true);
  expect(report.rows[0].captures[0].responseComplete).toBe(false);
  expect(Buffer.from(report.rows[0].captures[0].responseBase64, 'base64')).toHaveLength(maxResponseBytes);
  expect(auditLiveCurrency(report, source)).toMatchObject({ integrity: 'valid', samplePass: false });
}, 30_000);

it('does not disclose a test key echoed by an upstream error and never forwards a retry', async () => {
  const t = transport(() => Response.json({ error: { message: key } }, { status: 401 }));
  const report = serialize(await measureLiveCurrency(sha, key, t.fetch));
  expect(t.calls()).toBe(1); expect(JSON.stringify(report)).not.toContain(key);
  expect(report.rows[0].captures[0]).toMatchObject({ refusedSecret: true, responseComplete: false });
  expect(auditLiveCurrency(report, source)).toMatchObject({ integrity: 'valid', samplePass: false });
}, 30_000);

it('keeps invalid model/usage and malformed-answer repairs unmeasured with one transport attempt', async () => {
  for (const payload of [
    { model: 'wrong-snapshot', choices: [], usage: { prompt_tokens: 200, completion_tokens: 20 } },
    { model: 'gpt-4.1-mini-2025-04-14', choices: [], usage: {} },
    { model: 'gpt-4.1-mini-2025-04-14', choices: [{ message: { content: 'invalid' }, finish_reason: 'stop' }], usage: { prompt_tokens: 200, completion_tokens: 20 } },
  ]) {
    const t = transport(() => Response.json(payload));
    const report = serialize(await measureLiveCurrency(sha, key, t.fetch));
    expect(t.calls()).toBe(1); expect(report.rows.every((r: {outcome: string}) => r.outcome === 'unmeasured')).toBe(true);
    expect(auditLiveCurrency(report, source)).toMatchObject({ integrity: 'valid', samplePass: false });
  }
}, 60_000);

it('binds fixture identities and refuses unknown/duplicate cases without hiding failures', async () => {
  const t = transport(); const report = serialize(await measureLiveCurrency(sha, key, t.fetch));
  report.rows[0].case.id = currencyCases[1].id;
  expect(auditLiveCurrency(report, source).integrity).toBe('invalid');
});

it('refuses the default live transport without the protected exact-SHA entry gate', async () => {
  await expect(measureLiveCurrency(sha, key)).rejects.toThrow('Owner-gated');
});

it('refuses JSON-escaped and nested escaped echoed keys before archiving response bytes', async () => {
  const escaped = '\\u0073' + key.slice(1);
  for (const body of [
    '{"error":{"message":"' + escaped + '"}}',
    JSON.stringify({ model:'gpt-4.1-mini-2025-04-14', choices:[{message:{content:JSON.stringify({leak:escaped})},finish_reason:'stop'}],usage:{prompt_tokens:200,completion_tokens:20} }),
  ]) {
    const t=transport(()=>new Response(body,{status:200}));
    const report=serialize(await measureLiveCurrency(sha,key,t.fetch));
    expect(t.calls()).toBe(1);expect(report.rows[0].captures[0].refusedSecret).toBe(true);
    expect(report.rows[0].captures[0]).not.toHaveProperty('responseBase64');
    expect(JSON.stringify(report)).not.toContain(key);
    expect(auditLiveCurrency(report,source)).toMatchObject({integrity:'valid',samplePass:false});
  }
},30000);

it('retains contradictory total usage as stopped/unmeasured evidence without counting known tokens', async () => {
  const t=transport((_,body)=>Response.json({model:body.model,choices:[{message:{content:'{"custom_fields":[]}'},finish_reason:'stop'}],usage:{prompt_tokens:200,completion_tokens:20,total_tokens:999}}));
  const report=serialize(await measureLiveCurrency(sha,key,t.fetch));
  expect(t.calls()).toBe(1);expect(report.rows[0].captures[0].responseComplete).toBe(true);
  expect(report.rows[0].status).toBe('budget-or-contract-stop');
  expect(auditLiveCurrency(report,source)).toMatchObject({integrity:'valid',samplePass:false,totals:{usageAttempts:0}});
},30000);

it('keeps bounded incomplete bytes after an interrupted response stream', async () => {
  const t=transport(()=>new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"partial":')); }, pull(c) { c.error(new Error('synthetic stream interruption')); } })));
  const report=serialize(await measureLiveCurrency(sha,key,t.fetch));
  expect(t.calls()).toBe(1);
  const capture=report.rows[0].captures[0];
  expect(capture.responseComplete).toBe(false);expect(Buffer.from(capture.responseBase64,'base64').toString()).toBe('{"partial":');
  expect(auditLiveCurrency(report,source)).toMatchObject({integrity:'valid',samplePass:false});
},30000);

it('retains eight maximum-size source bodies inside the report cap', async () => {
  const t=transport((n,body)=>{
    const value=values[n];
    const data={model:body.model,choices:[{message:{content:JSON.stringify({custom_fields:value===null?[]:[{field_name:'Amount',value}]})},finish_reason:'stop'}],usage:{prompt_tokens:200,completion_tokens:20,total_tokens:220},padding:''};
    data.padding='A'.repeat(maxResponseBytes-Buffer.byteLength(JSON.stringify(data)));
    const raw=JSON.stringify(data);expect(Buffer.byteLength(raw)).toBe(maxResponseBytes);return new Response(raw);
  });
  const report=serialize(await measureLiveCurrency(sha,key,t.fetch));
  expect(t.calls()).toBe(8);expect(Buffer.byteLength(JSON.stringify(report,null,2))).toBeLessThan(2_097_152);
  expect(auditLiveCurrency(report,source)).toMatchObject({integrity:'valid',samplePass:true});
});

it('stops all later cases on an ordinary upstream HTTP error while preserving its bounded evidence', async () => {
  const t=transport(()=>Response.json({error:{code:'insufficient_quota',message:'Synthetic quota stop'}},{status:429}));
  const report=serialize(await measureLiveCurrency(sha,key,t.fetch));
  expect(t.calls()).toBe(1);expect(report.rows[0].captures[0].status).toBe(429);
  expect(auditLiveCurrency(report,source)).toMatchObject({integrity:'valid',samplePass:false});
},30000);

it('derives mandatory stops from raw source evidence instead of trusting forged unmeasured flags', async () => {
  const t=transport();const original=serialize(await measureLiveCurrency(sha,key,t.fetch));
  for(const fault of ['model','usage','incomplete','invalid-answer','finish-reason']){
    const report=structuredClone(original);
    const first=report.rows[0], capture=first.captures[0];
    const response=JSON.parse(Buffer.from(capture.responseBase64,'base64').toString('utf8'));
    if(fault==='model')response.model='wrong-snapshot';
    if(fault==='invalid-answer')response.choices[0].message.content='invalid';
    if(fault==='finish-reason')response.choices[0].finish_reason='length';
    if(fault==='usage'){response.usage={};first.attempts[0].usage={};}
    if(fault==='incomplete'){capture.responseComplete=false;delete first.attempts[0].status;delete first.attempts[0].usage;}
    const bytes=Buffer.from(JSON.stringify(response));capture.responseBase64=bytes.toString('base64');
    const {createHash}=await import('node:crypto');capture.responseSha256=createHash('sha256').update(bytes).digest('hex');
    first.status='unmeasured';first.outcome='unmeasured';delete first.sourceShapeValid;
    first.analyzerSuggestions=[];first.sharedNormalized=[];first.applicationConverted=[];
    first.budget.stopped=false;report.budget.stopped=false;
    const audit=auditLiveCurrency(report,source);
    expect(audit.integrity).toBe('invalid');expect(audit.errors.join(' ')).toContain('mandatory-source-stop-not-recorded');
    expect(audit.errors.join(' ')).toContain('attempt-after-shared-stop');
  }
});

it('keeps failure envelopes auditable without leftover measured stages', async () => {
  const good={message:{content:'{"custom_fields":[{"field_name":"Amount","value":"EUR63.28"}]}'},finish_reason:'stop'};
  for(const choices of [[good,good],[{...good,finish_reason:'content_filter'}]]){
    const t=transport((_,body)=>Response.json({model:body.model,choices,usage:{prompt_tokens:200,completion_tokens:20,total_tokens:220}}));
    const report=serialize(await measureLiveCurrency(sha,key,t.fetch));
    expect(t.calls()).toBe(1);
    expect(report.rows[0]).toMatchObject({status:'budget-or-contract-stop',outcome:'unmeasured',analyzerSuggestions:[],sharedNormalized:[],applicationConverted:[]});
    expect(report.rows[0].captures[0].responseComplete).toBe(true);
    expect(auditLiveCurrency(report,source)).toMatchObject({integrity:'valid',samplePass:false});
  }
});
