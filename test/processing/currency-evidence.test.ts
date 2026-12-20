import { expect, it } from 'vitest';
import { currentCharge, enforceCurrencyEvidence } from '../../src/server/processing/currencyEvidence.js';
import { normalizeSuggestion } from '../../src/server/processing/suggestion.js';
import { analyzeContent } from '../../src/server/processing/analyzer.js';
import { createHarness, analysisJson } from '../helpers/appHarness.js';
import { currencyCases as cases } from '../helpers/currencyContractRegression.js';

const field = { name: 'Amount', type: 'monetary' as const, description: '', requireExplicitCurrency: true };
const row = (value: string) => ({ field_name: 'Amount', value });
const other = { field_name: 'Reference', value: 'A23' };
const suggestion = (...amounts: string[]) => ({ custom_fields: [...amounts.map(row), other] });
const historical = cases.find((c) => c.id === 'strict-historical-currency')!.document;

it.each(cases.filter((c) => c.policy === 'explicit-currency'))('checks current evidence for $id', (sample) => {
  expect(currentCharge(sample.document) ?? null).toBe(sample.expected);
});
it.each(['68.25', 'EUR68.25', 'EUR93.16'])('rejects %s when only the archived amount has a currency', (value) => {
  expect(enforceCurrencyEvidence(suggestion(value), [field], historical).custom_fields).toEqual([other]);
});
it('preserves defaults, unrelated fields and supported explicit amounts', () => {
  const text = 'Zu zahlen: 68,25 EUR. Altbeleg: CHF 40.';
  expect(currentCharge(text)).toBe('EUR68.25');
  expect(enforceCurrencyEvidence(suggestion('68.25 EUR'), [field], text)).toEqual(normalizeSuggestion(suggestion('68.25 EUR')));
  expect(enforceCurrencyEvidence(suggestion('68.25'), [{ ...field, requireExplicitCurrency: false }], historical)).toEqual(
    normalizeSuggestion(suggestion('68.25')),
  );
  expect(enforceCurrencyEvidence(suggestion('EUR68.25', 'EUR68.25'), [field], text).custom_fields).toEqual([other]);
  for (const bad of [
    'Historical attachment:\nAmount due EUR 68.25',
    'Last year:\nAmount due EUR 68.25',
    'Frühere Rechnung:\nZahlbetrag EUR 68.25',
    'Zahlbetrag EUR 68.25. Zahlung erhalten.',
    'Amount due EUR 9.99. Payment received.',
    'Previous invoice. Amount due EUR 68.25',
    'Vorjahresrechnung: Zahlbetrag EUR 68.25',
    'Amount due EUR 9.99. Payment already settled.',
    'Payable EUR 12.30 or USD 12.30',
    'Paid amount due EUR 12.30',
    'Please pay ABC 44.00',
    'Payable EUR 1.234,56',
  ]) {
    expect(currentCharge(bad)).toBeUndefined();
  }
});
it('suppresses the recorded bare analyzer proposal before a default can be applied', async () => {
  const h = await createHarness({ config: { processing: { customFields: [{ ...field, currency: 'EUR' }] } } });
  try {
    h.llm.reply(analysisJson({ custom_fields: [row('68.25')] }));
    const result = await analyzeContent(h.ctx, historical, { feature: 'process' });
    expect(result.suggestion.custom_fields).toEqual([]);
    expect(JSON.stringify(h.llm.chatRequests()[0].body)).toContain('Never use a default');
  } finally {
    await h.close();
  }
});
