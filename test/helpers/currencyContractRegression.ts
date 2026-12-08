/** Development-only, synthetic transport. No keys, inference or document writes. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { PaperlessCustomField } from '../../src/server/paperless/types.js';
import { analyzeContent } from '../../src/server/processing/analyzer.js';
import { convertCustomFieldValue } from '../../src/server/processing/applier.js';
import { normalizeFieldValue } from '../../src/server/learning/fields.js';
import { createHarness } from './appHarness.js';
import { endpoint } from './modelRegressionBudget.js';

import { currencyContract, currencyModel as model, currencyProtocol, scoreCurrencyAnswer, type CurrencyCase } from './currencyProtocol.js';
export { currencyContract, currencyProtocol, type CurrencyCase } from './currencyProtocol.js';
export const currencyFixtureText = readFileSync(new URL('../processing/currency-contract-v2.fixture.json', import.meta.url), 'utf8');
export const currencyCases: CurrencyCase[] = JSON.parse(currencyFixtureText);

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
      const { sourceShapeValid, outcome } = scoreCurrencyAnswer(answers[sample.id], stages, sample.expected);
      rows.push({ ...sample, nativeField: contract.field, promptConfiguration: contract.processingField, prompts,
        syntheticProviderAnswer: structuredClone(answers[sample.id]), sourceShapeValid, ...stages,
        scoringStage: 'application-conversion-projection' as const, outcome, simulatedHttpAttempts: calls });
    }
    return { sha, protocol: currencyProtocol, model, fixtureSha256: createHash('sha256').update(currencyFixtureText).digest('hex'),
      origin: 'synthetic-transport-fixture-not-model-measurement', externalModelCalls: 0, writerCalls: 0,
      qualification: 'UNQUALIFIED; converter projections and simulated answers do not prove model or native API accuracy', rows };
  } finally { globalThis.fetch = originalFetch; await harness.close(); }
}
