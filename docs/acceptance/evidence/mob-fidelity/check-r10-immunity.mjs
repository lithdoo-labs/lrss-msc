// #36. Run actual WT attack definitions against both installed versions of 8140600's shield.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {contentVersionOf} from '../../../../src/content/identity/hash.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {captureSnapshot,createMapInstanceAllocator,createMapRuntime,restoreSnapshot,validateMapRuntime,mobPosition} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {advanceCombatMotion,stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {finishMobSkill} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {projectCasterEffects} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {loadSkillPlayer} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {withFormAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-content-plan.mjs';
import {loadFormPlan,loadTravelLoadouts} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs';
import {loadSkillPresentationPlan} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs';
import {beginPlayerAttack} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs';
import {createMapAttackState,stepMapAttackTick} from '../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs';
import {isMagicSource} from '../../../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';

const {content}=await readInstalledBundle(process.argv[2]);
const entries=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
const bytes=(ns,key)=>Buffer.from(entries.get(ns+'/'+key).body,'base64');
const reader={
  async record(_,ns,key) {return {value:JSON.parse(bytes(ns,key))};},
  async group(_,ns,key) {return {rows:bytes(ns,key).toString().trim().split(/\r?\n/).map(JSON.parse)};},
  async resource(_,ns,key) {return {contentVersion:contentVersionOf(bytes(ns,key))};}
};
const field=await prepareAdventureField(decodeEntry(entries.get('struct.AdventureFieldPlan/map230040000')),reader);
const {mobPlan:plan}=field;
const stamp=JSON.parse(bytes('struct.AdventureFieldPlan','bootstrap')).skillStamp;
const avatar=field.root.children.find(c=>c.key==='player:adventure').children[0];
const legacy=await loadSkillPresentationPlan(reader,null,{includeDamageGlyphs:true});
const base=await loadSkillPlayer(reader,null,plan);
const forms=await loadFormPlan(reader,null,stamp,avatar,legacy);
const roles=await loadTravelLoadouts(reader,null,avatar,forms);
const contentPlan=withFormAttacks(base,roles.brawler.plan);
// The WT menu builds one catalog for all roles. Classify only in this probe, not in WT.
const sources=[
  {role:'brawler',skillId:'5121005',magic:false,release:270,impact:280},
  {role:'ice-lightning',skillId:'2211002',magic:true,release:350,impact:360},
];
for(const {role,skillId,magic,release} of sources) {
  assert.ok(roles[role].plan.attacks[skillId]);
  assert.equal(isMagicSource(skillId),magic);
  assert.deepEqual(contentPlan.policy.skills[skillId].nodeTimesMs,[release]);
}
assert.equal(contentPlan.skills['2211002'].freezeMs,2000);
const context={playerId:'player:adventure',playerSessionToken:'shield',sceneEpoch:1,contextRevision:0};
const find=(world,tid)=>world.mobs.find(m=>m.templateId===tid);
const badges=(world,mob)=>projectCasterEffects(world)
  .filter(e=>e.effect.owner.instanceId===mob.instanceId&&e.effect.effectClass==='status').map(e=>e.node.key);

function strike(snapshot,tid,{kind,serial},{skillId,magic,impact}) {
  const restored=restoreSnapshot(plan,snapshot,{combatContext:{...context,sceneEpoch:2}});
  assert.equal(restored.kind,'restored');
  const world=restored.runtime,mob=find(world,tid);
  const key='m86:'+kind+':2:'+mob.instanceId+':'+serial;
  const remaining=mob.skill.immunityMs;
  assert.deepEqual(badges(world,mob),[key]);
  const initial=createMapAttackState(world,{contentPlan,sceneEpoch:2});
  const started=beginPlayerAttack(initial,{sceneEpoch:2,serial:1,skillId,facing:'left',
    attackSpeed:6,startedAtMs:0,elapsedMs:0},{ready:true,crossMapPreparing:false});
  assert.equal(started.accepted,true,started.reason);
  let state=started.state,hits=0;
  while(state.atMs<1200){
    stepMobSimulation(world);
    const point=mobPosition(plan,find(world,tid));
    const tick=stepMapAttackTick(world,state,{sceneEpoch:2,mapGeneration:world.instanceGeneration,
      atMs:state.atMs+20,player:{worldX:point.worldX+100,worldY:point.worldY},cancel:null,
      eventSequence:state.eventSequenceFloor,numberSlots:8});
    assert.equal(tick.kind,'stepped',tick.error?.message);
    state=tick.state;
    const current=find(world,tid);
    assert.equal(current.skill.immunityMs,Math.max(0,remaining-state.atMs));
    for (const event of tick.outcomes) if(event.targetInstanceId===mob.instanceId) {
      hits++;
      assert.deepEqual([state.atMs,event.skillId,event.kind],[impact,skillId,'damage']);
      assert.ok(event.amount>0);
      assert.deepEqual(badges(world,current),remaining>impact?[key]:[]);
      // 8140555 has I2 resistance independent of its shield.
      assert.equal(current.combat.freezeMs,magic&&tid==='8140600'?2000:undefined);
    }
  }
  const final=find(world,tid);
  assert.deepEqual([hits,final.combat.skillHitCount],[1,1]);
  assert.deepEqual(badges(world,final),remaining>1200?[key]:[]);
  validateMapRuntime(world);
}

function check(tid,windows){
  const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});
  const actor=find(runtime,tid);
  const bindings=plan.templates.find(t=>t.templateId===tid).skillBindings;
  let cases=0;
  for(let age=0;age<=windows.at(-1).end;age+=20){
    // Hold the target at the caster so range, aggro and missed input cannot hide a scheduled shield.
    if(!actor.ai.target){actor.ai.target={...context};actor.ai.aggroRemainingMs=100000;}
    advanceCombatMotion(runtime,[]);
    const {worldX,worldY}=mobPosition(plan,actor),point={worldX,worldY};
    stepMobOrdinaryAttacks(runtime,{context,tick:age/20,geometryRevision:0,ready:true,ordinaryPrepared:false,
      travelPending:false,player:{targetId:context.playerId,numberAnchor:null,frame:{facing:'left',
        mainRect:{left:-1,top:-4,right:1,bottom:0},contactRects:[]},
        motion:{previous:point,current:point,discontinuous:false}}});
    const cast=actor.skill.cast;
    if(cast && cast.ageMs===bindings[cast.bindingIndex??0].bodyExitAgeMs)finishMobSkill(plan,actor);
    for(const window of windows) for(const source of sources) {
      if(age!==window.start && ![-20,0,20].includes(age+source.impact-window.end))continue;
      assert.equal(actor.skill.immunityMs,window.end-age);
      strike(captureSnapshot(runtime),tid,window,source);
      cases++;
    }
  }
  assert.equal(cases,windows.length*sources.length*4);
  console.log(tid,cases,'physical and magical casts across release and expiry, badges, freeze, settlement OK');
}
check('8140600',[{kind:'physical',serial:1,start:1100,end:11100},{kind:'magic',serial:3,start:33200,end:43200}]);
check('8140555',[{kind:'physical',serial:1,start:20,end:8020}]);
