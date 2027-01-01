/** Targeted WT observations. Only the listed fields are prepared in memory. */
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';
import {groundColumns} from '../../../../src/simulation/contact/ground-areas.mjs';
import {ordinaryPlayerWorldRect} from '../../../../src/simulation/contact/contact-geometry.mjs';
import {createMovementState,stepMovement} from '../../../../src/simulation/movement/movement-sim.mjs';
import {stepLandMovementWithRope} from '../../../../src/simulation/movement/movement-rope.mjs';
import {createWaterMovementState} from '../../../../src/simulation/movement/movement-water.mjs';
import {movementIntentFromHeld} from '../../../../src/simulation/movement/movement-intent.mjs';
import {createIncomingHitState} from '../../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactRandom, createContactRandomSequence} from '../../../../src/simulation/contact/contact-random.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareMobAdditions} from '../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapRuntime, createMapInstanceAllocator, mobPosition, validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {applyMobCombatReaction, beginMobOrdinaryOccupancy} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {prepareMobIncomingTick, stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {groundAttackSources, targetFooting} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/ground-attack.mjs';

const [stageDir, m11Payload, heliosRoot] = process.argv.slice(2);
assert.ok(stageDir && m11Payload, 'Expected WT and M11 installations, or M11 payload and regional inputs');
const gameRoot = fileURLToPath(new URL('../../../../projects/world-travel', import.meta.url));
const context = {playerId:'player:adventure',playerSessionToken:'footing',sceneEpoch:1,contextRevision:0};
const observed = new Set();
const gates = {ready:true,ordinaryPrepared:true,travelPending:false};
const source = (r,id) => r.mobs.find(m => m.templateId === id);
function react(r,m,kind) {
  const terminal = kind === 'die';
  applyMobCombatReaction(r.plan,m,{eventId:'check:'+kind,targetInstanceId:m.instanceId,
    action:terminal?'die1':'hit1',restart:true,direction:1,recoil:kind==='recoil'?'replace':'clear',
    terminal,clearTargetEffects:terminal,...(kind==='stun' && {stunMs:400})},terminal?3:1,context);
}
function cast(plan,id,parent) {
  const r = createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});
  if (parent) {
    react(r,source(r,parent),'die');
    for (let i=0; !source(r,id) && i<150; i++) stepMobSimulation(r);
  }
  const mob = source(r,id);
  assert.ok(mob, id);
  const origin = mobPosition(plan,mob);
  const point = {worldX:origin.worldX-10, worldY:origin.worldY};
  const player = {targetId:context.playerId,frame:{facing:'left',mainRect:{left:-5,right:5,top:-20,bottom:0},contactRects:[]},
    motion:{previous:point,current:point,discontinuous:false},numberAnchor:point};
  mob.ai.target = {...context};
  mob.ai.aggroRemainingMs = plan.ordinaryPolicy.aggroLeaseMs;
  beginMobOrdinaryOccupancy(plan,mob,0,'left');
  const release = plan.templates.find(t => t.templateId===id).ordinaryAttacks[0].releaseAgeMs;
  assert.equal(release,Math.ceil(groundAttackSources[id][1]/20)*20);
  const stand = {...point,medium:'land',grounded:true,contact:{footholdId:1},mode:'stand'};
  const air = {...point,medium:'land',grounded:false,contact:null,mode:'jump'};
  assert.equal(targetFooting(stand,point),true);
  assert.equal(targetFooting(air,point),false);
  for (const uncertain of [undefined,{...air,worldY:point.worldY+1},{...air,medium:'water'},
    {...air,mode:'rope'},{...air,ropeContact:{}},{...stand,contact:null}]) assert.equal(targetFooting(uncertain,point),null);
  return {r,mob,player,origin,release,stand,air};
}

