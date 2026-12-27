// Run at the repository root. Inputs and replay commands are listed in SHARED-EXECUTION.md.
import assert from 'node:assert/strict';
import {verifyCoverage} from '../../../../tools/verification/skill-feel-report.mjs';
import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';

const root = 'projects/boss-battle';
const logs = process.argv[2] ?? '.work/bb-shared/T27-final';
const original = process.argv[3] ?? '.work/bb-shared/T01';
const read = path=>readFileSync(path,'utf8').replace(/^\uFEFF/,'');
const log = name=>read(resolve(logs,name+'.log'));
const previous = name=>read(resolve(original,name+'.log'));
const hash = content=>createHash('sha256').update(content).digest('hex');
const candidate = JSON.parse(log('evidence'));
const baseline = JSON.parse(read(new URL('T01-evidence.json',import.meta.url)));
for (const field of ['pin','parser','node','rootLock','loomLock','playwright']) {
  assert.deepEqual(candidate[field],baseline[field],field);
}
for (const field of ['maps','worker','content','cache']) {
  assert.deepEqual(candidate.battle[field],baseline.battle[field],field);
}
assert.equal(candidate.travel.freeMarket.fieldSha256,baseline.travel.freeMarket.fieldSha256);
assert.equal(hash(readFileSync(root+'/dist/installation-bundle.json')),candidate.battle.sha256);
assert.equal(hash(readFileSync('projects/world-travel/'+candidate.travel.file)),candidate.travel.sha256);
assert.match(log('verifyFull'),/11 from-source fixtures present/);
assert.match(log('auditSkills'),/images: 77/);
assert.match(log('dualSkills'),/12\/12 skills passed/);

function totals(name) {
  const groups = [];
  for (const line of log(name).split(/\r?\n/)) {
    const match = /^[ℹ#] (tests|pass|fail|cancelled|skipped|todo|duration_ms) ([0-9.]+)$/.exec(line);
    if (!match) continue;
    if (match[1]==='tests') groups.push({});
    groups.at(-1)[match[1]] = Number(match[2]);
  }
  assert.equal(groups.length,name==='simulation'?2:1,name);
  for (const group of groups) {
    assert.ok(group.tests && group.duration_ms>0,name);
    assert.equal(group.tests,group.pass,name);
    for (const key of ['fail','cancelled','skipped','todo']) assert.equal(group[key],0,name);
  }
  return groups;
}
const runs = ['simulation','presentation','incoming','components','dr07','boss','skills','bb','session',
  'dropsFull','dropsBrowser','skillBrowser','leases','browser','sharedEntry','coexistence'];
const tests = Object.fromEntries(runs.map(name=>[name,totals(name)]));
const evidenceDir = log('dualSkills').match(/^Skill evidence (.+)$/m)[1].trim();
const travel = JSON.parse(read(resolve(evidenceDir,'travel.json')));
assert.ok(travel.passed);
const observed = travel.traces.flat().filter(f=>f.played.includes('5121004') || f.played.includes('hit5121004'));
assert.ok(observed.some(f=>f.played.includes('5121004')));
const noCast = travel.traces.map(trace=>trace.map(f=>({...f,played:f.played.filter(clip=>clip!=='5121004')})));
assert.throws(()=>verifyCoverage('travel',travel.report,noCast),/Missing skill audio 5121004/);
const audio = observed.map(({t,age,plays,played})=>({t,age,plays,played}));
const records = text=>text.split(/\r?\n/).filter(line=>line.startsWith('ℹ {')).map(line=>JSON.parse(line.slice(2)));
const bb = records(log('bb')), old = records(previous('bbRepeat'));
const trees = bb.find(row=>row.columns?.includes('firstTicks'));
assert.equal(trees.rows.length,60);
assert.deepEqual(trees,old.find(row=>row.columns?.includes('firstTicks')));
assert.deepEqual(bb.filter(row=>row.loadout),old.filter(row=>row.loadout));
const probe = JSON.parse(log('measure')), initial = JSON.parse(previous('measure'));
assert.equal(initial.bundleSha256,baseline.battle.sha256);
assert.equal(probe.bundleSha256,candidate.battle.sha256);
const changes = Object.keys(initial).filter(key=>!isDeepStrictEqual(initial[key],probe[key]));
assert.deepEqual(changes,['bundleSha256','installation','flight']);
assert.deepEqual(probe.flight[1],initial.flight[1]);
assert.equal(probe.flight[0].x,probe.flight[1].x);
assert.equal(probe.flight[0].y,probe.flight[1].y);
for (const name of ['browser/acceptance.json','shared-leases.json']) {
  assert.ok(statSync(root+'/.work/'+name).mtimeMs>=statSync(resolve(logs,'evidence.log')).mtimeMs,name);
}
const acceptance = JSON.parse(read(root+'/.work/browser/acceptance.json'));
const {browser,errors,snapshots} = acceptance;
assert.deepEqual(errors,[]);
assert.ok(snapshots.some(s=>s.label==='altar victory'));
assert.equal(snapshots.at(-1).map,'910000000');
assert.equal(snapshots.filter(s=>s.label.startsWith('return')).length,5);
assert.equal(new Set(snapshots.map(s=>s.map)).size,5);
const route = snapshots.map(({label,map,diagnostics,entryMs})=>{
  const {retained,admission,pending} = diagnostics.preparation;
  return {label,map,entryMs,retained,bytes:admission.bytes,pending};
});
const leases = JSON.parse(read(root+'/.work/shared-leases.json'));
assert.equal(leases.version,browser);
assert.equal(leases.rows.length,6);
const individual = records(log('leases'));
assert.equal(individual.length,6);
const peaks = Object.fromEntries(leases.rows.map(({role,config,peak,timeline})=>{
  const idle = timeline.at(-1);
  assert.equal(idle.refs+idle.active+idle.queued,0);
  assert.ok(peak.bytes<=config.maxDecodedBytes);
  assert.equal(config.maxDecodedBytes,candidate.battle.service.maxDecodedBytes);
  const samples = timeline.map(({stage,bytes,refs,active,queued})=>[stage,bytes,refs,active,queued]);
  const standalone = individual.find(row=>row.role===role);
  assert.equal(standalone.idle.refs+standalone.idle.active+standalone.idle.queued,0);
  assert.ok(standalone.bytes<=config.maxDecodedBytes);
  return [role,{standalone,peak,idle,samples}];
}));
console.log(JSON.stringify({
  head:candidate.head, battle:candidate.battle.sha256, travel:candidate.travel.sha256, audioSha256:candidate.audioSha256,
  tests, fixtures:11, skillImages:77, twoProductSkills:12, changes,
  sameTreesAsT01:true, diagnostics:bb, browser, errors, route, audio,
  leaseActions:leases.actions, leaseColumns:['stage','bytes','refs','active','queued'], peaks,
},null,2).replace(/\[\s+("[\w -]+"(?:,\s+(?:"[\w -]+"|\d+)){3,4})\s+\]/g,(_,items)=>
  '['+items.replace(/,\s+/g,', ')+']'));
