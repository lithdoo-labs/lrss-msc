// Local WT map/session probes for 08, 10, 13 and 17. No browser, package build or network.
import assert from 'node:assert/strict';
import {createMapSession,MAP_SESSION_DEFAULT_CONFIG} from '../../../../projects/world-travel/systems/adventure-map/map/map-session.mjs';
import {applySceneEpochToRenderRoot} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/portal-scene-epoch.mjs';
import {validateFieldTree} from '../../../../src/presentation/components/ms-field/src/validate.mjs';
import {buildMobProjection} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs';
import {createMobVisualAllocator} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-visual-identity.mjs';
import {mapAttackTargetViews} from '../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs';
import {targetViews} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs';
import {selectMobContactFrame} from '../../../../projects/world-travel/systems/adventure-map/combat/contact/contact-frame-selection.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapRuntime,createMapInstanceAllocator,mobPosition,mobActionDuration,activeMobs,validateMapRuntime,captureSnapshot,restoreSnapshot} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction,decideMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';

const dir=process.argv[2];
assert.ok(dir,'Expected a WT candidate with M11');
const stage=await readInstalledBundle(dir), records=new Map(stage.content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,key)=>decodeEntry(records.get(ns+'/'+key));
const content={record:async(_,ns,key)=>({value:read(ns,key)})};
const context={playerId:'player:adventure',playerSessionToken:'controls',sceneEpoch:1,contextRevision:0};
const mainRect={left:-1,right:1,top:-2,bottom:0};
const make=async id=>createMapRuntime((await prepareAdventureField(read('struct.AdventureFieldPlan','map'+id),content)).mobPlan,createMapInstanceAllocator(),{combatContext:context,skillSeed:1});
const decide=(r,current,protectionActive=false)=>decideMobCombat(r,{context,protectionActive,player:{worldX:current.worldX,worldY:current.worldY,supportId:current.supportId??null,mainRect,facing:'left'}});

const actor=(r,t)=>r.mobs.find(m=>m.templateId===t);
const template=(r,t)=>r.plan.templates.find(x=>x.templateId===t);
const field=id=>prepareAdventureField(read('struct.AdventureFieldPlan','map'+id),content);
function project(runtime,m) {
  const scene=createMobVisualAllocator().createScene(1),ids=activeMobs(runtime).map(m=>m.instanceId);
  const ticket=scene.prepareBindings(ids);
  scene.commitBindings(ticket);
  const tree=buildMobProjection({plan:runtime.plan,runtime,sceneEpoch:1,bindings:ticket.bindings,
    ranks:Object.fromEntries(ids.map((id,i)=>[id,i+1]))});
  return tree.nodes[ids.indexOf(m.instanceId)].children[0].attrs;
}
function view(r,m) {
  const metadata={mapPlan:r.plan,placements:new Map(r.plan.placements.map(p=>[p.placementId,p])),
    templates:new Map(r.plan.templates.map(t=>[t.templateId,t]))};
  const mobs=r.mobs.map(({instanceId,placementId,combat,templateId})=>({instanceId,placementId,life:combat.life,templateId}));
  return targetViews(metadata,{mobs},mapAttackTargetViews(r)).get(m.instanceId);
}
function react(r,m,terminal=true) {
  applyMobCombatReaction(r.plan,m,{eventId:'probe',targetInstanceId:m.instanceId,action:terminal?'die1':'hit1',
    restart:true,direction:1,recoil:'clear',terminal,clearTargetEffects:terminal},terminal?3:1,context);
}
function attack(r,current) {
  return stepMobOrdinaryAttacks(r,{context,tick:r.simulationTimeMs/20,geometryRevision:0,ready:true,
    ordinaryPrepared:true,travelPending:false,player:{targetId:context.playerId,numberAnchor:null,
      frame:{facing:'left',mainRect,contactRects:[]},motion:{previous:current,current,discontinuous:false}}});
}
function offset(r,m,dx,dy=0) {
  const p=mobPosition(r.plan,m);
  return {worldX:p.worldX+dx,worldY:p.worldY+dy};
}
function engage(r,m) {
  m.ai.target={...context};
  m.ai.aggroRemainingMs=r.plan.ordinaryPolicy.aggroLeaseMs;
}
function recover(r,overrides={}) {
  const result=restoreSnapshot(r.plan,captureSnapshot(r),{combatContext:{...context,...overrides}});
  assert.equal(result.kind,'restored',result.reason);
  return result.runtime;
}

