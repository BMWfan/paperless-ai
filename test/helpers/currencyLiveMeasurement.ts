/** Optional owner-gated live adapter. Tests pass a synthetic transport explicitly. */
import { createHash } from 'node:crypto';
import { analyzeContent } from '../../src/server/processing/analyzer.js';
import { extractJsonObject } from '../../src/server/ai/json.js';
import { createHarness } from './appHarness.js';
import { currencyCases, currencyFixtureText, projectCurrencyValues } from './currencyContractRegression.js';
import { currencyContract, currencyModel, scoreCurrencyAnswer, liveCurrencyProtocol, currencyEvidenceLimits, reportedTotalConsistent } from './currencyProtocol.js';
import { meterRegression, endpoint, type ConfirmationBudget } from './modelRegressionBudget.js';

export { liveCurrencyProtocol } from './currencyProtocol.js';
export const maxResponseBytes = currencyEvidenceLimits.responseBytes;
export const digest = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
export interface CurrencyCapture {
  requestBody?: string; requestSha256: string; status?: number;
  responseBase64?: string; responseSha256?: string; responseComplete: boolean; refusedSecret?: boolean;
}

/** Recognize literal and JSON-escaped reflections before preserving raw bytes. */
function containsKnownSecret(bytes: Uint8Array, key: string) {
  const needles = [key, Buffer.from(key).toString('base64'), Buffer.from(key).toString('hex')];
  let text = Buffer.from(bytes).toString('utf8');
  // Escapes shrink each pass; response bytes are already bounded to 64 KiB.
  for (let i = 0; i < 32; i++) {
    if (needles.some(needle => text.includes(needle))) return true;
    const decoded = text.replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\\//g, '/').replace(/\\\\/g, '\\');
    if (decoded === text) break;
    text = decoded;
  }
  return false;
}

async function boundedResponse(response: Response) {
  const reader = response.body?.getReader();
  const parts: Buffer[] = []; let size = 0, complete = true;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        const keep = Math.min(value.length, maxResponseBytes - size);
        if (keep) parts.push(Buffer.from(value.subarray(0, keep)));
        size += keep;
        if (keep !== value.length) { complete = false; await reader.cancel(); break; }
      }
    } catch { complete = false; } finally { reader.releaseLock(); }
  }
  return { bytes: Buffer.concat(parts, size), complete };
}

