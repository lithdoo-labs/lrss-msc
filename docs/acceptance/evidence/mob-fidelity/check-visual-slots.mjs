/** Focused P5 / P14: seven actors on their fifteen M8.6 maps, including shared casts. */
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {contentVersionOf} from '../../../../src/content/identity/hash.mjs';
import {expandMobFrames} from '../../../../projects/world-travel/scripts/m11/mob-frames.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {mapDefinitions} from '../../../../projects/world-travel/systems/adventure-map/hosts/logical-definitions.mjs';
import {createMapInstanceAllocator, createMapRuntime, captureSnapshot, restoreSnapshot, mobPosition,
  validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction, finishMobSkill} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {selectMobContactFrame} from '../../../../projects/world-travel/systems/adventure-map/combat/contact/contact-frame-selection.mjs';
import {projectCasterEffects} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {mobAppearance} from '../../../../projects/world-travel/systems/adventure-map/presentation/appearance-definitions.mjs';
import {createMapSession, MAP_SESSION_DEFAULT_CONFIG} from '../../../../projects/world-travel/systems/adventure-map/map/map-session.mjs';
import {applySceneEpochToRenderRoot} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/portal-scene-epoch.mjs';
import {collectSounds} from '../../../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs';

const [installation, overlay] = process.argv.slice(2);
const source = expandMobFrames(await readInstalledBundle(installation));
const records = new Map(source.content.map(e => [e.namespace + '/' + e.key, e]));
const read = (ns,key) => decodeEntry(records.get(ns + '/' + key));
const reader = {record:async (_, ns, key) => ({value:read(ns,key)})};
const expected = {
  '3000001': [[110,1], [123,1]], '4230106': [[103,1]], '5100004': [[124,4]],
  '5120000': [[101,2]], '6300000': [[100,1], [102,1]], '8150100': [[101,2], [127,3]],
  '9410051': [[101,2], [127,3]],
};
const maps = ['200020000','200030000','200040000','200050000','200060000','200070000','200080000',
  '222010201','222010300','222010310','211040100','211040101','211040200','230040400','230030200'];
const context = {playerId:'player:adventure', playerSessionToken:'slots', sceneEpoch:1, contextRevision:0};
const start = plan => createMapRuntime(plan, createMapInstanceAllocator(), {combatContext:context, skillSeed:5});
const find = (r,t) => r.mobs.find(m => m.templateId === t);
const icons = (r,m) => projectCasterEffects(r).filter(e => e.effect.effectClass === 'status' &&
  e.effect.owner.instanceId === m.instanceId && e.node.data.clip.frames.length === 1);
const castFx = r => projectCasterEffects(r).find(e => e.node.key.startsWith('m86:caster:'));
const target = mob => {
  mob.ai.target = {...context};
  mob.ai.aggroRemainingMs = 12000;
};
function advance(r, m, travelPending = false) {
  const {worldX, worldY} = mobPosition(r.plan,m), point = {worldX,worldY};
  const player = {targetId:context.playerId, numberAnchor:null, frame:{facing:'left',
    mainRect:{left:-2,top:-8,right:2,bottom:0}, contactRects:[]},
    motion:{previous:point,current:point,discontinuous:false}};
  stepMobSimulation(r);
  const result = stepMobOrdinaryAttacks(r,{context,tick:r.simulationTimeMs/20,geometryRevision:0,
    player,ready:true,ordinaryPrepared:false,travelPending});
  validateMapRuntime(r);
  return result.skillReleases;
}
function resume(r) {
  const copy = restoreSnapshot(r.plan,captureSnapshot(r),{combatContext:context});
  assert.equal(copy.kind,'restored',copy.reason);
  return copy.runtime;
}

function sessionStart(field) {
  const session = createMapSession(MAP_SESSION_DEFAULT_CONFIG);
  const player = field.fieldState.player;
  const entry = session.prepare(field,applySceneEpochToRenderRoot(field.root,1),player,1,0,undefined,context,
    {plan:field.mobPlan,generation:1,seed:5});
  session.publish(entry,()=>{});
  const {runtime} = session.active;
  function project() {
    const effects = projectCasterEffects(runtime).map(e=>e.effect);
    session.project(player,effects);
    const state = session.active;
    for (const effect of effects) {
      const owner = state.bindings[effect.owner.instanceId].hostKey;
      assert.ok(Number(state.ranks.ranks[effect.key]) > Number(state.ranks.ranks[owner]));
    }
    const ranks = effects.map(e=>state.ranks.ranks[e.key]);
    assert.equal(new Set(ranks).size, ranks.length);
  }
  return {r:runtime,project};
}

