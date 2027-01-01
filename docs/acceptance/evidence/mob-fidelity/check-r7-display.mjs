// Only WT 09/43/47/48. Input is a local candidate, never a public service.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {speech8220001} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-display-source.mjs';
import {mobActionTiming,applyMobCombatReaction} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {createMapRuntime,createMapInstanceAllocator,mobActionFrame,spawnSkillMobs,mobActionDuration,captureSnapshot,restoreSnapshot,activeMobs} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {selectMobContactFrame} from '../../../../projects/world-travel/systems/adventure-map/combat/contact/contact-frame-selection.mjs';
import {mapAttackTargetViews} from '../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs';
import {buildMobProjection} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs';
import {createMobVisualAllocator} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-visual-identity.mjs';

import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {validateWorldDepthPlan} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/world-depth-plan.mjs';
import {projectCasterEffects} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {DEPTH_BASE} from '../../../../src/content/map/depth.mjs';
import {mobWorldOrderKey,attachedEffectOrderKey} from '../../../../src/content/map/world-order.mjs';

const [dir,mode]=process.argv.slice(2);
assert.ok(dir && (!mode || mode==='--derive-v2'));
const entries = (await readInstalledBundle(dir)).content;
const records = new Map(entries.map(e=>[e.namespace+'/'+e.key,e]));
const content={record:async (_,ns,key)=>({value:decodeEntry(records.get(ns+'/'+key))})};
const combatContext={playerId:'player:adventure',playerSessionToken:'display',sceneEpoch:1,contextRevision:0};
const make=plan=>createMapRuntime(plan,createMapInstanceAllocator(),{combatContext,skillSeed:0});
function project(runtime,mob,mobSpeech) {
  const scene=createMobVisualAllocator().createScene(1);
  const ids=activeMobs(runtime).map(m=>m.instanceId),ticket=scene.prepareBindings(ids);
  scene.commitBindings(ticket);
  const tree=buildMobProjection({plan:runtime.plan,runtime,sceneEpoch:1,bindings:ticket.bindings,mobSpeech,
    ranks:Object.fromEntries(ids.map((id,i)=>[id,i+1]))});
  return tree.nodes[ids.indexOf(mob.instanceId)].children[0];
}


