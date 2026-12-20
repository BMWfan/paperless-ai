import { normalizeSuggestion } from './suggestion.js';
import type { CustomFieldConfig } from '../config/schema.js';
import { normalizeFieldValue } from '../learning/fields.js';
import { normalizeName } from '../paperless/metadata.js';

const amount = { id: 1, name: 'Amount', data_type: 'monetary' } as const;
const currencies = new Set<string>(Intl.supportedValuesOf('currency'));
const current =
  /\b(?:payable|please pay|amount due|balance due|total due|zu zahlen|zahlbetrag|fällig|offener betrag|rechnungsbetrag)\b/iu;
const historyMarker =
  /\b(?:historical|previous|prior|archived?|last year|vorjahr\w*|altbeleg|früher\w*|archiv\w*|historisch\w*)\b/iu;
const settled = /\b(?:paid|settled|bezahlt|beglichen|nothing due|keine zahlung|payment received|zahlung erhalten)\b/iu;
const exclude = /\b(?:receipt|not|no|quittung|nicht|kein\w*)\b/iu;
const pair =
  /(?<![\p{L}\d.,+-])(?:[A-Z]{3}\s*-?\d{1,10}(?:[.,]\d{1,2})?|-?\d{1,10}(?:[.,]\d{1,2})?\s*[A-Z]{3})(?![\p{L}\d]|[.,]\d)/gu;

// Evidence is local to one current charge. Never join a code and a number across clauses.
export function currentCharge(text: string): string | undefined {
  let found: string | undefined;
  let historical = false;
  for (const clause of text.split(/[\r\n;!?]|\.(?=\s|$)/u)) {
    if (historyMarker.test(clause)) {
      historical = true;
      continue;
    }
    if (settled.test(clause) && !historical) return undefined;
    if (!current.test(clause)) continue;
    if (historical || exclude.test(clause)) return undefined;
    const matches = clause.match(pair) ?? [];
    if (found || matches.length !== 1 || clause.length > 240) return undefined;
    const rest = clause.replace(pair, '');
    if (/\d|[€$£]/u.test(rest) || rest.match(/\b[A-Z]{3}\b/g)?.some((code) => currencies.has(code))) return undefined;
    const value = normalizeFieldValue(matches[0], amount);
    if (typeof value !== 'string' || !currencies.has(value.slice(0, 3))) return undefined;
    found = value;
  }
  return found;
}

export function enforceCurrencyEvidence(raw: Record<string, unknown>, fields: CustomFieldConfig[], text: string) {
  const suggestion = normalizeSuggestion(raw);
  const strict = new Set(
    fields.filter((f) => f.type === 'monetary' && f.requireExplicitCurrency).map((f) => normalizeName(f.name)),
  );
  if (!strict.size) return suggestion;
  const evidence = currentCharge(text);
  // Inspect the original rows: ordinary normalization deliberately keeps only the first duplicate.
  const proposals = raw.custom_fields ?? raw.customFields;
  return {
    ...suggestion,
    custom_fields: suggestion.custom_fields.filter((row) => {
      const name = normalizeName(row.field_name);
      if (!strict.has(name)) return true;
      if (evidence === undefined || !Array.isArray(proposals)) return false;
      const matches = proposals.filter((p) => {
        const key = p?.field_name ?? p?.name;
        return typeof key === 'string' && normalizeName(key) === name;
      });
      return (
        matches.length === 1 &&
        typeof matches[0].value === 'string' &&
        normalizeFieldValue(matches[0].value, amount) === evidence &&
        normalizeFieldValue(row.value, amount) === evidence
      );
    }),
  };
}
