/** Compile compact evidence from saved M11 reports. Source reports stay local.
 * Run from projects/world-travel after the trials. Never export CDP data,
 * machine-specific paths, profile IDs, device serials or saved user settings.
 */
import assert from 'node:assert/strict';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const [root,output]=process.argv.slice(2);
assert.ok(root && output,'Expected M11_WORK_DIRECTORY OUTPUT.json');
const read=async path=>JSON.parse(await readFile(join(root,path),'utf8'));
const list=async (dir,regex)=>(await readdir(join(root,dir))).filter(f=>regex.test(f)).sort();
const digest=async path=>createHash('sha256').update(await readFile(join(root,path))).digest('hex');
const select=(row,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,row[k]]));
const same=(a,b)=>assert.equal(a,b,'Mixed release evidence');
const stages=[];
for (const folder of ['pilot-1','batch-2','batch-3','combat-4','batch-5','batch-6']){
  const file=name=>join(folder,name+'.json');
  const {scope,report:r}=await read(file('verified'));
  const cost=await read(file('hub-costs'));
  const travel=await read(file('travel'));
  const desk=await read('desktop/'+r.bundleId+'.json');
  same(desk.bundleId,r.bundleId);
  same(cost.bundleId,r.bundleId);
  same(cost.sha256,r.sha256);
  same(scope.stage,travel.stage);
  same(cost.pairs.length,scope.pairs);
  assert.deepEqual(cost.issues,[]);
  assert.deepEqual(desk.errors,[]);
  for (const key of ['unreachable','noReturn','unstable'])assert.deepEqual(travel[key],[]);
  const usb=folder+'/usb';
  const [install,...other]=await list(usb,/^candidate-install-.*\.json$/);
  assert.ok(install&&!other.length);
  const installed=await read(usb+'/'+install);
  same(installed.v.bundle,r.bundleId);
  same(installed.local.id,installed.v.id);
  const runs=[];
  for (const name of await list(usb,/^victoria-candidate-.*\.json$/)){
    const path=usb+'/'+name;
    const trial=await read(path);
    if(!['pilot','towns','training','swamp','dungeon','coast','links',undefined].includes(trial.scenario))continue;
    same(trial.v.bundle,r.bundleId);
    same(trial.v.id,installed.v.id);
    const run={scenario:trial.scenario??'pilot',attempt:trial.n,sourceSha256:await digest(path),
      startupMs:trial.startupMs,trips:trial.trips.length};
    if(trial.failure){
      run.failure=trial.failure.split('\n')[0].slice(0,150);
    } else {
      const summary=await read(file(trial.scenario==='links'?'links-summary':'victoria-summary'));
      same(summary.bundleId,r.bundleId);
      same(summary.trips,trial.trips.length);
      run.route=trial.trips.flatMap(t=>[t.id,...(t.events??[]).map(e=>e.landing.id)]);
      run.walkedPortals=trial.trips.reduce((n,t)=>n+(t.events?.length??0),0);
      run.loadsMs=summary.loads;
      run.audio=summary.audioStates;
      run.windows=Object.fromEntries(Object.entries(summary.windows).map(([id,w])=>[id,{
        count:w.measurements.length,...w.summary,
      }]));
    }
    runs.push(run);
  }
  stages.push({...scope,...select(r,'bundleId sha256 indexSha256 workerSha256 fileBytes contentCount packCount packBytes conservativeInstallationBytes'),
    spots:r.worldMap.spots,matched:r.worldMap.matched,navigationPairs:travel.pairs,points:travel.points,
    placements:travel.counts,doorsChecked:travel.doors.length,disabled:travel.quarantined.length,
    single:cost.loadouts.peaks.single.images.images,handoff:cost.loadouts.peaks.skill.images.images,
    desktop:desk.trips.map(t=>[t.id,t.holdMs]),
    android:{installMs:installed.ms,reloadMs:installed.offlineMs,runs}});
}
const final=stages.at(-1);
const desktop=async kind=>{
  const report=await read('desktop/'+final.bundleId+'-'+kind+'.json');
  same(report.bundleId,final.bundleId);
  assert.deepEqual(report.errors,[]);
  return report;
};
const operations={};
for(const kind of ['subway','dock']){
  const {events}=await desktop(kind);
  operations[kind]=events.map(e=>({from:e.id,to:e.target,landed:e.landing?.id,mobs:e.landing?.count}));
}
const {results:jobs}=await desktop('roles');
assert.equal(jobs.length,14);
const roles=jobs.map(r=>({role:r.loadout,population:r.initialCount,
  damagePeaks:r.windows.map(w=>w.damagePeak),minMobs:Math.min(...r.windows.map(w=>w.mobCount))}));
const {results:spots}=await desktop('points');
const navigation={total:spots.length,passed:spots.filter(r=>r.passed).length,
  submaps:spots.filter(r=>r.action?.kind==='region' && r.passed).length,
  earlyRelease:spots.filter(r=>r.cancelled).length,markers:spots.filter(r=>r.shown).length,
  maxErrorPx:Math.max(...spots.map(r=>r.errorPx??0)),
  failures:spots.filter(r=>!r.passed).map(r=>r.label)};
const upgrades=[];
async function record(platform,file,from){
  const result=await read(file);
  same(result.candidate,final.bundleId);
  if(from===485)same(result.original,stages[4].bundleId);
  upgrades.push({platform,from,sourceSha256:await digest(file),passed:result.passed===true,
    original:result.original,legacyLocation:result.legacyLocation,delta:result.delta.length,
    runs:result.runs.map(r=>({...select(r,'label ms requests before peak after'),
      scene:r.mapId??r.v?.map}))});
}
for(const from of [271,485]){
  const source=from===271?0:5;
  const base='update-pc-'+source+'-6';
  for(const file of await list('.',new RegExp('^'+base+'(-[a-z]+)?\\.json$')))await record('desktop',file,from);
  const dir='update-'+source+'-6/usb';
  for(const file of await list(dir,/^update-\d+\.json$/))await record('android',dir+'/'+file,from);
}
const cost=await read('batch-6/hub-costs.json');
const population=await read('batch-6/population.json');
same(population.bundleId,final.bundleId);
same(population.total,final.placements.mobs);
const probes=population.fields.filter(r=>['103000201','104040002','105040305','105090900'].includes(r.id));
const climbing=await read('batch-6/climbing.json');
same(climbing.bundleId,final.bundleId);
const evidence={stages,peaks:cost.loadouts.peaks,probes,climbing:climbing.stats,navigation,operations,roles,upgrades};
await writeFile(output,JSON.stringify(evidence,null,2)+'\n');
