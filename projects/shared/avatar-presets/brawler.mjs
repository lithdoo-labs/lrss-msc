import assert from 'node:assert/strict';
import {loadFormPlan} from '../../world-travel/systems/adventure-map/presentation/combat/form-plan.mjs';
import {loadSkillPresentationPlan} from '../../world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs';
import {FORM_ATTACKS, waveDeadlines} from '../../world-travel/systems/adventure-map/avatar/form-skills.mjs';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {validateEffectData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {equipmentReference, sha256} from './content.mjs';
import {versionSkillSet} from './skill-plan.mjs';

// Read the reviewed Travel product at build time. Only data crosses the runtime boundary.
export async function compileBrawler(payload, resources, avatar, locomotion, record) {
  const index = new Map(payload.content.map(e => [e.namespace + '/' + e.key, e]));
  const find = (ns, key) => {
    const entry = index.get(ns + '/' + key);
    assert.ok(entry, 'Missing Travel asset ' + ns + '/' + key);
    return entry;
  };
  const version = entry => 'sha256:' + sha256(Buffer.from(entry.body, 'base64'));
  const content = {
    async record(_, ns, key) { return {value: record(ns, key)}; },
    async group(_, ns, key) {
      const lines = Buffer.from(find(ns, key).body, 'base64').toString().trim().split('\n');
      return {rows: lines.map(line => JSON.parse(line))};
    },
    async resource(_, ns, key) { return {contentVersion: version(find(ns, key))}; },
  };
  const recordPlan = record('struct.AdventurePlayerSkillPlan', 'travel.v1');
  const {skillStamp} = record('struct.AdventureFieldPlan', 'bootstrap');
  const base = record('struct.AdventurePlayerAttackPlan', 'm86.player-attack');
  const legacy = await loadSkillPresentationPlan(content);
  const plan = await loadFormPlan(content, undefined, skillStamp, avatar, legacy);
  assert.equal(plan.baseStamp, base.compatibilityStamp);
  const audio = record('struct.AdventureAudioPlan', 'default');
  const sounds = {}, tracks = [], definitions = {};
  const addTrack = (id, clip, options = {}) => {
    validateEffectData({clip});
    tracks.push({id, clip, startMs: 0, endMs: actionDuration(clip), ...options});
  };
  for (const [name, effect] of Object.entries(plan.transformEffects)) addTrack(name, effect.clip);
  for (const [id, spec] of Object.entries(FORM_ATTACKS)) {
    const {range, maxTargets, level: rank} = plan.attacks[id];
    const {form, action, extraReuseMs} = spec;
    const durationMs = actionDuration(plan.forms[form].actions[action]);
    const targetsAt = id === '5111006' ? waveDeadlines : null;
    const deadlines = targetsAt ? [...new Set(targetsAt)] : spec.nodes;
    assert.ok(durationMs >= deadlines.at(-1));
    const use = plan.effects[id];
    addTrack(id, use.clip, use.relation === 'before' ? {behind:true} : {});
    for (const [i, column] of (use.columns ?? []).entries()) addTrack(id, column.clip, {column: i + 1});
    for (const tile of use.tiles ?? []) addTrack(id, tile.clip, {anchor:'snapshot',offsetX:tile.offsetX,behind:true});
    const effects = plan.attacks[id].effects ?? base.skills[id].effects;
    for (const [name, effect] of Object.entries(effects)) {
      if (name === 'keydown') addTrack('keydown'+id,effect.clip,{branch:'keydown',slots:1});
      if (name.startsWith('hit')) addTrack('hit' + id, effect.clip, {slots: maxTargets,
        ...(['5101003','5101004','5121001'].includes(id) && {branch:'hit',variant:Number(name.slice(3))})});
    }
    const effectEndMs = Math.max(...tracks.filter(t => t.id === id).map(t => t.endMs));
    definitions[id] = {version: 1, revision: 'travel-' + rank, id, rank, action, form, extraReuseMs, effectEndMs,
      ...(spec.offsets && {offsets: spec.offsets}),
      ...(spec.charge && {charge:spec.charge}),
      area: {lt: [range.left, range.top], rb: [range.right, range.bottom]},
      level: {damage: recordPlan.levels[id].damage, mobCount: maxTargets},
      nodes: deadlines.map(atMs => ({atMs, operation: 'release',lines:1})), targetsAt, body: {durationMs}};
  }
  const forms = {...plan.forms, normal: {bindings: plan.forms.normal.bindings}};
  for (const id of Object.keys(recordPlan.config.levels)) {
    const cues = definitions[id] ? [id, 'hit' + id] : [id];
    if (definitions[id]?.charge) cues.push('loop'+id);
    for (const name of cues) {
      const ref = audio.resources[audio.skills[name]];
      const entry = find(ref.namespace, ref.key);
      assert.equal(ref.contentVersion, version(entry));
      sounds[name] = ref;
      if (!resources.some(e => e.namespace === ref.namespace && e.key === ref.key)) resources.push(entry);
    }
  }
  const set = versionSkillSet('brawler', {forms, sounds, definitions, tracks, buttons: forms.normal.bindings,
    chargeBar:recordPlan.chargeBar});
  for (const {resource: r} of collectRenderResources(set)) resources.push(find(r.namespace, r.key));
  const locomotionActions = {...locomotion, sit: 'sit'};
  return {avatar, locomotionActions, set, equipment: equipmentReference(set.id, avatar, locomotionActions)};
}
