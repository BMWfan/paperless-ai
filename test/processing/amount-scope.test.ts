import { expect, it } from 'vitest';
import { configSchema } from '../../src/server/config/schema.js';
import { buildAnalysisPrompt } from '../../src/server/processing/prompt.js';

import { amountScopeFixture as fixture, measureAmountScope } from '../helpers/amountScopeRegression.js';
import { endpoint } from '../helpers/modelRegressionBudget.js';

it('keeps the same document but sends distinct meanings for the same configured amount field', () => {
  const prompts = fixture.cases.map(({ description }) => {
    const config = configSchema.parse({ processing: { customFields: [{ name: 'Amount', type: 'monetary', currency: 'EUR', description }] } });
    return buildAnalysisPrompt(config, fixture.document, {
      tags: [], correspondents: [], documentTypes: [], customFields: config.processing.customFields,
    }, { today: '2026-11-22' });
  });
  expect(fixture.cases.map(({ id, expected }) => [id, expected])).toEqual([
    ['current-amount-due', null], ['invoice-amount-in-file', 'EUR777.77'],
  ]);
  expect(prompts[0].schema).toEqual(prompts[1].schema);
  expect(prompts[0].messages.slice(1)).toEqual(prompts[1].messages.slice(1));
  for (const [index, prompt] of prompts.entries()) {
    expect(prompt.messages[0].content).toContain(fixture.cases[index].description);
    expect(prompt.messages[0].content).not.toContain(fixture.cases[1 - index].description);
    expect(prompt.messages[1].content).toContain(fixture.document);
  }
});

it('measures both scopes and caps invalid-response retries at one HTTP attempt per scope', async () => {
  const localFetch = globalThis.fetch;
  const sent: string[] = [];
  const report = await measureAmountScope('offline-fixture', 'fake-key', async (input, init) => {
    if (String(input) !== endpoint) return localFetch(input, init);
    const body = JSON.parse(String(init?.body));
    sent.push(JSON.stringify(body.messages));
    return Response.json({
      model: body.model,
      choices: [{ message: { content: sent.length === 1 ? 'invalid model output' : '{"custom_fields":[{"field_name":"Amount","value":"777.77 EUR"}]}' },
        finish_reason: 'stop' }],
      usage: { prompt_tokens: 200, completion_tokens: 20, total_tokens: 220 },
    });
  });
  expect(sent).toHaveLength(2);
  expect(sent[0]).toContain(fixture.cases[0].description);
  expect(sent[1]).toContain(fixture.cases[1].description);
  expect(report.rows).toMatchObject([
    { status: 'budget-or-contract-stop', attempts: [expect.anything()] },
    { status: 'match', actual: 'EUR777.77', attempts: [expect.anything()] },
  ]);
}, 30_000);

it('records the independent confirmation cases without calling the provider more than once per case', async () => {
  const localFetch = globalThis.fetch;
  const amounts = ['184.60 EUR', '63.28 EUR', null, null, '236.80 EUR', '72.49 EUR', null, null];
  let calls = 0;
  const report = await measureAmountScope('offline-fixture', 'fake-key', async (input, init) => {
    if (String(input) !== endpoint) return localFetch(input, init);
    const body = JSON.parse(String(init?.body));
    const value = amounts[calls++];
    const custom_fields = value ? [{ field_name: 'Amount', value }] : [];
    return Response.json({
      model: body.model,
      choices: [{ message: { content: JSON.stringify({ custom_fields }) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 200, completion_tokens: 20, total_tokens: 220 },
    });
  }, 'confirmation');
  expect(report.protocol).toBe('amount-scope-confirmation-v1');
  expect(calls).toBe(8);
  expect(report.rows.map((row) => row.status)).toEqual(Array(8).fill('match'));
}, 30_000);

it('measures five PDF-derived cases and rejects an amount selected for an ambiguous case', async () => {
  const localFetch = globalThis.fetch;
  const outputs = [null, '777.77 EUR', '45.00 EUR', '777.77 EUR', null];
  let calls = 0;
  const report = await measureAmountScope('offline-fixture', 'fake-key', async (input, init) => {
    if (String(input) !== endpoint) return localFetch(input, init);
    const body = JSON.parse(String(init?.body));
    const value = outputs[calls++];
    const custom_fields = value === null ? [] : [{ field_name: 'Amount', value }];
    return Response.json({
      model: body.model,
      choices: [{ message: { content: JSON.stringify({ custom_fields }) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 200, completion_tokens: 20, total_tokens: 220 },
    });
  }, true);
  expect(calls).toBe(5);
  expect(report.rows.map((row) => row.status)).toEqual(['match', 'match', 'match', 'mismatch', 'match']);
}, 30_000);

it('measures eight GPT41 cases with the new audit contract and shared fixed reservation', async () => {
  const localFetch = globalThis.fetch;
  const values = ['EUR184.60', 'EUR63.28', null, null, 'EUR236.80', 'EUR72.49', null, null];
  let calls = 0;
  const report = await measureAmountScope('a'.repeat(40), 'fake-key', async (input, init) => {
    if (String(input) !== endpoint) return localFetch(input, init);
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe('gpt-4.1-mini-2025-04-14');
    expect(body.max_tokens ?? body.max_completion_tokens).toBeLessThanOrEqual(1000);
    const value = values[calls++];
    return Response.json({ model: body.model, choices: [{ message: { content: JSON.stringify({ custom_fields: value ? [{ field_name: 'Amount', value }] : [] }) }, finish_reason: 'stop' }], usage: { prompt_tokens: 200, completion_tokens: 20, total_tokens: 220 } });
  }, 'confirmation-gpt41');
  const { auditAmountReport, confirmationContract } = await import('../helpers/amountReportAudit.js');
  const { readFileSync } = await import('node:fs');
  const frozen = JSON.parse(readFileSync(new URL('./amount-confirmation.fixture.json', import.meta.url), 'utf8'));
  expect(calls).toBe(8);
  expect(report.protocol).toBe('amount-scope-confirmation-gpt41-v1');
  const audit = auditAmountReport(report, confirmationContract('a'.repeat(40), fixture, frozen, 'gpt41'));
  expect(audit).toMatchObject({ integrity: 'valid', samplePass: true, totals: { attempts: 8 } });
  expect(audit.totals.reservedDollars).toBeLessThanOrEqual(0.05);
  expect(auditAmountReport(report, confirmationContract('a'.repeat(40), fixture, frozen)).integrity).toBe('invalid');
}, 30_000);

it('stops the whole GPT41 run before an analyzer retry can reach HTTP', async () => {
  const localFetch = globalThis.fetch;
  let calls = 0;
  const report = await measureAmountScope('a'.repeat(40), 'fake-key', async (input, init) => {
    if (String(input) !== endpoint) return localFetch(input, init);
    const body = JSON.parse(String(init?.body)); calls++;
    return Response.json({ model: body.model, choices: [{ message: { content: 'invalid' }, finish_reason: 'stop' }], usage: { prompt_tokens: 200, completion_tokens: 20 } });
  }, 'confirmation-gpt41');
  expect(calls).toBe(1);
  expect(report.rows).toHaveLength(8);
  expect(report.rows.every(row => row.status === 'budget-or-contract-stop')).toBe(true);
}, 30_000);
