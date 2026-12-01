import type { PaperlessCustomField } from '../../src/server/paperless/types.js';

export interface CurrencyCase {
  id: string;
  policy: 'default-allowed' | 'explicit-currency';
  document: string;
  configuredCurrency?: string;
  nativeCurrency?: string;
  expected: string | null;
}
export const currencyProtocol = 'currency-processing-stages-v2';
export const currencyModel = 'gpt-4.1-mini-2025-04-14';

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


export function scoreCurrencyAnswer(answer: unknown, stages: { analyzerSuggestions: {field_name: string; value: string}[]; applicationConverted: unknown[] }, expected: string | null) {
const raw = answer as { custom_fields?: unknown };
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
        : expected === null ? (converted.length === 0 ? 'correct-omission' : 'unexpected-value')
          : converted.length === 0 ? 'missing-value' : converted[0] === expected ? 'correct-value' : 'wrong-value';
  return { sourceShapeValid, outcome };
}

export const liveCurrencyProtocol = 'currency-stages-live-v2';
export const currencyEvidenceLimits = { responseBytes: 65536, reportBytes: 2_097_152 } as const;

/** Missing optional total is permitted; a supplied total must reconcile exactly. */
export function reportedTotalConsistent(usage: unknown): boolean {
  if (!usage || typeof usage !== 'object' || Array.isArray(usage) || !Object.hasOwn(usage, 'total_tokens')) return true;
  const u = usage as Record<string, unknown>;
  return Number.isSafeInteger(u.prompt_tokens) && Number.isSafeInteger(u.completion_tokens) && Number.isSafeInteger(u.total_tokens) &&
    Number(u.prompt_tokens) >= 0 && Number(u.completion_tokens) >= 0 && Number(u.total_tokens) === Number(u.prompt_tokens) + Number(u.completion_tokens);
}
