/** Development-only, synthetic transport. No keys, inference or document writes. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { PaperlessCustomField } from '../../src/server/paperless/types.js';
import { analyzeContent } from '../../src/server/processing/analyzer.js';
import { convertCustomFieldValue } from '../../src/server/processing/applier.js';
import { normalizeFieldValue } from '../../src/server/learning/fields.js';
import { createHarness } from './appHarness.js';
import { endpoint } from './modelRegressionBudget.js';

export interface CurrencyCase {
  id: string;
  policy: 'default-allowed' | 'explicit-currency';
  document: string;
  configuredCurrency?: string;
  nativeCurrency?: string;
  expected: string | null;
}
export const currencyFixtureText = readFileSync(new URL('../processing/currency-contract-v2.fixture.json', import.meta.url), 'utf8');
export const currencyCases: CurrencyCase[] = JSON.parse(currencyFixtureText);
export const currencyProtocol = 'currency-processing-stages-v2';
const model = 'gpt-4.1-mini-2025-04-14';

/** A syntactically valid value is not proof of currency/role evidence in text. */
export function currencyContract(sample: CurrencyCase) {
  if (!['default-allowed', 'explicit-currency'].includes(sample.policy) ||
      !sample.id || sample.document.length < 10 ||
      [sample.configuredCurrency, sample.nativeCurrency].some(c => c !== undefined && !/^[A-Z]{3}$/.test(c))) {
    throw new Error('Invalid currency measurement case');
  }
  if (sample.policy === 'explicit-currency' && (sample.configuredCurrency || sample.nativeCurrency)) {
    throw new Error('Strict currency case cannot contain default currency');
  }
  if (sample.nativeCurrency && sample.configuredCurrency && sample.nativeCurrency !== sample.configuredCurrency) {
    throw new Error('Conflicting native/configured defaults cannot grade the same prompt');
  }
  const currency = sample.nativeCurrency || sample.configuredCurrency;
  const description = sample.policy === 'explicit-currency'
    ? 'Extract only the currently payable amount. Include its explicitly stated three-letter currency from that same current charge. Omit the field if no current payment is requested, currency is missing or ambiguous, or multiple charges qualify. Never use historical attachment currency or amounts.'
    : 'Extract only the currently payable amount. Preserve an explicit document currency; otherwise the configured default currency may be used. Omit the field if no current payment is requested or multiple charges qualify.';
  const field: PaperlessCustomField = { id: 10, name: 'Amount', data_type: 'monetary',
    extra_data: sample.nativeCurrency ? { default_currency: sample.nativeCurrency } : null };
  return { field, processingField: { name: field.name, type: 'monetary' as const, ...(currency ? { currency } : {}), description },
    configuredCurrency: sample.configuredCurrency, nativeCurrency: sample.nativeCurrency };
}

/** Project existing converters without calling the writer or modifying values. */
export function projectCurrencyValues(values: { field_name: string; value: string }[], field: PaperlessCustomField, configuredCurrency?: string) {
  const amounts = values.filter(v => v.field_name.toLowerCase() === field.name.toLowerCase());
  return {
    analyzerSuggestions: structuredClone(amounts),
    sharedNormalized: amounts.map(v => normalizeFieldValue(v.value, field) ?? null),
    applicationConverted: amounts.map(v => convertCustomFieldValue(field, v.value, configuredCurrency) ?? null),
  };
}

