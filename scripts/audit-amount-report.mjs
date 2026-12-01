/** Local-only entry point. Run with Node22 --import tsx; never calls a provider. */
import { openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { auditAmountReport, confirmationContract } from '../test/helpers/amountReportAudit.ts';

const MAX_REPORT_BYTES = 1_048_576;
function readReport(path) {
  // Nonblocking open prevents a raced-in FIFO from blocking before fstat.
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > MAX_REPORT_BYTES) throw new Error('Expected a regular report of at most 1 MiB');
    // Never materialize the whole file: it may grow after fstat.
    const bytes = Buffer.alloc(MAX_REPORT_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(fd, bytes, length, bytes.length - length, null);
      if (count === 0) break;
      length += count;
    }
    if (length > MAX_REPORT_BYTES) throw new Error('Report exceeds 1 MiB');
    return bytes.subarray(0, length);
  } finally { closeSync(fd); }
}


try {
  const [path, flag, sha, profileFlag, ...extra] = process.argv.slice(2);
  if (!path || flag !== '--source-sha' || !/^[a-f0-9]{40}$/.test(sha ?? '') || (profileFlag !== undefined && profileFlag !== '--gpt41') || extra.length) throw new Error('Usage: node --import tsx scripts/audit-amount-report.mjs report.json --source-sha <reviewed-40-char-SHA>');
  const raw = readReport(path);
  const root = fileURLToPath(new URL('../', import.meta.url));
  const fixture = name => execFileSync('git', ['-C', root, 'show', `${sha}:test/processing/${name}`], { encoding: 'utf8', maxBuffer: 1_048_576, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' } });
  const pair = fixture('amount-scope.fixture.json'), confirmation = fixture('amount-confirmation.fixture.json');
  const contract = confirmationContract(sha, JSON.parse(pair), JSON.parse(confirmation), profileFlag === '--gpt41' ? 'gpt41' : undefined);
  const result = auditAmountReport(JSON.parse(raw), contract);
  const hash = data => createHash('sha256').update(data).digest('hex');
  console.log(JSON.stringify({ reportSha256: hash(raw), fixtureBlobHashes: { pair: hash(pair), confirmation: hash(confirmation) }, ...result, ...(profileFlag === '--gpt41' && result.integrity === 'valid' ? { sourceReport: JSON.parse(raw) } : {}) }, null, 2));
  process.exitCode = result.integrity === 'invalid' ? 2 : result.samplePass ? 0 : 1;
} catch {
  // Do not echo untrusted report contents, paths or accidental credentials.
  console.error('Audit refused: invalid arguments/JSON, nonregular/oversized report, or source fixtures unavailable. Use report.json --source-sha <reviewed-40-char-SHA>; no network fetch is performed.');
  process.exitCode = 2;
}
