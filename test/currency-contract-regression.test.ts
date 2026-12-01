import { expect, it } from 'vitest';
import { currencyCases, currencyContract, projectCurrencyValues, replayCurrencyContract } from './helpers/currencyContractRegression.js';

const sha = 'a'.repeat(40);
function answers() {
  const values = ['63.28', '12.50', 'CHF12.50', 'EUR63.28', null, null, null, null];
  return Object.fromEntries(currencyCases.map((c, i) => [c.id, { custom_fields: values[i] === null ? [] : [{ field_name: 'Amount', value: values[i] }] }]));
}

it('separates all processing stages, records actual prompts and uses only local GET transport', async () => {
  const before = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || (init?.method && init.method !== 'GET')) throw new Error('No external network or writes in offline test');
    calls.push(url.pathname);
    return before(input, init);
  };
  const installed = globalThis.fetch;
  try {
    const report = await replayCurrencyContract(sha, answers());
    expect(globalThis.fetch).toBe(installed);
    expect(report).toMatchObject({ protocol: 'currency-processing-stages-v2', externalModelCalls: 0, writerCalls: 0 });
    expect(report.origin).toContain('not-model-measurement');
    expect(report.qualification).toContain('UNQUALIFIED');
    expect(calls.length).toBeGreaterThan(0);
    expect(report.rows).toHaveLength(8);
    const first = report.rows[0];
    expect(first).toMatchObject({
      analyzerSuggestions: [{ field_name: 'Amount', value: '63.28' }], sharedNormalized: ['63.28'],
      applicationConverted: ['EUR63.28'], outcome: 'correct-value', scoringStage: 'application-conversion-projection', simulatedHttpAttempts: 1,
    });
    expect(report.rows.every(r => ['correct-value', 'correct-omission'].includes(r.outcome))).toBe(true);
    for (const row of report.rows) {
      const prompt = JSON.stringify(row.prompts);
      if (row.policy === 'explicit-currency') {
        expect(prompt).not.toContain('default currency');
        expect(prompt).toContain('currency is missing or ambiguous');
        expect(row.promptConfiguration).not.toHaveProperty('currency');
        expect(row.nativeField.extra_data).toBeNull();
      } else {
        expect(prompt).toContain(`default currency ${row.promptConfiguration.currency}`);
      }
    }
  } finally { globalThis.fetch = before; }
}, 30_000);

it('retains wrong, missing, invalid and multiple suggestions instead of rescuing them with scores', async () => {
  const data = answers();
  data['configured-eur'] = { custom_fields: [] };
  data['strict-current-eur'] = { custom_fields: [{ field_name: 'Amount', value: '63.28' }] };
  data['strict-no-currency'] = { custom_fields: [{ field_name: 'Amount', value: '68.25' }] };
  data['strict-historical-currency'] = { custom_fields: [{ field_name: 'Amount', value: 'EUR93.16' }] };
  data['strict-no-payment'] = { custom_fields: [{ field_name: 'Amount', value: 'invalid' }] };
  data['strict-two-receipts'] = { custom_fields: [{ field_name: 'Amount', value: 'EUR32.90' }, { field_name: 'amount', value: 'EUR58.40' }] };
  const report = await replayCurrencyContract(sha, data);
  expect(report.rows.map(r => r.outcome)).toEqual([
    'missing-value', 'correct-value', 'correct-value', 'wrong-value', 'unexpected-value', 'unexpected-value', 'invalid-value', 'multiple-proposals',
  ]);
  const duplicate = report.rows[7];
  expect(duplicate.syntheticProviderAnswer).toEqual(data['strict-two-receipts']);
  // The actual analyzer currently deduplicates field names. Keep the synthetic source
  // proposals separately so this does not hide the ambiguous source answer.
  expect(duplicate.analyzerSuggestions).toHaveLength(1);
}, 30_000);

it('projects native precedence and explicit currency without mutating suggestions or claiming semantic evidence', () => {
  const field = { id: 10, name: 'Amount', data_type: 'monetary' as const, extra_data: { default_currency: 'CHF' } };
  const values = [{ field_name: 'Amount', value: '63.28' }];
  const before = JSON.stringify(values);
  expect(projectCurrencyValues(values, field, 'EUR')).toMatchObject({ sharedNormalized: ['63.28'], applicationConverted: ['CHF63.28'] });
  expect(projectCurrencyValues([{ field_name: 'Amount', value: 'USD12.50' }], field, 'EUR').applicationConverted).toEqual(['USD12.50']);
  expect(JSON.stringify(values)).toBe(before);
});

it('refuses strict defaults and conflicting prompt/default policies before any model or writer work', () => {
  const strict = currencyCases.find(c => c.policy === 'explicit-currency')!;
  expect(() => currencyContract({ ...strict, configuredCurrency: 'EUR' })).toThrow('Strict');
  expect(() => currencyContract({ ...strict, nativeCurrency: 'CHF' })).toThrow('Strict');
  expect(() => currencyContract({ ...currencyCases[0], nativeCurrency: 'CHF' })).toThrow('Conflicting');
  expect(() => currencyContract({ ...currencyCases[0], configuredCurrency: 'invalid' })).toThrow('Invalid');
});

it('refuses missing/extra answers and non-SHA input rather than silently dropping a case', async () => {
  const missing = answers(); delete missing['strict-no-currency'];
  await expect(replayCurrencyContract(sha, missing)).rejects.toThrow('Exactly one');
  await expect(replayCurrencyContract(sha, { ...answers(), extra: {} })).rejects.toThrow('Exactly one');
  await expect(replayCurrencyContract('not-reviewed', answers())).rejects.toThrow('Exact source');
});


it('does not count malformed source field shapes as successful omissions', async () => {
  const data: Record<string, unknown> = answers();
  data['strict-no-payment'] = { custom_fields: 'malformed' };
  const report = await replayCurrencyContract(sha, data);
  expect(report.rows[6]).toMatchObject({ sourceShapeValid: false, outcome: 'invalid-value', analyzerSuggestions: [] });
}, 30_000);


it('never rewards discarded null/array/placeholder proposals or whitespace-obscured duplicates', async () => {
  const data: Record<string, unknown> = answers();
  data['strict-no-currency'] = { custom_fields: [{ field_name: 'Amount', value: null }] };
  data['strict-historical-currency'] = { custom_fields: [{ field_name: 'Amount', value: [] }] };
  data['strict-no-payment'] = { custom_fields: [{ field_name: 'Amount', value: 'fill in the value' }] };
  data['strict-current-eur'] = { custom_fields: [{ field_name: 'Amount', value: 'EUR63.28' }, { field_name: ' amount ', value: 'EUR90.12' }] };
  const report = await replayCurrencyContract(sha, data);
  expect(report.rows.slice(4, 7).map(r => r.outcome)).toEqual(['invalid-value', 'invalid-value', 'invalid-value']);
  expect(report.rows[3]).toMatchObject({ outcome: 'multiple-proposals' });
  expect(report.rows[3].analyzerSuggestions).toHaveLength(1);
}, 30_000);