/** Answers are caller-supplied synthetic JSON, never obtained from a model. */
export async function replayCurrencyContract(sha: string, answers: Record<string, unknown>) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Exact source SHA required');
  if (currencyCases.length !== 8 || new Set(currencyCases.map(c => c.id)).size !== 8 ||
      Object.keys(answers).length !== 8 || currencyCases.some(c => !Object.hasOwn(answers, c.id))) {
    throw new Error('Exactly one synthetic answer per frozen case required');
  }
  // Validate all policies before opening a harness. Do not repair conflicting defaults.
  const contracts = currencyCases.map(currencyContract);
  const harness = await createHarness({ env: { OPENAI_API_KEY: 'synthetic-only-no-real-key' },
    config: { ai: { provider: 'openai', responseTokens: 1000 } } });
  const originalFetch = globalThis.fetch;
  const localOrigin = new URL(harness.paperless.url).origin;
  const rows = [];
  try {
    harness.ctx.learning.configure({ enabled: false, mode: 'disabled' });
    const nativeField = harness.paperless.addCustomField('Amount', 'monetary', null, 10);
    for (const [index, sample] of currencyCases.entries()) {
      const contract = contracts[index];
      nativeField.extra_data = contract.field.extra_data;
      let calls = 0;
      const prompts: unknown[] = [];
      // This dispatcher forwards only GETs to our own ephemeral fixture server.
      // The public API URL is intercepted, never forwarded to originalFetch.
      globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (!(input instanceof Request) && url.origin === localOrigin && (!init?.method || init.method === 'GET')) {
          return originalFetch(input, { ...init, redirect: 'error' });
        }
        if (input instanceof Request || url.href !== endpoint || init?.method !== 'POST' || typeof init.body !== 'string' || calls >= 1) {
          throw new Error('Synthetic replay refused external request or retry');
        }
        const body = JSON.parse(init.body);
        if (body.model !== model) throw new Error('Synthetic replay model mismatch');
        calls++;
        prompts.push(structuredClone(body.messages));
        return Response.json({ model, choices: [{ message: { content: JSON.stringify(answers[sample.id]) }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 200, completion_tokens: 20, total_tokens: 220 } });
      };
      const result = await analyzeContent(harness.ctx, sample.document, { feature: 'manual', model,
        processing: { ...harness.ctx.cfg.processing, customFields: [contract.processingField] } });
      const stages = projectCurrencyValues(result.suggestion.custom_fields, contract.field, contract.configuredCurrency);
      const raw = answers[sample.id] as { custom_fields?: unknown };
      const sourceShapeValid = Array.isArray(raw?.custom_fields) && raw.custom_fields.every(v =>
        v && typeof v === 'object' && typeof v.field_name === 'string' && Object.hasOwn(v, 'value'));
      const rawAmounts = Array.isArray(raw?.custom_fields)
        ? raw.custom_fields.filter(v => v && typeof v === 'object' && typeof v.field_name === 'string' && v.field_name.trim().toLowerCase() === 'amount') : [];
      const multiple = rawAmounts.length > 1 || stages.analyzerSuggestions.length > 1;
      const converted = stages.applicationConverted;
      const invalidSourceValue = rawAmounts.some(v => !(typeof v.value === 'string' || (typeof v.value === 'number' && Number.isFinite(v.value))));
      const droppedProposal = rawAmounts.length > 0 && stages.analyzerSuggestions.length === 0;
      const invalid = !sourceShapeValid || invalidSourceValue || droppedProposal || (stages.analyzerSuggestions.length > 0 && converted.some(v => v === null));
      const outcome = multiple ? 'multiple-proposals' : invalid ? 'invalid-value'
        : sample.expected === null ? (converted.length === 0 ? 'correct-omission' : 'unexpected-value')
          : converted.length === 0 ? 'missing-value' : converted[0] === sample.expected ? 'correct-value' : 'wrong-value';
      rows.push({ ...sample, nativeField: contract.field, promptConfiguration: contract.processingField, prompts,
        syntheticProviderAnswer: structuredClone(answers[sample.id]), sourceShapeValid, ...stages,
        scoringStage: 'application-conversion-projection' as const, outcome, simulatedHttpAttempts: calls });
    }
    return { sha, protocol: currencyProtocol, model, fixtureSha256: createHash('sha256').update(currencyFixtureText).digest('hex'),
      origin: 'synthetic-transport-fixture-not-model-measurement', externalModelCalls: 0, writerCalls: 0,
      qualification: 'UNQUALIFIED; converter projections and simulated answers do not prove model or native API accuracy', rows };
  } finally { globalThis.fetch = originalFetch; await harness.close(); }
}
