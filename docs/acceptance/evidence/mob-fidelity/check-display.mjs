// Targeted WT 07/48 probes. Input is a local candidate, never a public service.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {loadSkillPlayer,prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {hiddenNames,mobNames,zigzagActions} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-display-source.mjs';
import {mobActionTiming} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {createMapRuntime,createMapInstanceAllocator,mobActionFrame,mobPosition,captureSnapshot,restoreSnapshot,activeMobs} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {selectMobContactFrame} from '../../../../projects/world-travel/systems/adventure-map/combat/contact/contact-frame-selection.mjs';
import {beginPlayerAttack} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs';
import {createMapAttackState,mapAttackTargetViews,stepMapAttackTick} from '../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs';
import {buildMobProjection} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs';
import {createMobVisualAllocator} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-visual-identity.mjs';

const [dir,mode]=process.argv.slice(2);
assert.ok(dir && (!mode || mode==='--derive-display'));
const entries = (await readInstalledBundle(dir)).content;
const records = new Map(entries.map(e=>[e.namespace+'/'+e.key,e]));
const content={record:async (_,ns,key)=>({value:decodeEntry(records.get(ns+'/'+key))})};
const combatContext={playerId:'player:adventure',playerSessionToken:'display',sceneEpoch:1,contextRevision:0};
const make=plan=>createMapRuntime(plan,createMapInstanceAllocator(),{combatContext,skillSeed:0});
function project(runtime,mob) {
  const scene=createMobVisualAllocator().createScene(1);
  const ids=activeMobs(runtime).map(m=>m.instanceId),ticket=scene.prepareBindings(ids);
  scene.commitBindings(ticket);
  const tree=buildMobProjection({plan:runtime.plan,runtime,sceneEpoch:1,bindings:ticket.bindings,
    ranks:Object.fromEntries(ids.map((id,i)=>[id,i+1]))});
  return tree.nodes[ids.indexOf(mob.instanceId)].children[0];
}

const loops=new Set(),hidden=new Set();
let maps=0,placements=0,frames=0,nameChecked=false;
for(const entry of entries) {
  if(entry.namespace!=='struct.AdventureFieldPlan'||!entry.key.startsWith('map')) continue;
  const raw=decodeEntry(entry),source=raw.mobPlan;
  const affected=source.placements.filter(p=>zigzagActions[p.templateId]);
  if(!affected.length && !source.templates.some(t=>hiddenNames[t.templateId]))continue;
  if(mode) raw.mobDisplay=1;
  assert.ok([1,2].includes(raw.mobDisplay));
  const prepared=await prepareSkillField(raw,content),plan=prepared.mobPlan;
  assert.equal((await prepareSkillField(prepared,content)).mobPlan,plan);
  for(const t of plan.templates) {
    if(hiddenNames[t.templateId]) hidden.add(t.templateId);
    assert.equal(t.displayName,hiddenNames[t.templateId]?null:mobNames[t.templateId]);
  }
  if(!affected.length) continue;
  maps++;placements+=affected.length;
  for(const id of new Set(affected.map(p=>p.templateId))) {
    if(loops.has(id))continue;
    const r=make(plan),mob=r.mobs.find(m=>m.templateId===id);
    const [name,...durations]=zigzagActions[id];
    const old=source.templates.find(t=>t.templateId===id),t=plan.templates.find(t=>t.templateId===id);
    const indices=durations.map((_,i)=>i);
    const expected=[...indices,...indices.slice(1,-1).reverse()];
    const action=t.actions[name];
    assert.equal(action.frames.length,expected.length);
    mob.action=name;
    let elapsed=0;
    for(const [i,index] of expected.entries()) {
      frames++;
      mob.actionElapsedMs=elapsed;
      assert.equal(mobActionFrame(plan,mob).frameIndex,i);
      assert.equal(mobActionTiming(action,elapsed+durations[index]-1).frameIndex,i);
      assert.deepEqual(action.frames[i],old.actions[name].frames[index]);
      assert.deepEqual(t.attack.alpha[name][i],old.attack.alpha[name][index]);
      assert.deepEqual(t.contact.actions[name][i],old.contact.actions[name][index]);
      const selected=selectMobContactFrame(plan,mob);
      assert.equal(selected.sourceFrame,old.contact.actions[name][index].sourceFrame);
      assert.equal(mapAttackTargetViews(r).find(m=>m.instanceId===mob.instanceId).frameIndex,i);
      elapsed+=durations[index];
    }
    assert.equal(mobActionTiming(action,elapsed).frameIndex,0);
    const snapshot=captureSnapshot(r);
    const restored=restoreSnapshot(plan,snapshot,{combatContext});
    assert.equal(restored.kind,'restored',id);
    const same=restored.runtime.mobs.find(m=>m.instanceId===mob.instanceId);
    assert.equal(mobActionFrame(plan,same).frameIndex,expected.length-1);
    const previous=(await prepareSkillField({...raw,mobDisplay:undefined},content)).mobPlan;
    assert.notEqual(previous.compatibilityStamp,plan.compatibilityStamp);
    assert.notEqual(restoreSnapshot(previous,snapshot,{combatContext}).kind,'restored');
    const body=project(r,mob);
    assert.equal(body.attrs['frame-index'],String(expected.length-1));
    assert.equal(body.data.actions[name].frames.at(-1).durationMs,durations[1]);
    loops.add(id);
  }
  if(!nameChecked && affected.some(p=>p.templateId==='5100000')) {
    const r=make(plan),target=r.mobs.find(m=>m.templateId==='5100000');
    assert.equal(project(r,target).attrs['mob-name'],'');
    const contentPlan=await loadSkillPlayer(content,null,plan);
    const initial=createMapAttackState(r,{contentPlan,sceneEpoch:1});
    let state=beginPlayerAttack(initial,{sceneEpoch:1,serial:1,skillId:'5121005',facing:'left',
      attackSpeed:6,startedAtMs:0,elapsedMs:0},{ready:true,crossMapPreparing:false}).state;
    while(state.atMs<280) {
      stepMobSimulation(r);
      const point=mobPosition(plan,r.mobs.find(m=>m.instanceId===target.instanceId));
      const tick=stepMapAttackTick(r,state,{sceneEpoch:1,mapGeneration:r.instanceGeneration,atMs:state.atMs+20,
        player:{worldX:point.worldX+100,worldY:point.worldY},cancel:null,eventSequence:state.eventSequenceFloor,numberSlots:8});
      assert.equal(tick.kind,'stepped',String(tick.error));
      state=tick.state;
    }
    const hit=r.mobs.find(m=>m.combat.nameRemainingMs);
    assert.ok(hit,'expected actual attack outcome to reveal a name');
    assert.equal(hit.combat.nameRemainingMs,5000);
    assert.equal(project(r,hit).attrs['mob-name'],mobNames[hit.templateId]);
    for(let i=0;i<249;i++)stepMobSimulation(r);
    assert.equal(r.mobs.find(m=>m.instanceId===hit.instanceId).combat.nameRemainingMs,20);
    stepMobSimulation(r);
    assert.equal(project(r,r.mobs.find(m=>m.instanceId===hit.instanceId)).attrs['mob-name'],'');
    nameChecked=true;
  }
}
const expanded=entries.filter(e=>e.namespace==='struct.AdventureFieldPlan' && e.key.startsWith('map')).length>271;
assert.deepEqual([loops.size,maps,placements,nameChecked],expanded?[13,65,1064,true]:[6,7,127,true]);
if(expanded)assert.equal(hidden.size,4);
console.log({loops:loops.size,maps,placements,frames,hidden:hidden.size,nameChecked});
