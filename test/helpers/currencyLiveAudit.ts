/** Offline auditor: no harness/analyzer/provider imports or HTTP requests. */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { extractJsonObject } from '../../src/server/ai/json.js';
import { normalizeSuggestion } from '../../src/server/processing/suggestion.js';
import { currencyContract, currencyModel, scoreCurrencyAnswer, liveCurrencyProtocol, currencyEvidenceLimits, reportedTotalConsistent, type CurrencyCase } from './currencyProtocol.js';
import { sourceCurrencyProjection } from './currencySourceProjection.js';

export const liveProtocol = liveCurrencyProtocol;
const hash = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
const hex = z.string().regex(/^[a-f0-9]{64}$/);
const budget = z.object({ reservedDollars: z.number().finite().min(0).max(0.05), stopped: z.boolean() }).strict();
const attempt = z.object({ model: z.literal('gpt-4.1-mini-2025-04-14'), inputBound: z.number().int().min(1).max(10000),
  outputBound: z.number().int().min(1).max(1000), requestSha256: hex, durationMs: z.number().int().nonnegative(),
  status: z.number().int().min(100).max(599).optional(), usage: z.unknown().optional() }).strict();
const capture = z.object({ requestBody: z.string().max(10000).optional(), requestSha256: hex,
  status: z.number().int().min(100).max(599).optional(), responseBase64: z.string().max(Math.ceil(currencyEvidenceLimits.responseBytes / 3) * 4).optional(),
  responseSha256: hex.optional(), responseComplete: z.boolean(), refusedSecret: z.boolean().optional() }).strict();
const suggestions = z.array(z.object({ field_name: z.string().max(128), value: z.string().max(5000) }).strict()).max(1);
const projected = z.array(z.string().max(5000).nullable()).max(1);
const row = z.object({ case: z.unknown(), contract: z.unknown(), status: z.enum(['measured', 'unmeasured', 'budget-or-contract-stop']),
  analyzerSuggestions: suggestions, sharedNormalized: projected, applicationConverted: projected,
  sourceShapeValid: z.boolean().optional(), outcome: z.string().max(64), attempts: z.array(attempt).max(1),
  captures: z.array(capture).max(1), budget }).strict();
const schema = z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/), protocol: z.literal(liveProtocol), model: z.literal('gpt-4.1-mini-2025-04-14'),
  origin: z.literal('live-openai-analyzer'), fixtureSha256: hex, qualification: z.literal('UNQUALIFIED diagnostic sample; no automatic promotion'),
  scoringStage: z.literal('application-conversion-projection'), rows: z.array(row).max(8),
  budget: budget.extend({ attempts: z.number().int().min(0).max(8) }), cleanupFailed: z.boolean() }).strict();
