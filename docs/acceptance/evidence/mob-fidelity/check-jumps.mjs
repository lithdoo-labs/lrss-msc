/** Selected WT jump templates and four authored gaps. No installation or player input. */
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {contentVersionOf} from '../../../../src/content/identity/hash.mjs';
import {compressFields,decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {packMobFrames,expandMobFrames} from '../../../../projects/world-travel/scripts/m11/mob-frames.mjs';
import {prepareMobAdditions} from '../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {validateFieldPlan} from '../../../../projects/world-travel/systems/adventure-map/map/field-plan-model.mjs';
import {activeMobs,captureSnapshot,createMapInstanceAllocator,createMapRuntime,mobPosition,restoreSnapshot,
  validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {decideMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {selectMobContactFrame} from '../../../../projects/world-travel/systems/adventure-map/combat/contact/contact-frame-selection.mjs';
import {mobDynamicOrderKeys} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/world-depth-plan.mjs';
import {createMobVisualAllocator} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-visual-identity.mjs';
import {buildMobProjection} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs';

const [stage,candidate,heliosRoot,victoriaRoot=heliosRoot] = process.argv.slice(2);
assert.ok(stage && candidate && heliosRoot, 'Expected WT stage, M11 candidate and local probe inputs');
const gameRoot = fileURLToPath(new URL('../../../../projects/world-travel/',import.meta.url));
const context = {playerId:'player:adventure',playerSessionToken:'jump',sceneEpoch:1,contextRevision:0};
const wt = ['220010000','211010000','200010100','221040000','221040300','221030300','221021200','200020000',
  '220010100','220011000','211020000','200070000','200010111','200010121','200010131','211030000','200010300'];
const m11 = ['104040002','101030001','100040102','101030105','105090100','100030000','105060100',
  '110010000','103000104','100000005','100010000','103000101','105050000','101030405','104010001',
  '110030000','101040003','105070002','102020300','103030200'];
const gaps = new Map([['101030001',[13,12]],['100040102',[6,7]],['101030105',[14,8]],['105090100',[7,14]]]);
const adopted = new Set(), jumped = new Set();
const runtimeFor = plan => createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});

function projection(r, depth) {
  const ids = activeMobs(r).map(m => m.instanceId);
  const scene = createMobVisualAllocator().createScene(1), res = scene.prepareBindings(ids);
  scene.commitBindings(res);
  assert.equal(mobDynamicOrderKeys(r.plan,captureSnapshot(r),depth,res.bindings).length,ids.length);
  return buildMobProjection({plan:r.plan,runtime:r,sceneEpoch:1,bindings:res.bindings,
    ranks:Object.fromEntries(ids.map((id,i)=>[id,i+1]))}).nodes;
}

function tick(r,player) {
  const {intents} = decideMobCombat(r,{context,player,protectionActive:false});
  stepMobSimulation(r,20,{combatIntents:intents});
}

function cross(plan,depth,[from,to]) {
  const r = runtimeFor(plan), find = (r,index) => r.mobs.find(m=>m.placementId===plan.mapId+':'+index);
  const actor = find(r,from), target = find(r,to);
  const {worldX,worldY} = mobPosition(plan,target), start = mobPosition(plan,actor);
  const player = {worldX,worldY,facing:'left',mainRect:{left:-5,top:-20,right:5,bottom:0}};
  actor.ai.target = {...context};
  actor.ai.aggroRemainingMs = plan.ordinaryPolicy.aggroLeaseMs;
  let approach = 0;
  while (!actor.motion.air && approach++ < 120) tick(r,player);
  assert.equal(actor.action,'jump',plan.mapId);
  assert.equal(selectMobContactFrame(plan,actor).action,'jump');
  jumped.add(actor.templateId);
  const paused = captureSnapshot(r);
  const copy = restoreSnapshot(plan,paused,{combatContext:context});
  assert.equal(copy.kind,'restored',copy.reason);
  assert.deepEqual(projection(r,depth),projection(copy.runtime,depth));
  let duration = 1;
  while (actor.motion.air && duration++ < 150) { tick(r,player); tick(copy.runtime,player); }
  assert.ok(!actor.motion.air && actor.motion.crossings?.length===1);
  assert.equal(actor.motion.routeId,target.motion.routeId);
  const end = mobPosition(plan,actor);
  assert.notEqual(start.supportId,end.supportId);
  assert.deepEqual(captureSnapshot(copy.runtime),captureSnapshot(r));
  const broken = structuredClone(captureSnapshot(r));
  delete find(broken,from).motion.crossings;
  assert.equal(restoreSnapshot(plan,broken,{combatContext:context}).kind,'invalid-snapshot');
  projection(r,depth);
  console.log(plan.mapId,actor.templateId,from,to,start.supportId,end.supportId,(approach-1)*20,duration*20);
}

async function verify(bundle,ids) {
  const entries = new Map(bundle.content.map(e=>[e.namespace+'/'+e.key,e]));
  const reader = {record:async(_,ns,key)=>({value:decodeEntry(entries.get(ns+'/'+key))})};
  const fields = ids.map(id=>decodeEntry(entries.get('struct.AdventureFieldPlan/map'+id)));
  const additions = await prepareMobAdditions({gameRoot,heliosRoot,victoriaRoot,fields,content:entries});
  const records = fields.map(field=>({namespace:'struct.AdventureFieldPlan',key:'map'+field.mapId,
    body:Buffer.from(JSON.stringify(additions.apply(field))).toString('base64')}));
  // Exercise the shipping field envelope and M11 image grouping on this slice.
  const gzip = compressFields(records,false);
  const payload = {presentation:{scripts:[]},content:[...records,...additions.resources]};
  const packed = packMobFrames(payload);
  const unpacked = expandMobFrames(payload).content;
  const png = new Map(unpacked.filter(e=>e.namespace==='resource.Mob').map(e=>[e.key,Buffer.from(e.body,'base64')]));
  for (const entry of unpacked.filter(e=>e.namespace==='struct.AdventureFieldPlan')) {
    const raw = decodeEntry(entry);
    const {mobPlan:plan,worldDepthPlan:depth} = validateFieldPlan(await prepareAdventureField(raw,reader));
    const r = runtimeFor(plan);
    for (const t of plan.templates.filter(t=>t.actions.jump)) {
      const tid = t.templateId;
      adopted.add(tid);
      const clip = t.actions.jump;
      assert.equal(clip.frames.length,1);
      const [{resource,durationMs}] = clip.frames;
      assert.equal(contentVersionOf(png.get(resource.key)),resource.contentVersion);
      assert.equal(clip.playback.mode,durationMs===null?'freeze-first':'loop');
      if (jumped.has(tid)) continue;
      const trial = runtimeFor(plan), mob = trial.mobs.find(m=>m.templateId===tid);
      if (!mob) continue; // Some maps preload a template only for later summons.
      const {worldX,worldY} = mobPosition(plan,mob);
      mob.ai.target = {...context};
      mob.ai.aggroRemainingMs = plan.ordinaryPolicy.aggroLeaseMs;
      tick(trial,{worldX,worldY:worldY-40,facing:'left',mainRect:{left:-5,top:-20,right:5,bottom:0}});
      if (mob.action==='jump') {
        assert.ok(selectMobContactFrame(plan,mob).mainRect);
        assert.equal(projection(trial,depth)[trial.mobs.indexOf(mob)].children[0].attrs.action,'jump');
        jumped.add(tid);
      }
    }
    validateMapRuntime(r);
    if (gaps.has(plan.mapId)) cross(plan,depth,gaps.get(plan.mapId));
  }
  console.log({maps:ids.length,templates:adopted.size,jumped:jumped.size,packedFrames:packed.frames,
    bytes:packed.frameBytes,storedFieldBytes:gzip.storedBytes});
}
await verify(await readInstalledBundle(stage),wt);
assert.equal(adopted.size,25);
await verify(await readPayload(candidate),m11);
assert.equal(adopted.size,60);
assert.deepEqual([...adopted].filter(id=>!jumped.has(id)),[]);
