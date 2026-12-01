/** Offline only; explicit reviewed source, bounded regular file, no automatic fetch. */
import { openSync, fstatSync, readSync, closeSync, constants, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { auditLiveCurrency } from '../test/helpers/currencyLiveAudit.ts';
import { currencyEvidenceLimits } from '../test/helpers/currencyProtocol.ts';
const maxBytes = currencyEvidenceLimits.reportBytes;
try {
  const [path, flag, sha, emit, ...extra] = process.argv.slice(2);
  if (!path || flag !== '--source-sha' || !/^[a-f0-9]{40}$/.test(sha ?? '') || (emit !== undefined && emit !== '--emit-source') || extra.length) throw Error('arguments');
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  let raw;
  try {
    const info = fstatSync(fd); if (!info.isFile() || info.size > maxBytes) throw Error('file');
    const bytes = Buffer.alloc(maxBytes + 1); let length = 0;
    while (length < bytes.length) { const n = readSync(fd, bytes, length, bytes.length - length, null); if (!n) break; length += n; }
    if (length > maxBytes) throw Error('limit'); raw = bytes.subarray(0, length);
  } finally { closeSync(fd); }
  const root = fileURLToPath(new URL('../', import.meta.url));
  const source = p => execFileSync('git', ['-C', root, 'show', `${sha}:${p}`], { encoding: 'utf8', maxBuffer: maxBytes,
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' } });
  // Refuse rather than audit with parser/grader code different from the reviewed
  // source. To replay later, check out that source (or use its pinned auditor).
  for (const p of ['scripts/audit-currency-live.mjs','test/helpers/currencyProtocol.ts','test/helpers/currencyLiveAudit.ts','test/helpers/currencySourceProjection.ts',
    'src/server/ai/json.ts','src/server/processing/suggestion.ts','src/server/processing/dates.ts','src/shared/api.ts']) {
    if (source(p) !== readFileSync(new URL('../' + p, import.meta.url), 'utf8')) throw Error('source-code-mismatch');
  }
  const input = JSON.parse(raw);
  const result = auditLiveCurrency(input, { sha, fixture: source('test/processing/currency-contract-v2.fixture.json'),
    normalizer: source('src/server/learning/legacy/customFieldUpdates.cjs'), applier: source('src/server/processing/applier.ts') });
  console.log(JSON.stringify({ reportSha256: createHash('sha256').update(raw).digest('hex'), ...result,
    ...(emit === '--emit-source' && result.integrity === 'valid' ? { sourceReportBase64Chunks: raw.toString('base64').match(/.{1,4096}/g) ?? [] } : {}) }, null, 2));
  process.exitCode = result.integrity === 'invalid' ? 2 : result.samplePass ? 0 : 1;
} catch {
  console.error('Audit refused: invalid/bounded regular JSON or reviewed source unavailable/mismatching; no network fetch performed.'); process.exitCode = 2;
}
