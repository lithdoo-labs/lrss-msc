import {canonicalJson} from '../../../../../../src/content/identity/canonical-json.mjs';
import {validateMorphData,validateEffectData} from '../../../../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {FORM_ATTACKS,FORM_NAMESPACE,FORM_KEY,validateFormConfig,bindTravelSkills} from '../../avatar/form-skills.mjs';
import {buildPlayerContactPlan,contactRectFromPoints} from '../../combat/contact/contact-plan.mjs';
import {freezeDeep,requireMob} from '../../combat/mob/mob-contract.mjs';

const admitted = new WeakSet();
export const isFormPlan = plan => admitted.has(plan);

function effect(frames) {
  const clip = {sourceFacing:'left',playback:{mode:'hold'},frames};
  validateEffectData({clip});
  const durationMs = frames.reduce((total,frame) => total + frame.durationMs,0);
  requireMob(durationMs > 0,'empty attack effect');
  return {clip,durationMs,relation:'after'};
}

function avatarActions(avatar) {
  const actions = {};
  for (const child of avatar.children) if (child.tag === 'ms-action') {
    const {playback,frames} = child.data.clip;
    actions[child.attrs.name] = {playback,frames:frames.map(({durationMs})=>({durationMs}))};
  }
  return actions;
}

/** The initial field pins the whole overlay. The reviewed attack plan remains independently verified. */
export async function loadFormPlan(content,signal,stamp,avatar,base) {
  const {value} = await content.record('adventure',FORM_NAMESPACE,FORM_KEY,{signal});
  const bytes = new TextEncoder().encode(canonicalJson(value));
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  requireMob(stamp === 'sha256:'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''),
    'Travel player skills differ from bootstrap');
  const {config,levels,bodies,effects,baseStamp} = value;
  validateFormConfig(config);
  const forms = {}, attacks = {}, use = {...base.effects};
  for (const [name,form] of Object.entries(config.forms)) {
    const actions = {};
    if (name === 'normal') {
      forms.normal = {...form,actions:avatarActions(avatar)};
      continue;
    }
    const rows = [], level = levels[form.enterSkill];
    requireMob(String(level.morph + 100) === form.morphId && level.time > 0,'invalid female morph');
    for (const [action,source] of Object.entries(bodies[form.morphId])) {
      const mode = ['stand','walk','prone','fly','sit','ladder','rope'].includes(action) ? 'loop' : 'hold';
      actions[action] = {sourceFacing:'left',playback:{mode},frames:source.map(r=>r.visual)};
      for (const row of source) rows.push({...row,action});
    }
    validateMorphData({actions});
    forms[name] = {...form,actions,contact:buildPlayerContactPlan(rows,actions),
      stats:{timeMs:level.time*1000,speed:level.speed,jump:level.jump}};
  }
  for (const [id,spec] of Object.entries(FORM_ATTACKS)) {
    const row = levels[id], clip = forms[spec.form].actions[spec.action];
    requireMob(row.action === spec.action && clip?.frames.reduce((sum,f)=>sum+f.durationMs,0) >= spec.nodes.at(-1)
      && (row.attackCount ?? 1) === spec.nodes.length,'invalid attack action or timing '+id);
    // Fist has no level bounds. Both CMS079 fist afterimages have this rectangle.
    const range = id === '5121007' ? contactRectFromPoints([-85,-60],[0,10]) : contactRectFromPoints(row.lt,row.rb);
    const maxTargets = id === '5121007' ? 1 : row.mobCount;
    requireMob(Number.isInteger(maxTargets) && maxTargets >= 1 && maxTargets <= 6,'invalid target count');
    const body = spec.form === 'normal' ? 'avatar' : 'morph/'+forms[spec.form].morphId;
    attacks[id] = {level:config.levels[id],sourceFacing:'left',range,maxTargets,body};
    if (spec.form !== 'super') {
      use[id] = effect(effects[id].use);
      if (id === '5111006' && effects[id].effect0) {
        use[id].columns = [0,1,2,3].map(i=>effect(effects[id]['effect'+i]));
      }
      attacks[id].effects = {hit:effect(effects[id].hit)};
      if (id === '5121007') {
        for (const track of ['hit0','hit1']) attacks[id].effects[track] = effect(effects[id][track]);
      }
    }
  }
  const result = freezeDeep({forms,attacks,baseStamp,stamp,effects:use,transformEffects:base.transformEffects,
    damageGlyphs:base.damageGlyphs,contact:forms.super.contact});
  bindTravelSkills(result);
  admitted.add(result);
  return result;
}