export async function measureLiveCurrency(sha: string, key: string, providedTransport?: typeof fetch) {
  if (!providedTransport && (process.env.GITHUB_ACTIONS !== 'true' || process.env.MODEL_REGRESSION_SHA !== sha)) throw new Error('Owner-gated GitHub Actions source required for live transport');
  const transport = providedTransport ?? globalThis.fetch;
  if (!/^[a-f0-9]{40}$/.test(sha) || key.length < 8 || currencyCases.length !== 8 || new Set(currencyCases.map(c => c.id)).size !== 8) throw new Error('Reviewed eight-case source and test key required');
  const contracts = currencyCases.map(currencyContract);
  const shared: ConfirmationBudget = { reserved: 0, calls: 0, stopped: false };
  const harness = await createHarness({ env: { OPENAI_API_KEY: key }, config: { ai: { provider: 'openai', responseTokens: 1000 } } });
  const originalFetch = globalThis.fetch;
  const report = { sha, protocol: liveCurrencyProtocol, model: currencyModel, origin: 'live-openai-analyzer', scoringStage: 'application-conversion-projection',
    fixtureSha256: digest(currencyFixtureText), qualification: 'UNQUALIFIED diagnostic sample; no automatic promotion',
    rows: [] as Record<string, unknown>[], budget: { reservedDollars: 0, attempts: 0, stopped: false }, cleanupFailed: false };
  try {
    harness.ctx.learning.configure({ enabled: false, mode: 'disabled' });
    const native = harness.paperless.addCustomField('Amount', 'monetary', null, 10);
    for (const [index, sample] of currencyCases.entries()) {
      const contract = contracts[index]; native.extra_data = contract.field.extra_data;
      const captures: CurrencyCapture[] = [];
      const capturedTransport: typeof fetch = async (input, init) => {
        if (String(input) !== endpoint) return transport(input, init);
        const body = String(init?.body);
        const capture: CurrencyCapture = { requestSha256: digest(body), responseComplete: false };
        captures.push(capture);
        if (body.includes(key)) { capture.refusedSecret = true; shared.stopped = true; throw new Error('Secret disclosure refused'); }
        capture.requestBody = body;
        let response: Response;
        try { response = await transport(input, init); } catch { shared.stopped = true; throw new Error('Provider transport failed'); }
        capture.status = response.status;
        const { bytes, complete } = await boundedResponse(response);
        if (containsKnownSecret(bytes, key)) { capture.refusedSecret = true; shared.stopped = true; throw new Error('Secret disclosure refused'); }
        capture.responseBase64 = bytes.toString('base64'); capture.responseSha256 = digest(bytes); capture.responseComplete = complete;
        if (!complete) { shared.stopped = true; throw new Error('Incomplete or oversized provider response'); }
        try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { shared.stopped = true; throw new Error('Invalid response encoding'); }
        let data: unknown;
        try { data = JSON.parse(bytes.toString('utf8')); } catch { /* meter will reject invalid JSON/usage */ }
        if (response.ok && data && typeof data === 'object' && !reportedTotalConsistent((data as {usage?: unknown}).usage)) {
          shared.stopped = true; throw new Error('Contradictory provider usage total');
        }
        if (!response.ok) shared.stopped = true;
        return new Response(bytes, { status: response.status, headers: { 'content-type': 'application/json' } });
      };
      const meter = meterRegression(capturedTransport, new URL(harness.paperless.url).origin, 1, shared);
      globalThis.fetch = meter.fetch;
      let stages: ReturnType<typeof projectCurrencyValues> = { analyzerSuggestions: [], sharedNormalized: [], applicationConverted: [] };
      let status = 'unmeasured'; let evaluation: { sourceShapeValid?: boolean; outcome: string } = { outcome: 'unmeasured' };
      try {
        if (shared.stopped) throw new Error('Shared budget stopped');
        const result = await analyzeContent(harness.ctx, sample.document, { feature: 'manual', model: currencyModel,
          processing: { ...harness.ctx.cfg.processing, customFields: [contract.processingField] } });
        stages = projectCurrencyValues(result.suggestion.custom_fields, contract.field, contract.configuredCurrency);
        const response = JSON.parse(Buffer.from(captures[0].responseBase64!, 'base64').toString('utf8'));
        if (!Array.isArray(response.choices) || response.choices.length !== 1 || response.choices[0]?.finish_reason !== 'stop' || typeof response.choices[0]?.message?.content !== 'string') throw new Error('Unsupported or incomplete provider answer');
        const answer = extractJsonObject(response.choices[0].message.content);
        evaluation = scoreCurrencyAnswer(answer, stages, sample.expected); status = 'measured';
      } catch {
        shared.stopped = true; status = 'budget-or-contract-stop';
        stages = { analyzerSuggestions: [], sharedNormalized: [], applicationConverted: [] };
        evaluation = { outcome: 'unmeasured' };
      }
      report.rows.push({ case: sample, contract, status, ...stages, ...evaluation, attempts: meter.attempts, captures, budget: meter.totals() });
      report.budget = { reservedDollars: shared.reserved, attempts: shared.calls, stopped: shared.stopped };
    }
    const writes = ['POST', 'PATCH', 'PUT', 'DELETE'].flatMap(m => harness.paperless.calls(m, /.*/));
    if (writes.length) throw new Error('Unexpected fixture write');
    return report;
  } finally {
    globalThis.fetch = originalFetch;
    try { await harness.close(); } catch { report.cleanupFailed = true; }
  }
}