const counts={aerialMaps:0,aerial:0,snake:0,commander:0};
const checked=new Set();
function die(r,m) {
  applyMobCombatReaction(r.plan,m,{eventId:'die',targetInstanceId:m.instanceId,action:'die1',
    restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,combatContext);
}
function checkKey(p) {
  const body=mobWorldOrderKey(p);
  assert.equal(body.primary-DEPTH_BASE,270100);
  for(const branch of ['hit','mob']) assert.equal(attachedEffectOrderKey(body,{branch,relation:'after',castSerial:1}).primary,body.primary);
  return body;
}
for (const entry of entries) {
  if (entry.namespace!=='struct.AdventureFieldPlan'||!entry.key.startsWith('map')) continue;
  const field=decodeEntry(entry), before=field.mobPlan;
  const affected=before.placements.filter(p=>p.kind==='free'||['2130103','4240000','8220001','8140555'].includes(p.templateId));
  if (!affected.length) continue;
  if (mode) Object.assign(field,{mobDisplay:2,mobPursuit:2});
  assert.equal(field.mobDisplay,2);
  const prepared=await prepareAdventureField(field,content),plan=prepared.mobPlan;
  assert.equal((await prepareSkillField(prepared,content)).mobPlan,plan);
  validateWorldDepthPlan(prepared.worldDepthPlan,plan,{npcPlan:prepared.npcPlan});
  if (affected.some(p=>p.kind==='free')) counts.aerialMaps++;
  for(const p of plan.placements) {
    const keys=prepared.worldDepthPlan.reachableOrderKeys[p.placementId];
    const original=field.worldDepthPlan.reachableOrderKeys[p.placementId];
    if (p.kind==='free') {
      counts.aerial++;
      assert.notDeepEqual(original,keys);
      assert.deepEqual(keys,[checkKey(p)]);
    } else assert.deepEqual(keys,original);
  }
  for(const [tid,name,period,label] of [['2130103','move',360,'snake'],['4240000','stand',2160,'commander']]) {
    const n=affected.filter(p=>p.templateId===tid).length;
    if(!n)continue;
    counts[label]+=n;
    if(checked.has(tid))continue;
    const r=make(plan),m=r.mobs.find(m=>m.templateId===tid),t=plan.templates.find(t=>t.templateId===tid);
    const source=before.templates.find(t=>t.templateId===tid),action=t.actions[name];
    assert.equal(source.actions[name].playback.mode,'freeze-first');
    assert.equal(action.playback.mode,'loop');
    assert.equal(mobActionDuration(action),period);
    let elapsed=0;
    m.action=name;
    for(const [i,frame] of action.frames.entries()) {
      m.actionElapsedMs=elapsed;
      assert.equal(frame.durationMs,source.actions[name].frames[i].durationMs??120);
      assert.equal(mobActionFrame(plan,m).frameIndex,i);
      assert.equal(mobActionTiming(action,elapsed+frame.durationMs-1).frameIndex,i);
      assert.deepEqual(t.contact.actions[name][i],source.contact.actions[name][i]);
      assert.deepEqual(t.attack.alpha[name][i],source.attack.alpha[name][i]);
      for(const direction of [-1,1]) {
        m.motion.direction=direction;
        const facing=direction<0||t.mirroring==='fixed'?'left':'right';
        const contact=selectMobContactFrame(plan,m);
        assert.deepEqual([contact.sourceFrame,contact.facing],[source.contact.actions[name][i].sourceFrame,facing]);
        const target=mapAttackTargetViews(r).find(v=>v.instanceId===m.instanceId);
        assert.deepEqual([target.frameIndex,target.facing],[i,facing]);
        const body=project(r,m);
        assert.deepEqual([body.attrs['frame-index'],body.attrs.facing],[String(i),facing]);
      }
      elapsed+=frame.durationMs;
    }
    assert.equal(mobActionTiming(action,elapsed).frameIndex,0);
    const snapshot=captureSnapshot(r),restored=restoreSnapshot(plan,snapshot,{combatContext});
    assert.equal(restored.kind,'restored');
    assert.equal(mobActionFrame(plan,restored.runtime.mobs.find(v=>v.instanceId===m.instanceId)).frameIndex,action.frames.length-1);
    const old=(await prepareSkillField({...field,mobDisplay:1},content)).mobPlan;
    assert.equal(old.templates.find(v=>v.templateId===tid).actions[name].playback.mode,'freeze-first');
    assert.notEqual(restoreSnapshot(old,snapshot,{combatContext}).kind,'restored');
    const baseline=make(old),candidate=make(plan);
    for(let ms=0;ms<period;ms+=20) {
      stepMobSimulation(baseline);
      stepMobSimulation(candidate);
      const motions=run=>run.mobs.filter(m=>m.templateId===tid).map(m=>m.motion);
      assert.deepEqual(motions(candidate),motions(baseline));
    }
    checked.add(tid);
  }
  if(!checked.has('split')&&affected.some(p=>p.templateId==='8140555')){
    const r=make(plan),parent=r.mobs.find(m=>m.templateId==='8140555');
    die(r,parent);
    const death=plan.templates.find(t=>t.templateId===parent.templateId).actions.die1;
    for(let ms=0;ms<mobActionDuration(death);ms+=20)stepMobSimulation(r);
    const children=r.mobs.filter(m=>m.templateId==='7130020');
    assert.equal(children.length,6);
    for(const m of children)checkKey(m.summon.placement);
    assert.equal(restoreSnapshot(plan,captureSnapshot(r),{combatContext}).kind,'restored');
    checked.add('split');
  }
  if(!checked.has('speech')&&affected.some(p=>p.templateId==='8220001')) {
    const r=make(plan),m=r.mobs.find(m=>m.templateId==='8220001');
    const line=input=>project(r,m,input).attrs['mob-speech'];
    const hit={instanceId:m.instanceId,sceneEpoch:1,before:100001,after:100000,serial:0,atMs:0};
    const condition={questStates:{3105:2},thresholdHit:hit};
    assert.equal(line(undefined),undefined);
    assert.equal(line({thresholdHit:hit}),'');
    assert.equal(line({...condition,thresholdHit:{...hit,sceneEpoch:2}}),'');
    assert.equal(line({...condition,thresholdHit:{...hit,after:100001}}),'');
    assert.equal(line(condition),speech8220001.lines[0]);
    assert.equal(line(({instanceId})=>({petId:5000020,thresholdHit:{...hit,instanceId,serial:1}})),speech8220001.lines[1]);
    for(let i=0;i<250;i++)stepMobSimulation(r);
    assert.equal(line(condition),'');
    const current=r.mobs.find(v=>v.instanceId===m.instanceId);
    die(r,current);
    assert.equal(line({questStates:{3105:1}}),'');
    assert.equal(line(condition),speech8220001.death);
    assert.equal(line({petId:5000020}),speech8220001.death);
    checked.add('speech');
  }
  for(const [tid,effect] of [['4240000',6],['8220001',1]]) {
    if(checked.has('summon'+effect)||!affected.some(p=>p.templateId===tid))continue;
    const r=make(plan),parent=r.mobs.find(m=>m.templateId===tid);
    const binding=plan.templates.find(t=>t.templateId===tid).skillBindings.find(b=>b.family==='summon');
    assert.equal(binding.sourceFields.summonEffect,effect);
    parent.skill.cast={serial:parent.skill.nextSerial++,facing:'left'};
    spawnSkillMobs(r,parent,binding);
    parent.skill.cast=null;
    const child=r.mobs.find(m=>m.summon?.owner===parent.instanceId);
    if(!child)continue;
    assert.equal(child.summon.bornMs,0);
    function frame(ms) {
      while(r.simulationTimeMs<ms)stepMobSimulation(r);
      return projectCasterEffects(r).find(e=>e.effect.effectClass==='summon'&&e.effect.owner.instanceId===child.instanceId)?.node.attrs['frame-index'];
    }
    if(effect===6) {
      assert.deepEqual([0,780,800,820,1600].map(frame),[undefined,undefined,undefined,'0','7']);
      // Parent death must use real attack settlement, see check-r8-summons.mjs.
      child.combat.life='retired';
      assert.equal(frame(1600),undefined);
    } else assert.equal(frame(0),'0');
    checked.add('summon'+effect);
  }
}
const m11=entries.some(e=>e.namespace==='struct.AdventureFieldPlan'&&e.key==='map100000000');
assert.deepEqual(counts,m11?{aerialMaps:35,aerial:653,snake:163,commander:9}:{aerialMaps:28,aerial:455,snake:0,commander:9});
assert.deepEqual(checked,new Set(['4240000','split','speech','summon6','summon1',...(m11?['2130103']:[])]));
console.log(counts,[...checked],mode??'installed');
