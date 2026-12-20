import { writeFileSync } from 'node:fs';
import { measureRegression } from './modelRegression.js';
import { amountConfirmationCallCount, measureAmountScope } from './amountScopeRegression.js';
import { liveCurrencyProtocol, currencyEvidenceLimits } from './currencyProtocol.js';
import { measureLiveCurrency } from './currencyLiveMeasurement.js';
import { limits, snapshots, gpt41Confirmation } from './modelRegressionBudget.js';

const key = process.env.MODEL_REGRESSION_API_KEY;
const sha = process.env.MODEL_REGRESSION_SHA;
if (!key || !sha || !/^[0-9a-f]{40}$/.test(sha) || process.env.GITHUB_ACTIONS !== 'true') {
  throw new Error('A reviewed GitHub Actions measurement SHA and environment test key are required');
}
delete process.env.MODEL_REGRESSION_API_KEY;
const mode = process.env.MODEL_REGRESSION_MODE ?? 'baseline';
if (mode !== 'baseline' && mode !== 'amount-scope' && mode !== 'amount-scope-pdf' && mode !== 'amount-scope-confirmation' && mode !== 'amount-scope-confirmation-gpt41' && mode !== 'currency-stages-v2') throw new Error('Unknown measurement mode');
const currencyV2 = mode === 'currency-stages-v2';
const amountScope = mode !== 'baseline';
const includeImportedPdfs = mode === 'amount-scope-pdf';
const gpt41 = mode === 'amount-scope-confirmation-gpt41';
const confirmation = mode === 'amount-scope-confirmation' || gpt41;
const calls = confirmation ? amountConfirmationCallCount : includeImportedPdfs ? 5 : amountScope ? 2 : limits.calls;
console.log(JSON.stringify({ sha, mode, snapshots, limits: gpt41 || currencyV2 ? { ...limits, ...gpt41Confirmation, protocol: currencyV2 ? liveCurrencyProtocol : gpt41Confirmation.protocol } : { ...limits, calls }, maxEurPerUsdWithTaxes: 4 / 3 }));
const report = currencyV2 ? await measureLiveCurrency(sha, key) : amountScope ? await measureAmountScope(sha, key, globalThis.fetch, gpt41 ? 'confirmation-gpt41' : confirmation ? 'confirmation' : includeImportedPdfs) : await measureRegression(sha, key);
const reportText = JSON.stringify(report, null, 2) + '\n';
if (currencyV2 && Buffer.byteLength(reportText) > currencyEvidenceLimits.reportBytes) throw new Error('Bounded report exceeded cap');
writeFileSync('model-regression-report.json', reportText);
if (currencyV2 ? report.rows.some(row => !('outcome' in row) || !['correct-value', 'correct-omission'].includes(String(row.outcome))) : report.rows.some((row) => row.status !== (amountScope ? 'match' : 'measured'))) process.exitCode = 1;