function timeline(plan,id,parent,kind,offset=0) {
  const {r,mob,player,origin,release,stand,air} = cast(plan,id,parent);
  const hits = [];
  for (let t=20; t<=release+20; t+=20) {
    stepMobSimulation(r);
    // Same as WT's phase order. Outgoing player effects precede incoming arbitration.
    if (t===release+offset && ['die','stun','recoil'].includes(kind)) react(r,mob,kind);
    let movement = stand;
    if (kind==='unknown') movement=undefined;
    if (kind==='climb' && t===release) movement={...air,mode:'climb',
      ropeContact:{ropeId:1,x:air.worldX,y1:air.worldY-50,y2:air.worldY+10}};
    if (kind==='swim' && t===release) movement={...air,medium:'water',mode:'swim'};
    if ((kind==='jump' || kind==='fall') && t===release+offset) movement={...air,mode:kind};
    const result = stepMobOrdinaryAttacks(r,{context,tick:t/20,geometryRevision:0,player,...gates},movement);
    if (kind!=='recoil') assert.deepEqual(mobPosition(plan,mob),origin);
    for (const hit of result.candidates) if (hit.sourceInstanceId===mob.instanceId) hits.push(t);
    if (t===release && (kind==='jump' || kind==='fall')) assert.equal(mob.ordinaryAttack.releaseResolved,true);
  }
  const dodged = plan.mobGroundAttacks?.includes(id) && ['jump','fall','climb','swim'].includes(kind) && offset===0;
  const cancelled = (kind==='stun'||kind==='die') && offset<=0;
  assert.deepEqual(hits,dodged || cancelled ? [] : [release],id+' '+kind+' '+offset);
  validateMapRuntime(r);
}

function adjudicate(plan, airborne) {
  const {r,player,release,stand,air} = cast(plan,'5130104');
  const state = createIncomingHitState({context,admission:'ready',resultRandom:createContactRandomSequence({id:'result',words:[0]}),
    jitterRandom:createContactRandom({id:'jitter',seed:7})});
  for (let t=20; t<=release; t+=20) stepMobSimulation(r);
  const draft = prepareMobIncomingTick(r,state,{context,player,movement:airborne?air:stand,candidates:[],
    tick:state.nextTick,geometryRevision:state.geometryRevision,eventSequence:state.eventSequence,...gates});
  assert.equal(draft.ordinary.candidates.length,airborne?0:1);
  assert.equal(draft.state.resultRandom.cursor,airborne?0:1);
  assert.equal(draft.outcome?.kind ?? null,airborne?null:'miss');
  draft.commitSources();
}

function playerJump(plan, legacy, physics) {
  const {origin} = cast(plan,'5130104');
  const terrain = plan.footholdCollisionPlan;
  const start = createMovementState({...origin,segments:terrain.segments});
  assert.ok(start.grounded);
  const trace = [start];
  for (let i=0;i<75;i++) {
    const next = stepMovement(trace.at(-1),movementIntentFromHeld(i?[]:['jump']),terrain,physics,{jumpPressed:i===0});
    trace.push(next);
    if (next.grounded) break;
  }
  assert.equal(trace[1].mode,'jump');
  assert.equal(trace.at(-2).mode,'fall');
  assert.equal(trace.at(-1).grounded,true);
  const grabs=[0,1].map(l=>{
    const segments=[{stableId:'test:'+l,sourceOrder:0,x:start.worldX,y1:start.worldY-50,y2:start.worldY+10,
      l,uf:0,page:4,id:1}];
    const movement=stepLandMovementWithRope(start,{up:true},terrain,{segments},physics,{},stepMovement);
    assert.equal(movement.mode,'climb');
    assert.equal(movement.ropeContact.l,l);
    return movement;
  });
  for (const movement of [start,trace[1],trace.at(-2),trace.at(-1),...grabs,createWaterMovementState(start)]) {
    for (const sourcePlan of [legacy,plan]) {
      const {r,player,release} = cast(sourcePlan,'5130104');
      const point = {worldX:movement.worldX,worldY:movement.worldY};
      player.motion = {previous:point,current:point,discontinuous:false};
      for (let t=20;t<=release;t+=20) stepMobSimulation(r);
      const result = stepMobOrdinaryAttacks(r,{context,tick:release/20,geometryRevision:0,player,...gates},movement);
      assert.equal(result.candidates.length,sourcePlan===legacy || movement.grounded ? 1 : 0);
    }
  }
  console.log('Player support at standing, takeoff, last airborne and landing ticks',0,1,trace.length-2,trace.length-1);
}

