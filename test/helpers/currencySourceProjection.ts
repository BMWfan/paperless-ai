/** Offline-only execution of fixed functions from an explicitly reviewed Git source. */
import vm from 'node:vm';
import ts from 'typescript';
import type { PaperlessCustomField } from '../../src/server/paperless/types.js';

export function sourceCurrencyProjection(normalizerSource: string, applierSource: string) {
  const start = applierSource.indexOf('export function convertCustomFieldValue(');
  const end = applierSource.indexOf('\nfunction sameSet(', start);
  if (start < 0 || end < start || normalizerSource.length > 131072 || applierSource.length > 131072) throw new Error('Unsupported reviewed converter source');
  // Fixed source paths/functions only, never code from a report. No process,
  // require, provider, fetch or remote protocol exists in this VM context.
  const module = { exports: {} as { normalizeValue?: (v: unknown, f: PaperlessCustomField) => unknown } };
  vm.runInNewContext(normalizerSource, { module }, { timeout: 1000 });
  const normalize = module.exports.normalizeValue;
  if (!normalize) throw new Error('Missing reviewed normalizer');
  const exports: { convertCustomFieldValue?: (f: PaperlessCustomField, v: string, c?: string) => unknown } = {};
  const code = ts.transpileModule(applierSource.slice(start, end), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, normalizeFieldValue: normalize }, { timeout: 1000 });
  const convert = exports.convertCustomFieldValue;
  if (!convert) throw new Error('Missing reviewed converter');
  return (values: { field_name: string; value: string }[], field: PaperlessCustomField, configuredCurrency?: string) => {
    if (field.data_type !== 'monetary') throw new Error('Only reviewed monetary projection is supported');
    const amounts = values.filter(v => v.field_name.toLowerCase() === field.name.toLowerCase());
    if (amounts.some(v => typeof v.value !== 'string' || v.value.length > 5000)) throw new Error('Invalid bounded suggestion');
    return { analyzerSuggestions: structuredClone(amounts), sharedNormalized: amounts.map(v => normalize(v.value, field) ?? null),
      applicationConverted: amounts.map(v => convert(field, v.value, configuredCurrency) ?? null) };
  };
}