const canonical = (v: unknown) => JSON.parse(JSON.stringify(v));
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function auditLiveCurrency(input: unknown, source: { sha: string; fixture: string; normalizer: string; applier: string }) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { integrity: 'invalid' as const, errors: ['invalid-report-shape'], samplePass: false };
  const report = parsed.data;
  const cases: CurrencyCase[] = JSON.parse(source.fixture);
  if (cases.length !== 8 || new Set(cases.map(c => c.id)).size !== 8) throw new Error('Unsupported reviewed fixture');
  const contracts = cases.map(currencyContract);
  const project = sourceCurrencyProjection(source.normalizer, source.applier);
  const errors: string[] = [], rows: Record<string, unknown>[] = [];
  if (report.sha !== source.sha || report.fixtureSha256 !== hash(source.fixture)) errors.push('source-or-fixture-mismatch');
  const index = new Map<string, z.infer<typeof row>>();
  for (const r of report.rows) {
    const id = object(r.case) ? r.case.id : undefined;
    if (typeof id !== 'string' || !cases.some(c => c.id === id)) { errors.push('unknown-case'); continue; }
    if (index.has(id)) { errors.push('duplicate-case'); continue; }
    index.set(id, r);
  }
  let attempts = 0, reserved = 0, stopped = false, inputTokens = 0, outputTokens = 0, usageAttempts = 0;
  for (const [i, sample] of cases.entries()) {
    const r = index.get(sample.id), contract = contracts[i];
    if (!r) { rows.push({ id: sample.id, expected: sample.expected, outcome: 'missing-case' }); continue; }
    const fail = (why: string) => errors.push(sample.id + ':' + why);
    if (!isDeepStrictEqual(r.case, canonical(sample)) || !isDeepStrictEqual(r.contract, canonical(contract))) fail('case-policy-binding');
    if (stopped && r.attempts.length) fail('attempt-after-shared-stop');
    if (r.attempts.length !== r.captures.length) fail('capture-attempt-count');
    let replay: { stages: ReturnType<typeof project>; evaluation: ReturnType<typeof scoreCurrencyAnswer> } | undefined;
    let mandatoryStop = false;
    let localReservation = 0, response: Record<string, unknown> | undefined;
    for (const [j, a] of r.attempts.entries()) {
      attempts++; localReservation += (a.inputBound * 0.4 + a.outputBound * 1.6) / 1e6;
      const c = r.captures[j]; if (!c) continue;
      if (c.requestSha256 !== a.requestSha256) fail('request-hash-binding');
      if (!c.requestBody) {
        if (!c.refusedSecret || r.status === 'measured') fail('missing-request-source');
      } else {
        if (hash(c.requestBody) !== c.requestSha256 || Buffer.byteLength(c.requestBody) + 1024 !== a.inputBound) fail('request-digest-or-bound');
        let body: Record<string, unknown> = {};
        try { const data = JSON.parse(c.requestBody); if (object(data)) body = data; else fail('request-json'); } catch { fail('request-json'); }
        const allowed = ['model','messages','response_format','temperature','reasoning_effort','max_tokens','max_completion_tokens'];
        if (!object(body) || Object.keys(body).some(k => !allowed.includes(k)) || body.model !== currencyModel ||
            (body.max_tokens ?? body.max_completion_tokens) !== a.outputBound || (body.max_tokens !== undefined && body.max_completion_tokens !== undefined) ||
            !Array.isArray(body.messages) || body.messages.some(m => !object(m) || !['system','user','assistant','developer'].includes(String(m.role)) || typeof m.content !== 'string' || Object.keys(m).some(k => !['role','content'].includes(k)))) fail('request-contract');
        const messages = Array.isArray(body.messages) ? body.messages.filter(object) : [];
        const system = messages.filter(m => m.role === 'system').map(m => String(m.content)).join('\n');
        if (!system.includes(contract.processingField.description) || !messages.some(m => m.role === 'user' && String(m.content).includes(sample.document))) fail('prompt-policy-or-document');
        if (sample.policy === 'explicit-currency' ? system.includes('(default currency ') : !system.includes(`(default currency ${contract.processingField.currency},`)) fail('prompt-default-policy');
      }
      if (c.responseBase64 !== undefined) {
        const bytes = Buffer.from(c.responseBase64, 'base64');
        if (bytes.length > currencyEvidenceLimits.responseBytes || bytes.toString('base64') !== c.responseBase64 || hash(bytes) !== c.responseSha256) fail('response-bytes-or-digest');
        if (c.responseComplete) {
          try { const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); if (object(data)) response = data; } catch { /* preserved invalid response stays unmeasured */ }
        }
      } else if (c.responseComplete || c.responseSha256) fail('missing-response-source');
      if (c.status !== undefined && (c.status < 200 || c.status >= 300) && !r.budget.stopped) fail('http-error-not-stopped');
      if (a.status !== undefined && a.status !== c.status) fail('response-status-binding');
      if (a.status !== undefined && a.status >= 200 && a.status < 300 && !isDeepStrictEqual(a.usage, response?.usage)) fail('usage-source-binding');
      const usage = object(a.usage) ? a.usage : {};
      const sourceUsage = response && object(response.usage) ? response.usage : {};
      const sourceUsageValid = Number.isSafeInteger(sourceUsage.prompt_tokens) && Number(sourceUsage.prompt_tokens) >= 0 && Number(sourceUsage.prompt_tokens) <= a.inputBound &&
        Number.isSafeInteger(sourceUsage.completion_tokens) && Number(sourceUsage.completion_tokens) >= 0 && Number(sourceUsage.completion_tokens) <= a.outputBound && reportedTotalConsistent(sourceUsage);
      let answerRecoverable = false;
      try {
        const choices = response?.choices;
        const choice = Array.isArray(choices) && choices.length === 1 ? choices[0] : undefined;
        if (!object(choice) || choice.finish_reason !== 'stop' || !object(choice.message) || typeof choice.message.content !== 'string') throw new Error('Incomplete answer');
        const answer = extractJsonObject(choice.message.content);
        const stages = project(normalizeSuggestion(answer).custom_fields, contract.field, contract.configuredCurrency);
        replay = { stages, evaluation: scoreCurrencyAnswer(answer, stages, sample.expected) }; answerRecoverable = true;
      } catch { /* preserved answer failure mandates a shared stop */ }
      mandatoryStop ||= !answerRecoverable || c.refusedSecret === true || !c.responseComplete || c.status === undefined || c.status < 200 || c.status >= 300 || !response || response.model !== currencyModel || !sourceUsageValid;
      if (c.responseComplete && c.status !== undefined && c.status >= 200 && c.status < 300 && response && sourceUsageValid && (a.status !== c.status || !isDeepStrictEqual(a.usage, response.usage))) fail('missing-success-source-metadata');
      if (a.usage !== undefined && (a.status === undefined || a.status < 200 || a.status >= 300)) fail('usage-without-success-source');
      const validUsage = Number.isSafeInteger(usage.prompt_tokens) && Number(usage.prompt_tokens) >= 0 && Number(usage.prompt_tokens) <= a.inputBound &&
        Number.isSafeInteger(usage.completion_tokens) && Number(usage.completion_tokens) >= 0 && Number(usage.completion_tokens) <= a.outputBound;
      if (validUsage && reportedTotalConsistent(a.usage)) { usageAttempts++; inputTokens += Number(usage.prompt_tokens); outputTokens += Number(usage.completion_tokens); }
      if (response && !reportedTotalConsistent(response.usage) && (r.status === 'measured' || !r.budget.stopped || a.usage !== undefined)) fail('contradictory-total-not-stopped');
      if (r.status === 'measured' && (!reportedTotalConsistent(a.usage) || !c.responseComplete || !response || response.model !== currencyModel || !validUsage || a.status === undefined || a.status < 200 || a.status >= 300)) fail('unreconciled-measured-source');
    }
    reserved += localReservation;
    if (Math.abs(localReservation - r.budget.reservedDollars) > 1e-10 || (r.status === 'budget-or-contract-stop') !== r.budget.stopped) fail('reservation-or-stop');
    if (mandatoryStop && (!r.budget.stopped || r.status !== 'budget-or-contract-stop')) fail('mandatory-source-stop-not-recorded');
    stopped ||= r.budget.stopped || mandatoryStop;
    if (r.status === 'measured') {
      if (r.attempts.length !== 1) fail('missing-measured-attempt');
      if (!replay) { fail('cannot-reproduce-answer'); rows.push({ id: sample.id, expected: sample.expected, outcome: 'unmeasured' }); }
      else {
        const { stages, evaluation } = replay;
        if (!isDeepStrictEqual(stages, { analyzerSuggestions: r.analyzerSuggestions, sharedNormalized: r.sharedNormalized, applicationConverted: r.applicationConverted }) ||
            evaluation.outcome !== r.outcome || evaluation.sourceShapeValid !== r.sourceShapeValid) fail('source-stage-or-score');
        rows.push({ id: sample.id, expected: sample.expected, ...stages, ...evaluation });
      }
    } else {
      if (r.outcome !== 'unmeasured' || r.sourceShapeValid !== undefined || r.analyzerSuggestions.length || r.sharedNormalized.length || r.applicationConverted.length) fail('unmeasured-stage-or-score');
      rows.push({ id: sample.id, expected: sample.expected, outcome: 'unmeasured' });
    }
  }
  if (attempts > 8 || reserved > 0.05 + 1e-10 || attempts !== report.budget.attempts || Math.abs(reserved - report.budget.reservedDollars) > 1e-10 || stopped !== report.budget.stopped) errors.push('global-budget-binding');
  const positive = rows.filter(r => r.expected !== null), negative = rows.filter(r => r.expected === null);
  const count = (rs: Record<string, unknown>[], outcome: string) => rs.filter(r => r.outcome === outcome).length;
  return { integrity: errors.length ? 'invalid' as const : 'valid' as const, errors, sourceSha: source.sha, fixtureSha256: hash(source.fixture),
    rows, summary: { positive: { total: positive.length, correct: count(positive, 'correct-value') }, negative: { total: negative.length, correctOmissions: count(negative, 'correct-omission') } },
    totals: { attempts, reservedDollars: reserved, reportedInputTokens: inputTokens, reportedOutputTokens: outputTokens, usageAttempts }, complete: index.size === 8,
    samplePass: !errors.length && !report.cleanupFailed && rows.every(r => r.outcome === 'correct-value' || r.outcome === 'correct-omission'), qualification: report.qualification };
}
