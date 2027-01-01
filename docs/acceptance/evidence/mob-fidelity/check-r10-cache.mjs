// #46. Compare four cases against the r9 WT plan builder in memory.
// No user profile, persisted saves, game process or map traversal.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {captureSnapshot,restoreSnapshot} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';

const root=fileURLToPath(new URL('../../../../',import.meta.url));
const pin='76cd12cc9e31e6f2f2dd699621e676df52ec9042';
const {outputFiles:[module]}=await build({
  stdin:{contents:`
    export {prepareSkillField} from './combat/mob/mob-skill-content.mjs';
    export {captureSnapshot,createMapRuntime,createMapInstanceAllocator} from './map/map-runtime-state.mjs';
    export {createMapStateCache,planTransition,peek} from './map/map-state-cache.mjs';
  `,resolveDir:join(root,'projects/world-travel/systems/adventure-map')},
  format:'esm',platform:'node',bundle:true,write:false,
  plugins:[{name:'r9-mob-sources',setup(builder) {
    // The only r10 changes in the WT simulation graph are these four files
    // and a new timing helper imported exclusively by the new display module.
    builder.onLoad({filter:/mob-(display|flight|combat-state|ordinary-attack-runtime)\.mjs$/},({path})=>{
      const file=relative(root,path).replaceAll('\\','/');
      return {contents:execFileSync('git',['show',pin+':'+file],{cwd:root,encoding:'utf8'}),loader:'js'};
    });
  }}]
});
const r9=await import('data:text/javascript;base64,'+Buffer.from(module.contents).toString('base64'));
const combatContext={playerId:'player:adventure',playerSessionToken:'cache',sceneEpoch:1,contextRevision:0};
const maps=['103000104','230010000','105090900','211040101'];
async function prepare(round,compile) {
  const {content}=await readInstalledBundle(join(root,'projects/world-travel/dist/mob-candidate-r'+round+'/m11'));
  const entries=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
  const read=(ns,key)=>decodeEntry(entries.get(ns+'/'+key));
  const reader={record:async(_,ns,key)=>({value:read(ns,key)})};
  const plans=new Map();
  for(const id of maps) {
    const field=read('struct.AdventureFieldPlan','map'+id);
    plans.set(id,(await compile(field,reader)).mobPlan);
  }
  return plans;
}
const before=await prepare(9,r9.prepareSkillField);
const after=await prepare(10,prepareSkillField);
for(const mid of maps) {
  const sourcePlan=before.get(mid), current=after.get(mid);
  const runtime=r9.createMapRuntime(sourcePlan,r9.createMapInstanceAllocator(),{combatContext,skillSeed:17});
  const sourceSnapshot=r9.captureSnapshot(runtime);
  const cache=r9.planTransition(r9.createMapStateCache({maxInactiveMaps:3,inactiveTtlMs:300000}),
    {sourcePlan,sourceSnapshot,targetMapId:'100000000'},0);
  const lookup=r9.peek(cache,mid,current.compatibilityStamp,1);
  const result=restoreSnapshot(current,structuredClone(sourceSnapshot),{combatContext});
  if(mid==='103000104') {
    assert.equal(current.compatibilityStamp,sourcePlan.compatibilityStamp);
    assert.equal(lookup.kind,'hit');
    assert.equal(result.kind,'restored');
    assert.deepEqual(captureSnapshot(result.runtime),sourceSnapshot);
  } else {
    assert.notEqual(current.compatibilityStamp,sourcePlan.compatibilityStamp);
    assert.deepEqual(lookup,{kind:'miss',reason:'incompatible'});
    assert.equal(result.kind,'invalid-snapshot');
    assert.match(result.reason,/incompatible snapshot/);
  }
  console.log(mid,lookup.kind,result.kind);
}