const pairs=[['200030000','4230105','4230122'],['200060000','4130102','4130104']];
const session=createMapSession(MAP_SESSION_DEFAULT_CONFIG),visited=new Map();
for(const [id,active,passive] of [...pairs,...pairs]) {
  const f=await field(id),epoch=session.nextEpoch(),seed=await session.prepareSkillSeed(f.mobPlan);
  const c=session.prepare(f,applySceneEpochToRenderRoot(f.root,epoch),f.fieldState.player,epoch,epoch*1000,
    session.active?.runtime,{...context,sceneEpoch:epoch},seed);
  session.publish(c,root=>assert.equal(validateFieldTree(root).ok,true));
  const {runtime:r,bindings}=session.active;
  assert.equal(template(r,active).firstAttack,true);
  assert.ok(!template(r,passive).firstAttack);
  assert.equal(template(r,passive).artworkId,active);
  for(const a of ['stand','regen','attack1']) assert.deepEqual(template(r,active).actions[a],template(r,passive).actions[a]);
  const identity=[active,passive].map(t=>{
    const m=actor(r,t);
    return {id:m.instanceId,key:bindings[m.instanceId].bodyKey,action:m.action};
  });
  const previous=visited.get(id);
  assert.equal(c.cacheResult,previous?'restored':'absent');
  assert.notEqual(identity[0].key,identity[1].key);
  for(const [i,mob] of identity.entries()){
    assert.equal(mob.action,previous?'stand':'regen');
    if(previous){
      assert.equal(mob.id,previous[i].id);
      assert.notEqual(mob.key,previous[i].key);
    }
  }
  visited.set(id,identity);
  for(let i=0;i<43;i++)session.tick();
}
console.log('08 both linked pairs re-entered, same instances and new body keys');

for (const [id,...tids] of [...pairs,['221022300','2230103','2230104']]) {
  for(const t of tids) {
    const r=await make(id),m=actor(r,t),tp=template(r,t);
    const end=mobActionDuration(tp.actions.regen);
    assert.equal(end,t==='2230103'?600:t==='2230104'?900:850);
    while(r.simulationTimeMs+20<end)stepMobSimulation(r);
    for(const ready of [false,true]) {
      if(ready)stepMobSimulation(r);
      const p=offset(r,m,-100,-54);
      decide(r,p);
      const frame=selectMobContactFrame(r.plan,m),v=view(r,m);
      attack(r,p);
      const proactive=ready && (t==='4230105'||t==='4130102');
      assert.equal(frame.action,ready?'stand':'regen');
      assert.equal(frame.eligible,ready);
      assert.equal(v.eligible,ready);
      assert.equal(!!m.ai.target,proactive);
      assert.equal(m.ordinaryAttack?.facing,proactive?'left':undefined);
      assert.equal(m.action,proactive?'attack1':frame.action);
      validateMapRuntime(r);
      if(ready)console.log('10 first selectable/contact tick',t,end,r.simulationTimeMs,m.action);
    }
  }
}
for(const direction of [-1,1]) {
  const r=await make('230040000'),m=actor(r,'8140555');
  engage(r,m);
  m.skill.ordinaryFirst=true;
  const p=offset(r,m,100*direction,-54);
  decide(r,p);
  const result=attack(r,p);
  const expected=direction===1?'right':'left';
  assert.equal(template(r,m.templateId).mirroring,'fixed');
  assert.equal(m.ordinaryAttack.facing,expected);
  assert.equal(result.starts.find(s=>s.sourceInstanceId===m.instanceId).facing,expected);
  assert.equal(project(r,m).facing,'left');
  assert.equal(selectMobContactFrame(r.plan,m).facing,'left');
  validateMapRuntime(r);
}
console.log('08 noFlip kept same body with both attack directions');