// Keep one combat catalog throughout the trip. Only the active body's bindings
// can admit a cast, including after a portal prepares a new map session.
export async function loadTravelLoadouts(content, signal, avatar, base) {
  const get = key => content.record('adventure', 'struct.AdventureLoadouts', key, {signal});
  const [{value: preview}, {value: dragon}] = await Promise.all([get('preview'), get('dragon-knight')]);
  const {set, equipment, locomotionActions} = dragon;
  requireMob(isFormPlan(base) && equipment.id === 'dragon-knight' && set.id === equipment.id &&
    preview[set.id].equipment.revision === equipment.revision && preview[set.id].skillSet.revision === set.revision,
    'inconsistent Travel loadout');
  const actions = avatarActions(dragon.avatar);
  for (const action of Object.values(locomotionActions)) requireMob(actions[action], 'missing dragon pose');
  const attacks = {...base.attacks}, effects = {}, specs = {};
  const limits = {'1311001':3, '1311003':6, '1311006':15, '1321003':15};
  requireMob(set.tracks.length === dragon.effects.length, 'unmatched dragon effects');
  for (const [id, maxTargets] of Object.entries(limits)) {
    const {action, nodes, rank, level, area, body} = set.definitions[id];
    const lines = level.attackCount ?? 1;
    const duration = actions[action]?.frames.reduce((ms, f) => ms + f.durationMs, 0);
    requireMob(duration === body.durationMs && nodes.length === 1 && nodes[0].operation === 'release' &&
      nodes[0].atMs < duration && level.mobCount === maxTargets && lines === (id === '1311001' ? 3 : 1),
      'invalid dragon skill ' + id);
    const tracks = [];
    set.tracks.forEach(({id: owner, startMs, endMs, behind}, i) => {
      if (owner !== id) return;
      const {clip} = dragon.effects[i].data;
      validateEffectData({clip});
      requireMob(startMs >= 0 && endMs > startMs, 'invalid dragon track');
      tracks.push({clip, startMs, durationMs:endMs, relation:behind ? 'before' : 'after'});
    });
    requireMob(tracks.length, 'missing dragon effects');
    effects[id] = {tracks, durationMs:Math.max(...tracks.map(t => t.durationMs))};
    const times = [nodes[0].atMs];
    specs[id] = {action, nodes:times, form:'normal', extraReuseMs:0,
      groundOnly:id === '1311006' || id === '1321003', selfStunMs:id === '1311006' ? level.y * 1000 : 0};
    attacks[id] = {action, nodeTimesMs:times, lines, maxTargets, level:rank, body:'avatar',
      sourceFacing:'left', range:contactRectFromPoints(area.lt, area.rb), effects:{}};
  }
  const brawler = freezeDeep({...base, attacks});
  const plan = freezeDeep({...brawler, effects, transformEffects:{}, forms:{normal:{bindings:set.buttons, actions}}, specs,
    stamp:set.revision, actions, locomotionActions, avatar:dragon.avatar});
  for (const variant of [brawler, plan]) {
    bindTravelSkills(variant);
    admitted.add(variant);
  }
  return {
    brawler:{avatar, plan:brawler, equipment:preview.brawler.equipment, skills:{id:FORM_KEY, revision:base.stamp}},
    [set.id]:{avatar:dragon.avatar, plan, equipment, skills:{id:set.id, revision:set.revision}},
  };
}