// Hold one target in the circle, at the bullet origin or in one valid ground
// column. Each comparison changes only the outgoing reaction and its timing.
function otherFamily(plan,id,family) {
  const def = plan.templates.find(t=>t.templateId===id).ordinaryAttacks[0];
  assert.equal(def.sourceType,family);
  for (const kind of ['die','stun','recoil']) for (const offset of [-20,0,20]) {
    const r = createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});
    const mob = source(r,id), origin = mobPosition(plan,mob);
    const areas = family===3 ? groundColumns(plan.footholdCollisionPlan.segments,origin.worldX,origin.worldY,
      def.geometry).filter(Boolean).slice(0,1) : undefined;
    const point = areas ? areas[0] : {worldX:origin.worldX+def.geometry.sp[0],worldY:origin.worldY+def.geometry.sp[1]};
    assert.ok(point);
    const player = {targetId:context.playerId,frame:{facing:'left',mainRect:{left:-12,right:12,top:-12,bottom:12},contactRects:[]},
      motion:{previous:point,current:point,discontinuous:false},numberAnchor:point};
    mob.ai.target = {...context};
    mob.ai.aggroRemainingMs = plan.ordinaryPolicy.aggroLeaseMs;
    beginMobOrdinaryOccupancy(plan,mob,0,'left',areas,ordinaryPlayerWorldRect(player));
    const hits = [];
    for (let t=20; t<=def.releaseAgeMs+20; t+=20) {
      stepMobSimulation(r);
      if (t===def.releaseAgeMs+offset) react(r,mob,kind);
      const result = stepMobOrdinaryAttacks(r,{context,tick:t/20,geometryRevision:0,player,...gates},
        {...point,medium:'land',mode:'jump',grounded:false,contact:null});
      for (const hit of result.candidates) if (hit.sourceInstanceId===mob.instanceId) hits.push(t);
    }
    assert.deepEqual(hits,kind==='recoil'||offset>0 ? [def.releaseAgeMs] : [],id+' '+kind+' '+offset);
    assert.equal(mob.projectile,null);
    validateMapRuntime(r);
  }
  console.log('Interruption controls',id,def.sourceType,def.releaseAgeMs);
}

async function check(payload,cases) {
  const entries = new Map(payload.content.map(e => [e.namespace+'/'+e.key,e]));
  const read = (ns,key) => decodeEntry(entries.get(ns+'/'+key));
  const content = {record:async (_,ns,key) => ({value:read(ns,key)})};
  if (cases['211010000']) {
    for (const [id,tid,family] of [['200010111','5120001',1],['200010000','3230200',2],['220070301','8143000',3]]) {
      const field = read('struct.AdventureFieldPlan','map'+id);
      otherFamily((await prepareAdventureField(field,content)).mobPlan,tid,family);
    }
  }
  const fields = Object.keys(cases).map(id => read('struct.AdventureFieldPlan','map'+id));
  const additions = heliosRoot && await prepareMobAdditions({gameRoot,heliosRoot,victoriaRoot:heliosRoot,fields,content:entries});
  for (const field of fields) {
    const upgraded = additions ? additions.apply(field) : field;
    const plan = (await prepareAdventureField(upgraded,content)).mobPlan;
    assert.notEqual(field.mobPlan.compatibilityStamp,plan.compatibilityStamp);
    assert.deepEqual(plan.mobGroundAttacks,upgraded.mobGroundAttacks);
    for (const [id,parent] of cases[field.mapId]) {
      assert.ok(plan.mobGroundAttacks.includes(id));
      for (const kind of ['stand','jump','fall','unknown','climb','swim']) timeline(plan,id,parent,kind);
      observed.add(id);
    }
    if (field.mapId==='211010000') {
      const legacy=(await prepareAdventureField({...field,mobGroundAttacks:undefined},content)).mobPlan;
      assert.equal(legacy.mobGroundAttacks,undefined);
      timeline(legacy,'5130104',null,'jump');
      playerJump(plan,legacy,field.movementConfig);
      for (const kind of ['jump','die','stun','recoil']) for (const offset of [-20,0,20])
        if (kind!=='jump'||offset!==0) timeline(plan,'5130104',null,kind,offset);
      for (const airborne of [true,false]) adjudicate(plan,airborne);
      await assert.rejects(prepareAdventureField({...upgraded,mobGroundAttacks:['4230300']},content),/unreviewed ground attack/);
    }
    console.log(field.mapId,plan.mobGroundAttacks.join(', '));
  }
}
await check(await readInstalledBundle(stageDir), {
  '211010000':[['5130104']], '211030000':[['5140000']], '211040100':[['6300000'],['6300001','5100001']],
  '211040101':[['7130102'],['6300002','7130102']], '220060100':[['6300100'],['6400100']], '221020701':[['4130103']],
});
await check(heliosRoot ? await readPayload(m11Payload) : await readInstalledBundle(m11Payload),
  {'100000005':[['6130101']], '105070002':[['6300005']]});
assert.deepEqual([...observed].sort(),Object.keys(groundAttackSources).sort());
console.log('WT footing, interruption, old-package and incoming arbitration checks passed');
