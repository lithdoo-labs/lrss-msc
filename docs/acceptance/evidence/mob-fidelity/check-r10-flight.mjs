// Invoke via check-r10-flight.py to supply the raw CMS079 directory order.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {captureSnapshot,createMapInstanceAllocator,createMapRuntime,mobActionDuration,restoreSnapshot}
  from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {selectFlightGoal} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-flight.mjs';
import {applyMobCombatReaction} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';

const raw=JSON.parse(readFileSync(0,'utf8'));
const stage=await readInstalledBundle(process.argv[2]);
const entries=new Map(stage.content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,k)=>decodeEntry(entries.get(ns+'/'+k));
const content={record:async(_,ns,k)=>({value:read(ns,k)})};
const combatContext={playerId:'player:adventure',playerSessionToken:'flight',sceneEpoch:1,contextRevision:0};
const unique=xs=>[...new Set(xs)];
let differentOrder=0,total=0,changed=0,changedMaps=0,segments=0;
for (const [mid,rows] of Object.entries(raw)) {
  const field=read('struct.AdventureFieldPlan','map'+mid);
  const {mobPlan:plan}=await prepareSkillField(field,content);
  assert.equal(plan.mobPursuit,2);
  const byId=plan.footholdCollisionPlan.segments.map(s=>[s.layer,s.platform,s.id]).sort((a,b)=>a[2]-b[2]);
  const numeric=byId.slice().sort((a,b)=>a[0]-b[0] || a[1]-b[1] || a[2]-b[2]);
  const layers=unique(byId.map(s=>s[0]));
  const nested=layers.flatMap(layer=>{
    const part=byId.filter(s=>s[0]===layer);
    return unique(part.map(s=>s[1])).flatMap(group=>part.filter(s=>s[1]===group));
  });
  assert.deepEqual(nested,rows,mid);
  segments+=rows.length;
  const directory=unique(rows.map(s=>s[1])), old=unique(numeric.map(s=>s[1]));
  if (directory.some((group,i)=>group!==old[i])) differentOrder++;
  for (const group of old) assert.deepEqual(rows.filter(s=>s[1]===group),numeric.filter(s=>s[1]===group));

  const r=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext,skillSeed:42});
  if (mid==='230040000') {
    const parent=r.mobs.find(m=>m.templateId==='8140555');
    applyMobCombatReaction(plan,parent,{eventId:'split',targetInstanceId:parent.instanceId,action:'die1',
      restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,combatContext);
    const die=plan.templates.find(t=>t.templateId===parent.templateId).actions.die1;
    for (let i=0;i<mobActionDuration(die);i+=20) stepMobSimulation(r);
    assert.equal(r.mobs.filter(m=>m.templateId==='7130020').length,6);
  }
  const legacy=Object.freeze({...plan,mobPursuit:1});
  const snapshot=structuredClone(captureSnapshot(r));
  let changedHere=0;
  for (const {motion:m} of snapshot.mobs) {
    if (m.kind!=='free') continue;
    assert.equal(m.goalKind,'none');
    total++;
    const a=structuredClone(m),b=structuredClone(m);
    const bounds=plan.worldBounds;
    // Match the old v2 inset while drawing from the unchanged numeric table.
    selectFlightGoal(legacy,a,{...bounds,right:bounds.right-1,bottom:bounds.bottom-1});
    selectFlightGoal(plan,b,bounds);
    assert.equal(old[b.goalGroup],directory[a.goalGroup]);
    assert.deepEqual(a.flightWords,b.flightWords);
    if (a.goalX!==b.goalX || a.goalY!==b.goalY) changedHere++;
    Object.assign(m,a);
  }
  const restored=restoreSnapshot(plan,snapshot,{combatContext});
  assert.equal(restored.kind,'restored',mid);
  assert.deepEqual(captureSnapshot(restored.runtime),snapshot);
  if (changedHere) changedMaps++;
  changed+=changedHere;
  if (mid==='230040000') assert.equal(changedHere,6);
}
console.log({segments,differentOrder,total,changed,changedMaps});
assert.deepEqual([segments,differentOrder,total,changed,changedMaps],[5934,34,659,514,34]);
