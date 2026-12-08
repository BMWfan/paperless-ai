import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { auditAmountReport, confirmationContract } from './helpers/amountReportAudit.js';

const sha = 'a'.repeat(40);
const pair = JSON.parse(readFileSync(new URL('./processing/amount-scope.fixture.json', import.meta.url), 'utf8'));
const frozen = JSON.parse(readFileSync(new URL('./processing/amount-confirmation.fixture.json', import.meta.url), 'utf8'));
const contract = confirmationContract(sha, pair, frozen);
function fixture() {
  return { sha, protocol: 'amount-scope-confirmation-v1', model: 'gpt-5.4-mini-2026-03-17', document: pair.document,
    rows: contract.cases.map(c => ({ ...c, actual: c.expected as unknown, status: 'match',
      attempts: [{ model: 'gpt-5.4-mini-2026-03-17', inputBound: 2000, outputBound: 300,
        requestSha256: 'b'.repeat(64), durationMs: 1, status: 200, usage: { prompt_tokens: 100, completion_tokens: 20 } }],
      budget: { reservedDollars: 0.00285, stopped: false } })) };
}
describe('Offline confirmation report audit', () => {
  it('recomputes the eight-case sample without mutation or network calls', () => {
    const input = fixture(), before = JSON.stringify(input);
    const result = auditAmountReport(input, contract);
    expect(result).toMatchObject({ integrity: 'valid', complete: true, samplePass: true,
      summary: { positive: { total: 4, correct: 4 }, negative: { total: 4, correctOmissions: 4 } }, usageCoverage: '8/8' });
    expect(result.qualification).toContain('UNQUALIFIED');
    expect(result.contractSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(input)).toBe(before);
  });
  it('counts real mismatches separately from correct absences', () => {
    const input = fixture();
    input.rows[0].actual = 'EUR210.00'; input.rows[0].status = 'mismatch';
    input.rows[1].actual = null; input.rows[1].status = 'mismatch';
    input.rows[2].actual = 'EUR391.20'; input.rows[2].status = 'mismatch';
    const result = auditAmountReport(input, contract);
    expect(result).toMatchObject({ integrity: 'valid', samplePass: false,
      summary: { positive: { correct: 2, wrong: 1, missing: 1 }, negative: { correctOmissions: 3, wrong: 1 } } });
    expect(result.rows[0].outcome).toBe('wrong-value');
  });
  it('keeps missing cases and budget stops unmeasured, never correct omissions', () => {
    const input = fixture(); input.rows.pop();
    input.rows[2].status = 'budget-or-contract-stop'; input.rows[2].budget.stopped = true;
    input.rows[2].actual = undefined; input.rows[2].attempts[0].status = 429;
    const result = auditAmountReport(input, contract);
    expect(result).toMatchObject({ integrity: 'valid', complete: false, samplePass: false,
      summary: { negative: { correctOmissions: 2, unmeasured: 2 } } });
    expect(result.rows[7].outcome).toBe('missing-case');
  });
  it('retains missing usage as unknown rather than inferring tokens from reservations', () => {
    const input = fixture(); input.rows[0].status = 'unmeasured:TypeError';
    delete (input.rows[0].attempts[0] as { usage?: unknown }).usage;
    delete (input.rows[0].attempts[0] as { status?: unknown }).status;
    const result = auditAmountReport(input, contract);
    expect(result).toMatchObject({ integrity: 'valid', usageCoverage: '7/8', totals: { reportedInputTokens: 700, reportedOutputTokens: 140 } });
    expect(result.summary.positive.unmeasured).toBe(1);
  });
  it('treats a normalization failure and multiple proposals as wrong, not absent', () => {
    const input = fixture(); input.rows[0].actual = undefined; input.rows[0].status = 'mismatch';
    input.rows[2].actual = [{ field_name: 'Amount', value: 'EUR1.00' }, { field_name: 'Amount', value: 'EUR2.00' }]; input.rows[2].status = 'mismatch';
    const result = auditAmountReport(JSON.parse(JSON.stringify(input)), contract);
    expect(result.integrity).toBe('valid'); expect(result.rows[0].outcome).toBe('invalid-value');
    expect(result.rows[2].outcome).toBe('multiple-proposals'); expect(result.summary.negative.wrong).toBe(1);
  });
  it.each(['expected', 'document', 'description'] as const)('rejects changed ground truth/context: %s', key => {
    const input = fixture(); input.rows[0][key] = 'tampered';
    expect(auditAmountReport(input, contract).errors).toContain(input.rows[0].id + ':frozen-case-mismatch');
  });
  it('rejects duplicates, unknown cases, source/model/protocol drift and a false success status', () => {
    const input = fixture(); input.sha = 'c'.repeat(40); input.model = 'other'; input.protocol = 'v2';
    input.rows[1] = structuredClone(input.rows[0]); input.rows[3].id = 'unknown'; input.rows[0].actual = 'EUR1.00';
    const result = auditAmountReport(input, contract);
    expect(result.integrity).toBe('invalid'); expect(result.samplePass).toBe(false);
    for (const error of ['source-sha-mismatch', 'model-snapshot-mismatch', 'unsupported-protocol', 'unknown-case', 'duplicate-case:' + input.rows[0].id,
      input.rows[0].id + ':status-score-mismatch']) expect(result.errors).toContain(error);
  });
  it('rejects changed reservations, retries, invalid usage and non-finite timings', () => {
    const input = fixture(); input.rows[0].budget.reservedDollars = 0;
    input.rows[1].attempts.push(structuredClone(input.rows[1].attempts[0]));
    input.rows[2].attempts[0].usage.prompt_tokens = -1;
    input.rows[3].attempts[0].durationMs = Infinity;
    const result = auditAmountReport(input, contract);
    expect(result.integrity).toBe('invalid');
    expect(result.errors).toContain(input.rows[0].id + ':inconsistent-reservation-or-stop');
    expect(result.errors).toContain(input.rows[1].id + ':invalid-attempt-count');
    expect(result.errors).toContain(input.rows[2].id + ':unreconciled-measured-attempt');
    expect(result.errors).toContain(input.rows[3].id + ':invalid-attempt');
  });
  it('refuses a malformed frozen fixture instead of silently weakening the eight-case contract', () => {
    expect(() => confirmationContract(sha, pair, frozen.slice(1))).toThrow();
    expect(() => confirmationContract('../unsafe', pair, frozen)).toThrow();
    expect(() => confirmationContract(sha, pair, [...frozen.slice(0, 7), frozen[0]])).toThrow();
  });
  it('audits via the real CLI using Git fixtures and leaves the input bytes untouched', () => {
    const dir = mkdtempSync(join(tmpdir(), 'amount-audit-'));
    try {
      const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const input = fixture(); input.sha = source;
      const file = join(dir, 'report.json'), before = JSON.stringify(input);
      writeFileSync(file, before);
      const run = () => spawnSync(process.execPath, ['--import', 'tsx', 'scripts/audit-amount-report.mjs', file, '--source-sha', source], { encoding: 'utf8' });
      const result = run(); expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ sourceSha: source, integrity: 'valid', samplePass: true });
      expect(readFileSync(file, 'utf8')).toBe(before);
      input.rows.pop(); writeFileSync(file, JSON.stringify(input));
      expect(run().status).toBe(1);
      input.rows[0].expected = 'EUR1.00'; writeFileSync(file, JSON.stringify(input));
      expect(run().status).toBe(2);
      writeFileSync(file, '{not-json secret-fixture-marker');
      const invalid = run(); expect(invalid.status).toBe(2);
      expect(invalid.stderr).not.toContain('secret-fixture-marker');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('accepts an exact-limit regular report and refuses one byte over the limit without changing it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'amount-audit-limit-'));
    try {
      const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const input = fixture(); input.sha = source;
      const json = Buffer.from(JSON.stringify(input));
      const padded = Buffer.concat([json, Buffer.alloc(1_048_576 - json.length, 32)]);
      const file = join(dir, 'report.json'); writeFileSync(file, padded);
      const run = () => spawnSync(process.execPath, ['--import', 'tsx', 'scripts/audit-amount-report.mjs', file, '--source-sha', source], { encoding: 'utf8', timeout: 5000 });
      expect(run().status).toBe(0); expect(readFileSync(file)).toEqual(padded);
      const oversized = Buffer.concat([padded, Buffer.from(' ')]); writeFileSync(file, oversized);
      const result = run(); expect(result.status).toBe(2); expect(result.stdout).toBe('');
      expect(readFileSync(file)).toEqual(oversized);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.skipIf(process.platform === 'win32')('refuses a FIFO with no writer instead of blocking on open/read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'amount-audit-pipe-'));
    try {
      const pipe = join(dir, 'report-pipe'); execFileSync('mkfifo', [pipe]);
      const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/audit-amount-report.mjs', pipe, '--source-sha', sha], { encoding: 'utf8', timeout: 5000 });
      expect(result.error).toBeUndefined(); expect(result.signal).toBeNull();
      expect(result.status).toBe(2); expect(result.stdout).toBe('');
      expect(result.stderr).toContain('Audit refused');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('refuses missing promised Git blobs without lazy fetching from even a local remote', () => {
    const dir = mkdtempSync(join(tmpdir(), 'amount-audit-promisor-'));
    const seed = join(dir, 'seed'), clone = join(dir, 'clone');
    const env = { ...process.env, GIT_ALLOW_PROTOCOL: 'file', GIT_NO_LAZY_FETCH: '0' };
    const git = (args: string[], cwd = seed) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      mkdirSync(join(seed, 'test', 'processing'), { recursive: true });
      git(['init', '--quiet', '--object-format=sha1']);
      git(['config', 'uploadpack.allowFilter', 'true']);
      for (const name of ['amount-scope.fixture.json', 'amount-confirmation.fixture.json']) {
        writeFileSync(join(seed, 'test', 'processing', name), readFileSync(new URL(`./processing/${name}`, import.meta.url)));
      }
      git(['add', '.']);
      git(['-c', 'user.name=Audit fixture', '-c', 'user.email=audit@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Synthetic fixtures']);
      const source = git(['rev-parse', 'HEAD']).trim();
      git(['clone', '--quiet', '--filter=blob:none', '--no-checkout', pathToFileURL(seed).href, clone]);
      const missing = () => git(['rev-list', '--objects', '--all', '--missing=print'], clone).split('\n').filter(line => line.startsWith('?')).sort();
      const before = missing(); expect(before.length).toBeGreaterThan(0);
      mkdirSync(join(clone, 'scripts'), { recursive: true }); mkdirSync(join(clone, 'test', 'helpers'), { recursive: true });
      writeFileSync(join(clone, 'package.json'), '{"type":"module"}');
      writeFileSync(join(clone, 'scripts', 'audit-amount-report.mjs'), readFileSync(new URL('../scripts/audit-amount-report.mjs', import.meta.url)));
      writeFileSync(join(clone, 'test', 'helpers', 'amountReportAudit.ts'), readFileSync(new URL('./helpers/amountReportAudit.ts', import.meta.url)));
      const input = fixture(); input.sha = source;
      const report = join(dir, 'report.json'), trace = join(dir, 'git-trace'); writeFileSync(report, JSON.stringify(input));
      const result = spawnSync(process.execPath, ['--import', 'tsx', join(clone, 'scripts', 'audit-amount-report.mjs'), report, '--source-sha', source], { encoding: 'utf8', env: { ...env, GIT_TRACE: trace }, timeout: 10_000 });
      expect(result.error).toBeUndefined(); expect(result.status).toBe(2); expect(result.stdout).toBe('');
      expect(readFileSync(trace, 'utf8')).not.toMatch(/(?:run_command:|built-in:).*\bfetch\b/);
      expect(missing()).toEqual(before);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

});

it('separates GPT41 protocol/pricing from legacy and rejects a tampered output cap', () => {
  const input = fixture();
  input.model = 'gpt-4.1-mini-2025-04-14'; input.protocol = 'amount-scope-confirmation-gpt41-v1';
  for (const row of input.rows) {
    row.attempts[0].model = input.model;
    row.attempts[0].outputBound = 1000;
    row.budget.reservedDollars = 0.0024;
  }
  const selected = confirmationContract(sha, pair, frozen, 'gpt41');
  expect(auditAmountReport(input, selected)).toMatchObject({ integrity: 'valid', samplePass: true });
  expect(auditAmountReport(input, contract).integrity).toBe('invalid');
  input.rows[0].attempts[0].outputBound = 1001;
  expect(auditAmountReport(input, selected).integrity).toBe('invalid');
});

it('emits a hash-verifiable synthetic GPT41 source report only after the explicit audit selection', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gpt41-archive-'));
  try {
    const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const input = fixture(); input.sha = source;
    input.model = 'gpt-4.1-mini-2025-04-14'; input.protocol = 'amount-scope-confirmation-gpt41-v1';
    for (const row of input.rows) {
      row.attempts[0].model = input.model;
      row.budget.reservedDollars = 0.00128;
    }
    const path = join(dir, 'report.json');
    const raw = JSON.stringify(input, null, 2) + '\n'; writeFileSync(path, raw);
    const args = ['--import', 'tsx', 'scripts/audit-amount-report.mjs', path, '--source-sha', source];
    expect(spawnSync(process.execPath, args, { encoding: 'utf8' }).status).toBe(2);
    const run = spawnSync(process.execPath, [...args, '--gpt41'], { encoding: 'utf8' });
    expect(run.status).toBe(0);
    const output = JSON.parse(run.stdout);
    expect(JSON.stringify(output.sourceReport, null, 2) + '\n').toBe(raw);
    expect(output.reportSha256).toMatch(/^[a-f0-9]{64}$/);
    input.rows[0].expected = 'EUR1.00'; writeFileSync(path, JSON.stringify(input));
    const invalid = spawnSync(process.execPath, [...args, '--gpt41'], { encoding: 'utf8' });
    expect(invalid.status).toBe(2); expect(JSON.parse(invalid.stdout)).not.toHaveProperty('sourceReport');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