function checkCast(field, id) {
  const {r,project} = sessionStart(field), m = find(r,id), plan = r.plan;
  const cues = [], sound = {cue:(group,tid,clip,serial)=>({group,tid,clip,serial})};
  const listen = () => collectSounds(cues,sound,r,mobPosition(plan,m),{skills:true});
  const template = plan.templates.find(t=>t.templateId === id);
  const [first,second] = template.skillBindings;
  target(m);
  assert.deepEqual(advance(r,m),[]);
  listen();
  assert.deepEqual(cues,[{group:'mob',tid:id,clip:'Skill1',serial:m.instanceId+':1'}]);
  assert.equal(m.action,'skill1');
  assert.equal(m.skill.cast.ageMs,0);
  assert.equal(m.skill.cooldownMs,first.cooldownMs);
  assert.equal(icons(r,m).length,0);
  const affected = id === '5100004';
  assert.equal(!!castFx(r),!affected);
  const seen = new Set();
  for (let age=0; age<first.bodyExitAgeMs; age+=20) {
    if (age===0 || age===20 || age===780 || age===800) project();
    const contact = selectMobContactFrame(plan,m);
    assert.equal(contact.action,'skill1');
    seen.add(contact.frameIndex);
    const frame = first.clips.body.frames[contact.frameIndex];
    assert.deepEqual(contact.mainRect,frame.contactFrame.mainRect);
    if (age === 780 && !affected) {
      const [last] = first.clips.effect.frames.slice(-1);
      assert.equal(castFx(r).node.attrs.opacity,last.alpha ? '51' : '255');
    }
    if (age === 800) assert.equal(castFx(r),undefined);
    const releases = advance(r,m);
    listen();
    assert.equal(cues.length,1);
    if (age === 0 && affected) assert.equal(releases[0].binding, first);
    else assert.deepEqual(releases,[]);
    if (age === 0 && !affected) {
      assert.equal(icons(r,m).length,1);
      assert.equal(m.skill.buffs?.[0]?.remainingMs ?? m.skill.selfBuffMs,30000);
    }
  }
  assert.equal(seen.size,first.clips.body.frames.length);
  assert.equal(m.skill.cast.ageMs,first.bodyExitAgeMs);
  finishMobSkill(plan,m);
  const restored = resume(r), copy = find(restored,id);
  assert.equal(copy.skill.cooldownMs,first.cooldownMs-first.bodyExitAgeMs);
  assert.equal(icons(restored,copy).length, first.family === 'selfBuff' && !second ? 1 : 0);
  if (second) {
    assert.equal(copy.skill.cursor,1);
    while (m.ai.cooldownRemainingMs > 0) advance(r,m);
    assert.equal(m.skill.cast.bindingIndex,1);
    listen();
    assert.equal(cues.length,2);
    assert.equal(cues[1].serial,m.instanceId+':2');
    assert.equal(m.skill.extraCooldowns[0],second.cooldownMs);
    assert.ok(m.skill.cooldownMs > 0);
    const releases = advance(r,m);
    project();
    if (id === '6300000') {
      assert.equal(releases.length,0);
      assert.deepEqual(m.skill.buffs.map(b=>b.index),[0,1]);
      const pair = icons(r,m);
      assert.equal(pair.length,2);
      const [a,b] = pair.map(e=>Number(e.node.attrs['world-x']));
      assert.equal(b-a,21);
      const [left,right] = pair.map(e=>e.node.data.clip.frames[0]);
      assert.equal((a - left.origin[0] + b - right.origin[0] + right.width)/2, mobPosition(plan,m).worldX);
      m.skill.buffs[0].remainingMs=20;
      advance(r,m);
      assert.equal(icons(r,m).length,1);
      assert.equal(Number(icons(r,m)[0].node.attrs['world-x']),mobPosition(plan,m).worldX);
    } else {
      assert.equal(releases[0].binding,second);
      assert.equal(icons(r,m).length,1);
    }
  }
  applyMobCombatReaction(plan,m,{eventId:'death:'+m.instanceId,targetInstanceId:m.instanceId,
    action:'die1',restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,context);
  assert.equal(projectCasterEffects(r).length,0);
  const pending = start(plan), interrupted = find(pending,id);
  target(interrupted);
  advance(pending,interrupted);
  assert.deepEqual(advance(pending,interrupted,true),[]);
  assert.equal(icons(pending,interrupted).length,0);
}

function checkOverlap(field) {
  const {r,project} = sessionStart(field), plan = r.plan;
  const caster = find(r,'3000001');
  const moon = r.mobs.find(m=>m.placementId==='200080000:30');
  assert.equal(moon.templateId,'4230106');
  target(caster);
  target(moon);
  advance(r,caster);
  advance(r,caster);
  const [buff] = caster.skill.buffs;
  const {worldX:x,worldY:y} = mobPosition(plan,caster);
  const expected = r.mobs.filter(m=>{
    const p = mobPosition(plan,m);
    return m.action !== 'regen' && Math.abs(p.worldX-x)<=300 && Math.abs(p.worldY-y)<=200;
  }).map(m=>m.instanceId);
  assert.deepEqual([...buff.targets].sort(), expected.sort());
  assert.ok(expected.includes(moon.instanceId) && expected.length < r.mobs.length);
  const pair = icons(r,moon);
  assert.equal(pair.length,2);
  project();
  const starts = pair.map(({node})=>Number(node.attrs['world-x']) - node.data.clip.frames[0].origin[0]);
  assert.equal(starts[1] - starts[0], pair[0].node.data.clip.frames[0].width+2);
  // Both first casts have serial 1 and slot 0, but must use distinct order keys.
  assert.equal(new Set(pair.map(e=>e.effect.eventSequence ?? 0)).size,2);
  buff.remainingMs=20;
  advance(r,caster);
  project();
  assert.equal(icons(r,moon).length,1);
  assert.equal(icons(r,caster).length,0);
}

const used = new Set();
let count = 0, firstMap = true;
let patch;
if (overlay) {
  const {prepareVisualSlots} = await import('../../../../projects/world-travel/scripts/test-hub/mob-visual-slots.mjs');
  patch = await prepareVisualSlots(overlay,records);
  for (const entry of patch.resources) records.set(entry.namespace+'/'+entry.key,entry);
}
for (const id of maps) {
  const raw = read('struct.AdventureFieldPlan','map'+id);
  const ids = raw.mobPlan.templates.map(t=>t.templateId).filter(t=>expected[t]).sort();
  const field = patch ? {...raw,mobVisualSlots:ids.map(t=>patch.byTemplate.get(t))} : raw;
  assert.deepEqual(field.mobVisualSlots.map(row=>row.templateId),ids);
  const prepared = await prepareAdventureField(field,reader), plan = prepared.mobPlan;
  mapDefinitions(plan);
  const prior = {...field};
  delete prior.mobVisualSlots;
  const before = (await prepareAdventureField(prior,reader)).mobPlan;
  assert.notEqual(before.compatibilityStamp,plan.compatibilityStamp);
  assert.equal(restoreSnapshot(plan,captureSnapshot(start(before)),{combatContext:context}).kind,'invalid-snapshot');
  for (const row of field.mobVisualSlots) {
    const template = plan.templates.find(t=>t.templateId===row.templateId);
    const {templateId:t,skillBindings:bindings} = template;
    count += row.bindings.length;
    assert.deepEqual(bindings.map(b=>[b.skillId,b.level]),expected[t]);
    const appearance = mobAppearance(template);
    assert.equal(appearance.actions.skill1.frames.length,bindings[0].clips.body.frames.length);
    for (const binding of row.bindings) for (const clip of Object.values(binding.clips)) {
      for (const {resource} of clip.frames) {
        const e = records.get(resource.namespace+'/'+resource.key);
        assert.ok(e,resource.key);
        assert.equal(contentVersionOf(Buffer.from(e.body,'base64')),resource.contentVersion);
      }
    }
    if (!used.has(t)) {
      checkCast(prepared,t);
      used.add(t);
    }
  }
  if (firstMap) {
    for (const change of [rows=>rows.pop(), rows=>rows.reverse(), rows=>rows[0].bindings[0].level++,
      rows=>rows[0].bindings[0].clips.body.frames[0].origin[0]++]) {
      const tampered=structuredClone(field.mobVisualSlots);
      change(tampered);
      await assert.rejects(prepareAdventureField({...field,mobVisualSlots:tampered},reader),/visual slot/);
    }
    firstMap=false;
  }
  if (id==='200080000') checkOverlap(prepared);
}
assert.equal(count,24);
assert.equal(used.size,7);
if (!overlay) {
  const audio=read('struct.AdventureAudioPlan','default');
  for (const id of Object.keys(expected)) {
    const hash=audio.mobs[id].Skill1;
    if (!['3000001','5100004','8150100'].includes(id)) assert.equal(hash,undefined);
    else {
      const ref=audio.resources[hash], sound=records.get(ref.namespace+'/'+ref.key);
      assert.equal(contentVersionOf(Buffer.from(sound.body,'base64')),'sha256:'+hash);
    }
  }
}
console.log(source.bundleId,maps.length,'maps,',count,'slot instances,',used.size,'caster timelines and dual buffs OK');
