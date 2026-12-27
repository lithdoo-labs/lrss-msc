// Run after the default build and build:pianus. Read only the installed payloads and their audits.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {assertInstallationBudget} from '../../../../world-travel/scripts/pwa/assert-installation-budget.mjs';
import {projectRoot,sha256} from '../../../scripts/content.mjs';

const variants=[['dist',null],['.work/pianus/right','8510000'],['.work/pianus/left','8520000']];
const paths=new Map(), comparison=[];
for (const [folder,expected] of variants) {
  const file=resolve(projectRoot,folder,'installation-bundle.json');
  const buf=await readFile(file);
  const pkg=JSON.parse(buf);
  const report=JSON.parse(await readFile(resolve(projectRoot,folder,'build-report.json')));
  const budget=assertInstallationBudget(pkg);
  for (const key of Object.keys(budget)) assert.equal(budget[key],report[key]);
  const {nonAudioBytes,audioBytes,temporaryWarningMiB}=report.installationSize;
  assert.equal(nonAudioBytes+audioBytes,budget.conservativeInstallationBytes);
  const sizes=[pkg.gameEntryText,pkg.launchManifestText,...pkg.executables.map(e=>e.source)]
    .map(s=>Buffer.byteLength(s));
  const check=(name,body)=>{
    const digest=sha256(body);
    if (!expected) paths.set(name,digest);
    else assert.equal(digest,paths.get(name),folder+' changed '+name);
  };
  for (const e of pkg.executables) check(e.logicalModule,e.source);
  const fields=new Map();
  for (const e of pkg.content) {
    sizes.push(Buffer.byteLength(e.body,'base64'));
    if (e.namespace!=='struct.BossBattleField') continue;
    const bytes=Buffer.from(e.body,'base64');
    const field=JSON.parse(bytes);
    fields.set(field.mapId,field);
    if (field.mapId!=='230040420') check(e.key,bytes);
  }
  assert.deepEqual([...fields.keys()].sort(),['200090010','220080001','230040420','280030000','910000000']);
  const {boss}=fields.get('230040420');
  assert.deepEqual(Object.keys(boss?.templates??{}).sort(),expected?[expected,'8510100'].sort():['8510000','8510100','8520000']);
  const groups=report.skillAudit.residency.filter(r=>r.map==='230040420');
  assert.equal(groups.length,6);
  if (expected) {
    assert.deepEqual(boss.event.sequence,[expected]);
    assert.equal(boss.event.side,folder.split('/').at(-1));
    for (const r of groups) assert.deepEqual([r.singles.length,r.pairs.length],[7,28]);
  } else {
    assert.deepEqual(boss.event.sequence,['8510000','8520000']);
    assert.equal(boss.event.parallel,true);
    for (const r of groups) assert.equal(r.parallel.combinations,784);
  }
  comparison.push({folder,sha256:sha256(buf),fileBytes:buf.length,...budget,maxObject:Math.max(...sizes),
    nonAudioBytes,audioBytes,margin:temporaryWarningMiB*1024**2-nonAudioBytes,
    mobBytes:report.installationSize.mobImageBytesByMap['230040420']??0});
}
console.log(JSON.stringify({common:Object.fromEntries(paths),comparison},null,2));
