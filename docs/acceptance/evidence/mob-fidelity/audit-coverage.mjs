// Metadata audit of WT and the four BB encounter records. No asset export.
import {readFile} from 'node:fs/promises';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {selectAdventureAudio} from '../../../../projects/world-travel/scripts/test-hub/audio-content.mjs';
import {DEPTH_BASE} from '../../../../src/content/map/depth.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';

const [wt, m11, bb] = process.argv.slice(2);
if (!bb) throw Error('Expected WT and M11 staging directories and the BB installation bundle');

async function auditWT(path) {
  const stage = await readInstalledBundle(path);
  const records = new Map(stage.content.map(e=>[e.namespace+'/'+e.key,e]));
  const reader = {record:async (_,ns,key)=>({value:decodeEntry(records.get(ns+'/'+key))})};
  const audio = decodeEntry(stage.content.find(e => e.namespace === 'struct.AdventureAudioPlan'));
  const placements = {}, fixed = {}, absent = {}, frozen = new Map();
  const native = new Set(), successors = new Set(), attacks = new Set(), skills = new Set();
  const air = new Set(), depths = new Set(), changed = new Set(), features = {};
  const count = (o,k) => { o[k] = 1 + (o[k] ?? 0); };
  const fields = [];
  for (const entry of stage.content) {
    if (entry.namespace !== 'struct.AdventureFieldPlan' || !entry.key.startsWith('map')) continue;
    const field = decodeEntry(entry);
    const {mapId, mobPlan: plan, mobSuccessors, mobVisualSlots} = field;
    if (plan.placements.length) changed.add(mapId);
    for (const k of ['mobDisplay','mobPursuit','mobMotion','mobAttackVisuals','mobFirstAttack',
      'mobGroundAttacks','mobPoison','mobAreaBuff','mobSuccessors','mobVisualSlots','mobRemoval']) if (field[k]) count(features,k);
    const compact = t => {
      const {templateId:id,ordinaryAttacks,skillBindings} = t;
      for (const a of ordinaryAttacks) attacks.add(id+'/'+a.action);
      for (const s of skillBindings) skills.add(id+'/'+s.sourceIndex);
      return {templateId:id,ordinaryAttacks:ordinaryAttacks.map(({action})=>({action})),
        skillBindings:skillBindings.map(({action})=>({action}))};
    };
    for (const t of plan.templates) native.add(t.templateId);
    for (const branch of mobSuccessors ?? []) for (const t of branch.templates) {
      successors.add(t.templateId);
      compact(t);
    }
    for (const row of mobVisualSlots ?? []) for (const s of row.bindings) skills.add(row.templateId+'/'+s.sourceIndex);
    // WT M10 adds slot zero to the butterfly. M11 may already have that slot.
    if (field.mobAreaBuff) skills.add('3000002/0');
    fields.push({mapId,mobPlan:{templates:plan.templates.map(compact)},mobSuccessors,mobVisualSlots});
    // Count authored bindings once. Report clocks and depth after the signed source has been admitted.
    const live = field.mobDisplay === 2 && plan.placements.some(p=>p.kind==='free'||['4240000','2130103'].includes(p.templateId))
      ? await prepareSkillField(field,reader) : field;
    const templates = new Map(live.mobPlan.templates.map(t=>[t.templateId,t]));
    for (const p of plan.placements) {
      const id = p.templateId, t = templates.get(id);
      count(placements,p.kind);
      for (const [name,clip] of Object.entries(t.actions)) {
        if (clip.playback.mode !== 'freeze-first' || clip.frames.length < 2) continue;
        const key = id+'/'+name;
        if (!frozen.has(key)) frozen.set(key,{maps:new Set(),count:0,delays:clip.frames.map(f=>f.durationMs)});
        const data = frozen.get(key);
        data.maps.add(mapId);
        data.count++;
      }
      if (p.kind === 'stationary') count(fixed,id+'/'+t.ordinaryAttacks.length);
      if (p.kind === 'free') {
        air.add(mapId);
        count(placements,'airAnchor.'+p.depthAnchor.source);
        for (const key of live.worldDepthPlan.reachableOrderKeys[p.placementId]) {
          depths.add(key.primary-DEPTH_BASE);
          if (key.primary-DEPTH_BASE !== 270100) count(placements,'airKeyDifferent');
        }
      }
      if (['6130200','6230300','8141300','9410051'].includes(id)) count(placements,id);
    }
  }
  const requested = selectAdventureAudio(fields,'full',[]).mobs;
  for (const [id,keys] of Object.entries(requested)) for (const key of keys)
    if (!audio.mobs[id]?.[key]) (absent[id] ??= []).push(key);
  console.log(JSON.stringify({bundle:stage.bundleId,maps:fields.length,populated:changed.size,
    native:native.size,successors:successors.size,attacks:attacks.size,skills:skills.size,features,placements,fixed,
    frozen:[...frozen].map(([id,r])=>[id,r.maps.size,r.count,r.delays]),
    air:[air.size,depths.size,Math.min(...depths),Math.max(...depths)],
    sounds:[Object.values(requested).flat().length,Object.values(absent).flat().length],
    absent}));
}

await auditWT(wt);
await auditWT(m11);
const {content} = JSON.parse(await readFile(bb,'utf8'));
const scenes = content.filter(e=>e.namespace==='struct.BossBattleField' && e.key.startsWith('map'));
for (const row of scenes) {
  const {boss} = JSON.parse(Buffer.from(row.body,'base64'));
  const templates = Object.values(boss.templates);
  const skills = templates.flatMap(t=>t.info.skills ?? []);
  console.log(row.key,{slots:boss.slots.length,templates:templates.length,
    attacks:templates.reduce((sum,t)=>sum+Object.keys(t.attacks ?? {}).length,0),
    skills:skills.length,births:skills.filter(s=>s.skill===200 && boss.spells[s.skill+'/'+s.level]?.birth).length});
}
