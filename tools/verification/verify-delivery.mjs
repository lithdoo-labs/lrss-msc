import {installedBundleDigest, readInstalledBundle} from '../pwa/offline-release.mjs';
/** Reproducible local delivery gate. No network publication, fixture updates or budget changes. */
import {gameTests} from '../../projects/world-travel/scripts/test-suites.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,openSync,closeSync,readdirSync,existsSync} from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
const root=fileURLToPath(new URL('../../',import.meta.url)),game=resolve(root,'projects/world-travel');
const out=resolve(root,'.work/delivery-acceptance');mkdirSync(out,{recursive:true});
const sha=value=>createHash('sha256').update(value).digest('hex');
const npm=process.env.npm_execpath??resolve(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
const selection=process.argv.find(a=>a.startsWith('--only='))?.slice(7).split(',');
const recoveryArgument=process.argv.find(a=>a.startsWith('--recover-history=')||a.startsWith('--recover-handoff='));
const recoveryDirectory=recoveryArgument?.slice(recoveryArgument.indexOf('=')+1);
const report={status:'running',baseline:'84d6b873cb6504afe65f15163bbeb595d68fb889',steps:[],node:process.version,platform:process.platform};
const windowsSkips=['output path safety: a symlink destination (including dangling) is rejected without following it',
  'output path safety: parent-directory symlinks are rejected before any directory is created',
  'staging refuses a symlinked staging target or ancestor without deleting anything'];
const isHistoricalWindowsSkip=line=>windowsSkips.some(name=>line.includes(' - '+name+' # SKIP'))&&line.includes('(EPERM)');
const save=()=>writeFileSync(resolve(out,'verification.json'),JSON.stringify(report,null,2)+'\n');
function run(name,args,{cwd=root,env=process.env}={}){
  if(selection&&!selection.includes(name))return;
  console.log('Starting '+name);const path=resolve(out,name+'.log'),fd=openSync(path,'w'),start=Date.now();
  let result;try{result=spawnSync(process.execPath,args,{cwd,env,stdio:['ignore',fd,fd]});}finally{closeSync(fd);}
  const bytes=readFileSync(path),summary=bytes.toString().split(/\r?\n/).filter(l=>/^# (tests|pass|fail|skipped|duration)|^ℹ (tests|pass|fail|skipped)|^not ok/.test(l));
  const skips=bytes.toString().split(/\r?\n/).filter(l=>/^ok .* # SKIP/.test(l));
  report.steps.push({name,status:result.status===0?'passed':'failed',exitCode:result.status,durationMs:Date.now()-start,
    log:relative(root,path).replaceAll('\\','/'),sha256:sha(bytes),summary,skips});save();
  const historical=['converted real records match the independently reverse-engineered 079 geometry','real avatarPlan is bounded and renderable','real 079 paper doll renders through the formal LoomRealm Chromium loop'];
  assert.ok(skips.every(line=>historical.some(name=>line.includes(' - '+name+' # SKIP'))||isHistoricalWindowsSkip(line)),'unexpected skipped acceptance: '+skips.join('\n'));
  assert.equal(result.status,0,`${name} failed; see ${path}${result.error?' '+result.error.message:''}`);console.log('Passed '+name);
}
const script=(name,command=name)=>run(name,[npm,'run',command]);
function expand(pattern,base=root){
  const parts=pattern.replaceAll('\\','/').split('/');
  function visit(directory,index){
    if(index===parts.length)return [directory];const part=parts[index];
    if(!part.includes('*'))return visit(resolve(directory,part),index+1);
    const regex=new RegExp('^'+part.replaceAll('.','\\.').replaceAll('*','.*')+'$');
    return readdirSync(directory).filter(name=>regex.test(name)).flatMap(name=>visit(resolve(directory,name),index+1));
  }
  return visit(base,0);
}
try{
  assert.equal(execFileSync('git',['branch','--show-current'],{cwd:root,encoding:'utf8'}).trim(),'design/lrss-msc');
  report.head=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  execFileSync('git',['merge-base','--is-ancestor',report.baseline,report.head],{cwd:root});
  for(const file of ['pwa-bundle','pwa-staging']){
    const path=`projects/world-travel/test/${file}.test.mjs`;
    const original=execFileSync('git',['show',report.baseline+':'+path],{cwd:root,encoding:'utf8'});
    assert.ok(original.includes('skip: !symlinkSupport.ok && symlinkSupport.reason'),'platform exception must exist in the fixed original');
    const changes=execFileSync('git',['diff','--unified=0',report.baseline,'--',path],{cwd:root,encoding:'utf8'});
    assert.ok(!changes.split(/\r?\n/).some(l=>/^[+-][^+-]/.test(l)&&/skip:/.test(l)),'test skip conditions must remain unchanged');
  }
  execFileSync('git',['diff','--quiet',report.baseline,'--','tests/fixtures','projects/world-travel/content','archive/rejected-lrss-pilot',
    'tests/migration.test.mjs','projects/world-travel/scripts/test-hub/verify.mjs','scripts/compare-original-game.mjs'],{cwd:root});
  const tracked=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,maxBuffer:16*1024*1024}).toString().split('\0');
  const paths=[...new Set(tracked)].filter(p=>/\.(mjs|js|mts|ts|json)$/.test(p)&&existsSync(resolve(root,p))
    && !/(^|\/)(dist|browser|node_modules|test\/fixtures\/\.tmp-fsdb)/.test(p)&&!p.includes('archive/')&&!p.startsWith('lrss-msc/evidence/')).sort();
  const inputs=paths.map(path=>({path,sha256:sha(readFileSync(resolve(root,path)))}));
  let historical;
  if(recoveryDirectory){
    const directory=resolve(root,recoveryDirectory);
    const oldInputs=JSON.parse(readFileSync(resolve(directory,'source-inputs.json'),'utf8'));
    const tooling=new Set(['tools/verification/verify-delivery.mjs','tools/verification/prepare-delivery-handoff.mjs']);
    const code=list=>list.filter(i=>!tooling.has(i.path));
    const relocatedTest='projects/world-travel/test/pwa-bundle.test.mjs';
    const before=oldInputs.find(i=>i.path===relocatedTest);
    const corrected=readFileSync(resolve(root,relocatedTest),'utf8');
    const restored=corrected.replace('[actorIdentity]: `../../msc/components/cms-actor/${esmSource}`','[actorIdentity]: `components/cms-actor/${esmSource}`')
      .replace(String.raw`|\.\.\/\.\.\/msc\/components\/(ms-field`,String.raw`|components\/(ms-field`);
    assert.equal(sha(restored),before.sha256,'only the two exact obsolete MSC test paths may change');
    const comparable=inputs.map(i=>i.path===relocatedTest?before:i);
    assert.deepEqual(code(comparable),code(oldInputs),'production, assertions and other inputs must remain unchanged');
    const prior=JSON.parse(readFileSync(resolve(directory,'verification.json'),'utf8'));
    const step=prior.steps.find(s=>s.name==='game');assert.equal(step?.status,'failed');assert.equal(step.exitCode,1);
    const log=readFileSync(resolve(directory,'game.log'));assert.equal(sha(log),step.sha256);
    const failures=log.toString().match(/^not ok.*$/gm)??[];
    assert.equal(failures.length,3);assert.match(failures[0],/DR-07 isolated packaged worker waits for target readiness and rolls back both portal directions$/);
    assert.match(failures[1],/non-sanctioned Content script sources are rejected — never the ESM sources$/);
    assert.match(failures[2],/the artifact carries no research material or sensitive markers$/);
    assert.match(log.toString(),/^# fail 3$/m);assert.match(log.toString(),/^# cancelled 0$/m);assert.match(log.toString(),/^# skipped 3$/m);
    const skips=log.toString().split(/\r?\n/).filter(l=>/^ok .* # SKIP/.test(l));
    assert.equal(skips.length,3);assert.ok(skips.every(isHistoricalWindowsSkip));
    historical={...step,log:relative(root,resolve(directory,'game.log')).replaceAll('\\','/'),sourceSha256:prior.sourceSha256};
  }
  writeFileSync(resolve(out,'source-inputs.json'),JSON.stringify(inputs,null,2)+'\n');report.sourceSha256=sha(JSON.stringify(inputs));
  report.originalInputs=['original-presentation.json.gz','original-runtime-records.json.gz'].map(name=>({name,sha256:sha(readFileSync(resolve(root,'tests/fixtures',name)))}));save();
  run('contracts',['--test','tests/delivery/delivery-contracts.test.mjs']);
  run('types',['node_modules/typescript/bin/tsc','--noEmit','--strict','--skipLibCheck','false','--target','ES2022','--module','NodeNext','--moduleResolution','NodeNext','tests/delivery/delivery-types.mts']);
  script('migration','test:migration');script('content','test:content');
  script('build');script('msc-reproducibility','check:components');script('installation','pwa:verify');
  const stagingDir=resolve(game,'dist/staging/adventure-island');
  if(existsSync(resolve(stagingDir,'installation-launch.json'))){
    const bundle=await readInstalledBundle(stagingDir);
    const original=JSON.parse(gunzipSync(readFileSync(resolve(root,'tests/fixtures/original-presentation.json.gz'))));
    const size=payload=>Buffer.byteLength(payload.executables.find(e=>e.logicalModule==='subsystems/adventure-map.mjs').source);
    report.build={bundleId:bundle.bundleId,sha256:installedBundleDigest(bundle).sha256,originalWorkerBytes:size(original),workerBytes:size(bundle),growth:size(bundle)-size(original),limit:16384};
    assert.ok(report.build.growth<=report.build.limit);save();
  }
  // The historical game suite already includes all system tests and a subset of MSC tests.
  run('handoff-input',['tools/verification/prepare-delivery-handoff.mjs']);
  const handoffPath=resolve(root,'.work/delivery-handoff/staging/installation-bundle.json');
  const gameEnvironment={...process.env,M86_HANDOFF_BUNDLE:handoffPath};
  if(historical){
    run('game-handoff-recovery',['tools/verification/verify-original-runtime.mjs','--test-name-pattern=DR-07 isolated packaged','test/adventure-runtime.test.mjs'],{env:gameEnvironment});
    const recovery=report.steps.find(s=>s.name==='game-handoff-recovery');assert.equal(recovery?.status,'passed');
    assert.ok(recovery.summary.includes('# tests 1'));assert.ok(recovery.summary.includes('# pass 1'));assert.ok(recovery.summary.includes('# skipped 0'));
    run('game-path-recovery',['--test','--test-reporter=tap','--test-name-pattern=non-sanctioned Content script sources|the artifact carries no research material or sensitive markers','projects/world-travel/test/pwa-bundle.test.mjs']);
    const pathRecovery=report.steps.find(s=>s.name==='game-path-recovery');assert.equal(pathRecovery?.status,'passed');
    assert.ok(pathRecovery.summary.includes('# tests 2'));assert.ok(pathRecovery.summary.includes('# pass 2'));assert.ok(pathRecovery.summary.includes('# skipped 0'));
    report.steps.push({name:'game',status:'passed',historical,recovery,pathRecovery,skips:historical.skips,
      scope:'Complete historical suite plus reruns of three historical input/path failures: exact M8.6 Content with current worker, relocated MSC ESM input and canonical MSC directory assertion. Production and all other assertions unchanged; original failure log retained. Three unchanged Windows EPERM skips remain explicitly uncovered.'});save();
  }else run('game',['tools/verification/verify-original-runtime.mjs','--game-suite'],{env:gameEnvironment});
  // The historical real-builder test intentionally writes its legacy staging product.
  // Restore the canonical 123-map product and prove its bytes still match the initial build.
  script('product-restaging','pwa:staging');
  if(!selection||selection.includes('product-restaging'))assert.equal(installedBundleDigest(await readInstalledBundle(stagingDir)).sha256,report.build.sha256,'canonical rebuild changed');
  const included=new Set(gameTests.flatMap(p=>expand(p,game)));
  const remaining=[...expand('src/presentation/components/*/test/*.test.mjs'),
    ...expand('msc/components/ms-map-adapter/test/*.test.mjs')].filter(p=>!included.has(p));
  run('msc-remaining',['--test','--test-reporter=tap','--test-concurrency=2',...remaining]);
  script('host','simulation:host');script('host-roundtrip','simulation:host:roundtrip');script('host-portals','simulation:host:portals');
  script('browser-comparison','test:comparison');
  const changed=inputs.filter(({path,sha256})=>!existsSync(resolve(root,path))||sha(readFileSync(resolve(root,path)))!==sha256);
  assert.deepEqual(changed,[],'source changed during acceptance');
  report.status=selection?'selected-checks-passed':'passed';report.scope='Local delivery gates; original real CMS079 asset and Windows EPERM checks remain explicitly uncovered when skipped. No new mainchain skips. No remote CI, push or deployment.';save();
  console.log(JSON.stringify({status:report.status,steps:report.steps.map(s=>s.name),report:relative(root,resolve(out,'verification.json'))}));
}catch(error){report.status='failed';report.error=String(error.message);save();throw error;}
