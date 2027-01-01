// Only 4240000/attack1 and 4230119/attack1. No build, publishing or game launch.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import batches from '../../../../projects/world-travel/scripts/m10/maps.json' with {type:'json'};
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareMobAdditions} from '../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {createMapInstanceAllocator,createMapRuntime,mobPosition} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction,finishMobOrdinaryOccupancy} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {createMobOrdinaryFeedback,stepMobOrdinaryFeedback} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-feedback.mjs';
import {createMobOrdinaryFeedbackProjection} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-ordinary-feedback-projection.mjs';
import {particleBounds} from '../../../../src/presentation/components/ms-skill-visual/src/validate.mjs';

const [stageDir, heliosRoot] = process.argv.slice(2);
assert.ok(stageDir, 'Expected WT installation, optionally a prairie source directory for r5');
const gameRoot = fileURLToPath(new URL('../../../../projects/world-travel',import.meta.url));
const stage = await readInstalledBundle(stageDir);
const entries = new Map(stage.content.map(r=>[r.namespace+'/'+r.key,r]));
const read = (ns,key)=>decodeEntry(entries.get(ns+'/'+key));
const content = {record:async (_,ns,key)=>({value:read(ns,key)})};
const selected = new Set(['4230119','4240000']);
const fields = batches[2].map(id=>read('struct.AdventureFieldPlan','map'+id))
  .filter(f=>f.mobPlan.templates.some(t=>selected.has(t.templateId)));
const patch = heliosRoot && await prepareMobAdditions({gameRoot,heliosRoot,fields,content:entries});
const context = {playerId:'player:adventure',playerSessionToken:'visual-probe',sceneEpoch:1,contextRevision:0};
const summary = Object.fromEntries([...selected].map(id=>[id,{maps:[],placements:0,casts:0}]));
let peak = 0;
function trial(plan, id, facing, visual, interruptAt) {
  const runtime = createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:17});
  const mob = runtime.mobs.find(m=>m.templateId===id);
  // The current heading wins when both attack orientations overlap.
  // Exercise both artwork directions by setting the caster and the target.
  if (mob.motion.kind==='ground') mob.motion.direction=facing==='left'?-1:1;
  if (mob.motion.kind==='free') mob.motion.facing=facing;
  const origin = mobPosition(plan,mob);
  const target = {worldX:origin.worldX+(facing==='left'?-180:180),worldY:origin.worldY-5};
  const player = {targetId:context.playerId,frame:{facing:'right',mainRect:{left:-5,top:-25,right:5,bottom:0},contactRects:[]},
    motion:{previous:target,current:target,discontinuous:false},numberAnchor:null};
  mob.ai.target={...context};
  mob.ai.aggroRemainingMs=12000;
  if (id==='4240000') mob.skill.ordinaryFirst=true;
  let feedback = createMobOrdinaryFeedback(runtime);
  const projection = createMobOrdinaryFeedbackProjection();
  const trace=[], hits=[], visible=[];
  let last;
  for (let at=0;at<=1820;at+=20) {
    if (at) stepMobSimulation(runtime);
    if (at===interruptAt) applyMobCombatReaction(plan,mob,{eventId:'stun',targetInstanceId:mob.instanceId,
      action:'hit1',restart:true,direction:1,recoil:'clear',terminal:false,clearTargetEffects:false,stunMs:1000},1,context);
    const tick=at/20;
    const ordinary=stepMobOrdinaryAttacks(runtime,{context,tick,player,geometryRevision:0,ready:true,
      ordinaryPrepared:true,travelPending:false});
    if (!at) {
      assert.equal(ordinary.starts[0]?.sourceInstanceId,mob.instanceId);
      assert.equal(mob.ordinaryAttack.facing,facing);
    }
    finishMobOrdinaryOccupancy(plan,mob);
    feedback=stepMobOrdinaryFeedback(feedback,runtime,{ordinary,player,tick});
    if (ordinary.candidates.length) hits.push(at);
    trace.push(structuredClone({action:mob.action,ball:mob.projectile,ordinary,draws:runtime.skillRandom}));
    if (!visual) continue;
    const ticket=projection.prepare(feedback,runtime);
    const node=ticket.output.nodes.find(n=>n.key.endsWith(id==='4240000'?':effect':':ball'));
    if (node) {
      visible.push(at);
      if (!last) assert.deepEqual(projection.prepare(feedback,runtime).output,ticket.output);
      else assert.equal(node.data,last.data);
      last=node;
      assert.equal(node.attrs.facing,facing);
      if (id==='4240000') {
        assert.equal(ticket.output.nodes.length,1);
        assert.equal(node.attrs['elapsed-ms'],String(at));
        assert.equal(node.data.clip.particles.sprites.length,100);
        assert.ok(node.data.clip.particles.sprites.every(s=>s.alpha>=128 && s.alpha<=191));
        const box=particleBounds(node.data.clip);
        peak=Math.max(peak,box.width*box.height);
      } else {
        assert.equal(node.attrs['elapsed-ms'],String(at-500));
        assert.equal(node.data.clip.rotatePeriod,200);
        assert.equal(node.data.clip.sourceFacing,facing);
        const {origin,direction}=mob.projectile;
        const radius=plan.templates.find(t=>t.templateId===id).ordinaryAttacks[0].projectile.maxDistance;
        const x=Math.trunc(origin.worldX+direction.x*radius)-origin.worldX;
        const y=Math.trunc(origin.worldY+direction.y*radius)-origin.worldY;
        assert.equal(node.data.clip.rotateStartTurns,Math.atan2(-y,-x)/(2*Math.PI));
      }
    }
    ticket.commit();
  }
  assert.equal(hits.length,1);
  if (id==='4240000') {
    assert.deepEqual(hits,[600]);
    if (visual) assert.deepEqual(visible,interruptAt<=1160 ? [] : Array.from({length:33},(_,i)=>1160+i*20));
  } else if (visual) {
    assert.equal(visible[0],500);
    assert.ok(visible.length>10);
  }
  return trace;
}
for (const raw of fields) {
  const field = patch ? patch.apply(raw) : raw;
  assert.ok(field.mobAttackVisuals?.length);
  const bare = {...field};
  delete bare.mobAttackVisuals;
  const previous = (await prepareSkillField(bare,content)).mobPlan;
  const prepared = await prepareSkillField(field,content);
  const plan = prepared.mobPlan;
  assert.notEqual(plan.compatibilityStamp,previous.compatibilityStamp);
  assert.equal((await prepareSkillField(prepared,content)).mobPlan,plan);
  const changed=structuredClone(field.mobAttackVisuals);
  if (changed[0].scatter) changed[0].scatter.count++;
  else changed[0].rotatePeriod++;
  await assert.rejects(prepareSkillField({...field,mobAttackVisuals:changed},content),/unreviewed mob attack visual/);
  for (const {templateId:id} of field.mobAttackVisuals) {
    summary[id].maps.push(field.mapId);
    summary[id].placements+=plan.placements.filter(p=>p.templateId===id).length;
    if (!summary[id].casts) for (const facing of ['left','right']) {
      assert.deepEqual(trial(plan,id,facing,true),trial(previous,id,facing,false));
      if (id==='4240000') for (const at of [1140,1160,1180]) trial(plan,id,facing,true,at);
      summary[id].casts++;
    }
  }
}
assert.deepEqual([...selected].map(id=>[summary[id].maps.length,summary[id].placements,summary[id].casts]),
  [[5,104,2],[4,9,2]]);
console.log(JSON.stringify({summary,peakScatterPixels:peak}));
