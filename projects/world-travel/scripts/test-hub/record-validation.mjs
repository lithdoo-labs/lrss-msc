import {readInstalledBundle, installedBundleDigest} from '../../../../tools/pwa/offline-release.mjs';
/** Record final source, package, regression and actual keyboard evidence for the hub. */
import assert from 'node:assert/strict';
import {readFile,writeFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {changedGameContentPaths,readHeadGameFile} from './git-content-paths.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),json=async p=>JSON.parse(await readFile(p,'utf8'));
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:8*1024*1024}).trim();
const installation=await json('.work/test-hub/installation.json'),cost=await json('.work/test-hub/costs.json'),pwa=await json('.work/test-hub/pwa/run.json');
assert.equal(installedBundleDigest(await readInstalledBundle('dist/staging/adventure-island')).sha256,installation.sha256);
for(const p of [cost,pwa]){assert.equal(p.sha256,installation.sha256);assert.equal(p.bundleId,installation.bundleId);}
assert.equal(cost.maps.length,123);assert.equal(cost.pairs.length,7626);assert.deepEqual(cost.issues,[]);
assert.equal(pwa.status,'passed');assert.equal(pwa.steps.length,7);assert.ok(pwa.steps.every(s=>s.status==='passed'));assert.deepEqual(pwa.errors,[]);
const tests=[];for(const [path,passed,skipped,note] of [
 ['.work/test-hub/regressions.tap',47,0,'NPC contracts/registration and legacy Portal regression'],
 ['.work/test-hub/final-tests.tap',27,0,'8 new content/lookup/pixel checks plus contracts/registration and 8 actual-browser cases'],
 ['.work/test-hub/runtime-tests-final.tap',88,1,'Formal main loop, M86 skills, M87 NPC; one pre-existing isolated handoff fixture absent'],
]){
 const bytes=await readFile(path),text=bytes.toString();assert.match(text,new RegExp('# pass '+passed+'\r?\n'));assert.match(text,/# fail 0\r?\n/);
 assert.match(text,new RegExp('# skipped '+skipped+'\r?\n'));tests.push({path,sha256:sha(bytes),passed,failed:0,skipped,note});
}
assert.equal(git('-C','../../frameworks/loom-realm','rev-parse','HEAD'),'069ae58ec8ce11bbbc15a10ad9919d8c0d395d59');assert.equal(git('-C','../../frameworks/loom-realm','status','--porcelain'),'');
assert.equal(git('diff','--relative','--name-only','--','design/references/M8.7*'),'','historical M87 records changed');
const prior={};for(const name of ['M8.7-FINAL-ACCEPTANCE.json','M8.7-DR07-PUBLICATION-COSTS-VERIFICATION.json']){
 const path='design/references/'+name;prior[path]=sha(await readFile(path));}
for(const path of changedGameContentPaths(process.cwd())){
 assert.ok(path.startsWith('content/[FSDB]adventure/[group]map.ObjFrame/'),'unexpected rewrite of existing source '+path);
 const previous=readHeadGameFile(process.cwd(),path).toString('utf8');
 const old=previous.split('\n').filter(Boolean).map(JSON.parse),current=(await readFile(path,'utf8')).split('\n').filter(Boolean).map(JSON.parse);
 assert.deepEqual(current.slice(0,old.length),old,'existing rows changed '+path);
}
const admission=await json('content/test-hub/admission.json');
for(const [file,key] of [['free-market-source.json','sourceSha256'],['free-market-plan.json','npcPlanSha256'],['free-market-mob-plan.json','mobPlanSha256'],
 ['free-market-field.json','fieldSha256'],['back-layout.json','backLayoutSha256'],['routes.json','routesSha256']])assert.equal(sha(await readFile('content/test-hub/'+file)),admission[key]);
const output='design/references/FREE-MARKET-TEST-HUB-VERIFICATION.json';
const changed=new Set([...git('ls-files','--modified','-z').split('\0'),...git('ls-files','--others','--exclude-standard','-z').split('\0')].filter(p=>p&&p!==output));
const sourceHashes={};for(const path of [...changed].sort()){try{if((await stat(path)).isFile())sourceHashes[path]=sha(await readFile(path));}catch(e){if(e.code!=='ENOENT')throw e;sourceHashes[path]={deleted:true};}}
const artifacts={};for(const path of ['.work/test-hub/installation.json','.work/test-hub/costs.json','.work/test-hub/pwa/run.json',
 ...['startup','200000000','211000100','230000000','return-in01','return-in02','return-in03','removed-exit'].map(n=>'.work/test-hub/pwa/'+n+'.png')]){
 const b=await readFile(path);artifacts[path]={bytes:b.length,sha256:sha(b)};}
const report={schemaVersion:1,date:'2026-12-11',status:'COMPLETE',branch:git('branch','--show-current'),implementationBase:git('rev-parse','HEAD'),
 submoduleHead:'069ae58ec8ce11bbbc15a10ad9919d8c0d395d59',deployed:false,npcInteraction:false,installation,
 source:admission,routes:await json('content/test-hub/routes.json'),priorEvidence:prior,sourceHashes,artifacts,tests,
 budget:{maps:123,pairs:7626,issues:[],peakScene:cost.peakScene,peakNpc:cost.peakNpc,skillAccounting:cost.skillAccounting,canvas:cost.canvas},
 pwa:{fixture:pwa.fixture,browser:pwa.browser,steps:pwa.steps.map(s=>({name:s.name,status:s.status})),errors:[]},
 coverage:['Actual initial hub and canonical non-initial village lookup','Three exact bidirectional links; Aquarium market00 preserved',
 'Old exit logical/pv/three associated decoration objects removed; real Up stays on hub','11 source NPCs, 10 new templates, fifth TV; no empty name strip',
 'All new stand PNG bytes/dimensions/RGBA verified; original oversized Back reconstructed without loss',
 'Original map source and global Canvas/resource limits retained; only three existing Obj frame groups extended',
 'Current production worker, all eight classic artifacts, actual installer and Service Worker verified','Real keyboard round trips and actual Retry, no altered browser data/worker/clock'],
 boundaries:['Build input is the checked-in hash-verified M87 Content snapshot; no ignored archive required',
 'Old high-DPR refusals and local-font device conditions retained','No NPC interaction or market-room maps',
 'No commit/push/deployment performed by this implementation task']};
await writeFile(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,files:changed.size,maps:123,pairs:7626,sha256:installation.sha256}));