for (const [id,t,parent] of [['221020701','4130103'],['211040100','6300001','5100001'],['211040101','6300002','7130102']]) {
  const r=await make(id);
  if(parent){
    react(r,actor(r,parent));
    for(let i=0;i<mobActionDuration(template(r,parent).actions.die1);i+=20)stepMobSimulation(r);
  }
  const m=actor(r,t),tp=template(r,t);
  assert.equal(tp.artworkId,parent?'6300000':t);
  assert.equal(tp.actions.skill1,undefined);
  assert.deepEqual(tp.skillBindings,[]);
  assert.equal(m.skill.cast,null);
  assert.equal(m.action,'move');
  if(parent)assert.equal(m.summon.owner,actor(r,parent).instanceId);
  assert.equal(actor(recover(r),t).skill.cast,null);
}
console.log('08 three no-slot templates including real successor spawns');
{
  const r=await make('222010000'),m=actor(r,'4230300');
  engage(r,m);
  function advance(dx) {
    const {intents}=decide(r,offset(r,m,dx));
    stepMobSimulation(r,20,{combatIntents:intents});
    validateMapRuntime(r);
  }
  advance(m.motion.direction*180);
  assert.equal(m.action,'chase');
  assert.equal(actor(recover(r),m.templateId).action,'chase');
  assert.equal(actor(recover(r,{playerSessionToken:'other'}),m.templateId).action,'move');
  advance(1);
  assert.equal(m.action,'stand');
  advance(m.motion.direction*180);
  assert.equal(m.action,'chase');
  assert.equal(m.actionElapsedMs,20);
  react(r,m,false);
  assert.equal(m.action,'hit1');
  assert.equal(selectMobContactFrame(r.plan,m).action,'hit1');
  for(let i=0;i<mobActionDuration(template(r,m.templateId).actions.hit1);i+=20)advance(180);
  assert.equal(m.action,'move');
  assert.equal(m.actionElapsedMs,0);
  advance(180);
  assert.equal(m.action,'chase');
  assert.equal(m.actionElapsedMs,20);
  console.log('10 chase/stand/chase/hit/exit/advance and context switch');
}
{
  const r=await make('200060000'),m=r.mobs.find(m=>m.placementId==='200060000:0');
  for(let i=0;i<43;i++)stepMobSimulation(r);
  const wall=r.plan.footholdCollisionPlan.segments.find(s=>s.id===88);
  const floor=r.plan.footholdCollisionPlan.segments.find(s=>s.id===177);
  const left=mobPosition(r.plan,m),right=offset(r,m,348);
  const {sp,radius}=template(r,m.templateId).ordinaryAttacks[0].geometry;
  assert.ok(right.worldX+mainRect.left-left.worldX>Math.abs(sp[0])+radius);
  assert.equal(wall.x1,wall.x2);
  assert.ok(left.worldX<wall.x1 && wall.x1<right.worldX);
  assert.ok(wall.y1>left.worldY && left.worldY>wall.y2);
  assert.ok(floor.x1<right.worldX && floor.x2>right.worldX);
  assert.equal(floor.y1,right.worldY);
  assert.equal(floor.y2,right.worldY);
  decide(r,{...right,supportId:floor.id});
  assert.deepEqual(m.ai.target,context);
  attack(r,right);
  assert.equal(m.ordinaryAttack,null);
  console.log('17 weighted acquisition across vertical segment',wall.id);
}

for(const age of [1,14,27]){
  for(const effect of ['stunMs','freezeMs']) {
    const r=await make('220010000'),m=actor(r,'3000005');
    engage(r,m);
    const origin=mobPosition(r.plan,m);
    const {intents}=decideMobCombat(r,{context,protectionActive:false,player:{
      ...offset(r,m,0,-40),facing:'left',mainRect:{left:-5,top:-20,right:5,bottom:0}}});
    stepMobSimulation(r,20,{combatIntents:intents});
    for(let i=1;i<age;i++)stepMobSimulation(r);
    assert.equal(m.motion.air.tick,age);
    const prior=recover(r);
    applyMobCombatReaction(r.plan,m,{eventId:'lock',targetInstanceId:m.instanceId,action:'hit1',
      restart:true,direction:1,recoil:'clear',terminal:false,clearTargetEffects:false,[effect]:1000},1,context);
    const saved=recover(r);
    for(let i=age;i<28;i++){
      for(const copy of [r,prior,saved])stepMobSimulation(copy);
      assert.deepEqual(mobPosition(r.plan,m),mobPosition(prior.plan,actor(prior,m.templateId)));
      assert.deepEqual(mobPosition(r.plan,m),mobPosition(saved.plan,actor(saved,m.templateId)));
    }
    assert.equal(m.motion.air,undefined);
    assert.deepEqual(mobPosition(r.plan,m),origin);
    assert.equal(m.combat[effect],1000-(28-age)*20);
    assert.deepEqual(captureSnapshot(r),captureSnapshot(saved));
  }
}
console.log('13 jump stun/freeze persisted through 3 landing phases and snapshot');
