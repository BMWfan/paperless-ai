import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { measureLiveCurrency } from './helpers/currencyLiveMeasurement.js';
import { endpoint } from './helpers/modelRegressionBudget.js';

it('replays the bounded CLI using only pinned offline modules, recovers source bytes and refuses FIFO/oversize/source drift', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'currency-v2-cli-'));
  try {
    const files = ['scripts/audit-currency-live.mjs','test/helpers/currencyLiveAudit.ts','test/helpers/currencyProtocol.ts','test/helpers/currencySourceProjection.ts',
      'src/server/ai/json.ts','src/server/processing/suggestion.ts','src/server/processing/dates.ts','src/shared/api.ts',
      'test/processing/currency-contract-v2.fixture.json','src/server/learning/legacy/customFieldUpdates.cjs','src/server/processing/applier.ts'];
    // No provider/analyzer/harness files are present in this isolated CLI checkout.
    for (const p of files) { mkdirSync(join(dir,p,'..'), { recursive: true }); writeFileSync(join(dir,p),readFileSync(new URL('../'+p,import.meta.url))); }
    writeFileSync(join(dir,'package.json'),'{"type":"module"}');
    symlinkSync(new URL('../node_modules',import.meta.url),join(dir,'node_modules'),'dir');
    const git = (...args: string[]) => execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']});
    git('init','--quiet'); git('add','.');
    git('-c','user.name=Synthetic audit','-c','user.email=audit@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','Offline pinned fixture');
    const sha = git('rev-parse','HEAD').trim();
    const local=globalThis.fetch; let calls=0;
    const values=['63.28','12.50','CHF12.50','EUR63.28',null,null,null,null];
    const report=await measureLiveCurrency(sha,'synthetic-only-cli-key',async(input,init)=>{
      if(String(input)!==endpoint)return local(input,init);
      const body=JSON.parse(String(init?.body)), value=values[calls++];
      return Response.json({model:body.model,choices:[{message:{content:JSON.stringify({custom_fields:value===null?[]:[{field_name:'Amount',value}]})},finish_reason:'stop'}],usage:{prompt_tokens:200,completion_tokens:20}});
    });
    expect(calls).toBe(8);
    const path=join(dir,'report.json'),raw=JSON.stringify(report,null,2)+'\n';writeFileSync(path,raw);
    const run=(file=path,source=sha)=>spawnSync(process.execPath,['--import','tsx',join(dir,'scripts/audit-currency-live.mjs'),file,'--source-sha',source,'--emit-source'],{cwd:dir,encoding:'utf8',timeout:15000});
    const result=run(); expect(result.status,result.stderr).toBe(0);
    const audit=JSON.parse(result.stdout);
    expect(audit.integrity).toBe('valid');expect(audit.samplePass).toBe(true);
    expect(audit.sourceReportBase64Chunks.every((c: string) => c.length <= 4096)).toBe(true);
    expect(Buffer.from(audit.sourceReportBase64Chunks.join(''),'base64').toString('utf8')).toBe(raw);
    expect(audit.reportSha256).toBe(createHash('sha256').update(raw).digest('hex'));
    const failed = await measureLiveCurrency(sha,'synthetic-only-cli-key',async(input,init)=>{
      if(String(input)!==endpoint)return local(input,init);
      const body=JSON.parse(String(init?.body));
      const choice={message:{content:'{"custom_fields":[{"field_name":"Amount","value":"EUR63.28"}]}'},finish_reason:'stop'};
      return Response.json({model:body.model,choices:[choice,choice],usage:{prompt_tokens:200,completion_tokens:20,total_tokens:220}});
    });
    const failedRaw=JSON.stringify(failed,null,2)+'\n';writeFileSync(path,failedRaw);
    const partial=run();expect(partial.status,partial.stderr).toBe(1);
    const partialAudit=JSON.parse(partial.stdout);expect(partialAudit.integrity).toBe('valid');
    expect(Buffer.from(partialAudit.sourceReportBase64Chunks.join(''),'base64').toString('utf8')).toBe(failedRaw);
    writeFileSync(path,raw);
    report.rows[0].applicationConverted=['EUR999.00'];writeFileSync(path,JSON.stringify(report));
    const invalid=run();expect(invalid.status).toBe(2);expect(JSON.parse(invalid.stdout)).not.toHaveProperty('sourceReportBase64Chunks');
    writeFileSync(path,raw);report.rows[0].applicationConverted=['EUR63.28'];
    report.rows[0].outcome='wrong-value';writeFileSync(path,JSON.stringify(report));
    expect(run().status).toBe(2);
    writeFileSync(path,Buffer.alloc(2_097_153,32));expect(run().status).toBe(2);
    expect(run().stdout).toBe('');
    if(process.platform!=='win32'){
      const pipe=join(dir,'fifo');execFileSync('mkfifo',[pipe]);
      const fifo=run(pipe);expect(fifo.error).toBeUndefined();expect(fifo.status).toBe(2);
    }
    writeFileSync(path,raw);expect(run(path,'b'.repeat(40)).status).toBe(2);
    writeFileSync(join(dir,'src/server/processing/suggestion.ts'),readFileSync(new URL('../src/server/processing/suggestion.ts',import.meta.url),'utf8')+'\n// drift\n');
    const drift=run();expect(drift.status).toBe(2);expect(drift.stdout).toBe('');
  } finally { rmSync(dir,{recursive:true,force:true}); }
},60000);
