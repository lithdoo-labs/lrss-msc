import {BATTLESHIP, GRENADE} from '../../../../../../src/simulation/skills/captain.mjs';
import {strikerLimits, uppercutTimes} from '../../../../../../src/simulation/skills/brawler.mjs';
import {HERO, heroLimits} from '../../../../../../src/simulation/skills/hero.mjs';
import {paladinLimits, chargeIds} from '../../../../../../src/simulation/skills/paladin.mjs';
import {dawnLimits,dawnLines} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
import {PARTNER_LAYER} from '../../../../../../src/simulation/skills/shadow-partner.mjs';
import {ASSASSINATE, ASSASSINATE_FINISH, FINISH_ACTION} from '../../../../../../src/simulation/skills/assassinate.mjs';
import {ERUPTION,ICE_ARROW,PIERCE,PHOENIX} from '../../../../../../src/simulation/skills/crossbow.mjs';
import {effectCopies,impactMetadata} from '../../../../../../src/simulation/skills/cast-effects.mjs';
import {skillTracks} from '../../../../../../src/simulation/skills/skill-particles.mjs';
import {chargeBarTrack} from '../../../../../../src/presentation/projection/charge-bar.mjs';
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
      stats:{speed:level.speed,jump:level.jump}};
  }
  use.chargeBar = effect(chargeBarTrack(value.chargeBar).clip.frames);
  for (const [id,spec] of Object.entries(FORM_ATTACKS)) {
    const row = levels[id], clip = forms[spec.form].actions[spec.action];
    requireMob(row.action === spec.action && clip?.frames.reduce((sum,f)=>sum+f.durationMs,0) >= spec.nodes.at(-1)
      && Number(row.attackCount ?? 1) === (id === '5121001' ? 1 : spec.nodes.length),'invalid attack action or timing '+id);
    // Both fist attacks supply a rectangle only in their knuckle afterimage.
    const single = id === '5121007' || id === '5101003';
    const range = id === '5101003' ? contactRectFromPoints([-70,-58],[-2,10])
      : single ? contactRectFromPoints([-85,-60],[0,10]) : contactRectFromPoints(row.lt,row.rb);
    const maxTargets = single ? 1 : row.mobCount;
    requireMob(Number.isInteger(maxTargets) && maxTargets >= 1 && maxTargets <= 6,'invalid target count');
    const body = spec.form === 'normal' ? 'avatar' : 'morph/'+forms[spec.form].morphId;
    attacks[id] = {level:config.levels[id],sourceFacing:'left',range,maxTargets,body};
    if (id !== '5121005' && id !== '5121004') {
      use[id] = effect(effects[id].use);
      if (id === '5111006' && effects[id].effect0) {
        use[id].columns = [0,1,2,3].map(i=>effect(effects[id]['effect'+i]));
      }
      attacks[id].effects = {hit:effect(effects[id].hit)};
      if (id === '5101003' || id === '5101004' || id === '5121001') {
        const variants = id === '5101003' ? 2 : id === '5101004' ? 6 : 3;
        for (let i=1; i<variants; i++) attacks[id].effects['hit'+i] = effect(effects[id]['hit'+i]);
        if (spec.charge) {
          requireMob(forms[spec.form].actions[spec.charge.action], 'missing brawler charge pose');
          attacks[id].effects.keydown = effect(effects[id].keydown);
        }
        if (id === '5121001') {
          use[id].relation = 'before';
          // Four plumes span the attack, rooted at the release position.
          use[id].tiles = [0,1,2,3].map(i=>({...effect(effects[id]['tile'+i]),
            offsetX:50+100*i,anchor:'snapshot',relation:'before'}));
        }
      }
      if (id === '5121007') {
        for (const track of ['hit0','hit1']) attacks[id].effects[track] = effect(effects[id][track]);
      }
    }
  }
  const result = freezeDeep({forms,attacks,baseStamp,stamp,effects:use,transformEffects:base.transformEffects,hitCapacity:14,
    damageGlyphs:base.damageGlyphs,contact:forms.super.contact});
  bindTravelSkills(result);
  admitted.add(result);
  return result;
}

// Keep one combat catalog throughout the trip. Only the active body's bindings
// can admit a cast, including after a portal prepares a new map session.
export async function loadTravelLoadouts(content, signal, avatar, base) {
  const get = key => content.record('adventure', 'struct.AdventureLoadouts', key, {signal});
  const {value:preview} = await get('preview');
  const attacks = {...base.attacks}, result = {};
  const ids = Object.keys(preview).filter(id => id !== 'brawler');
  const records = await Promise.all(ids.map(get));
  const variants = records.map(({value}, i) => {
    requireMob(value.set.id === ids[i], 'incorrect role');
    return prepareVariant(value, preview, base, attacks);
  });
  const brawler = freezeDeep({...base, attacks});
  result.brawler = {avatar, plan:brawler, equipment:preview.brawler.equipment, skills:{id:FORM_KEY, revision:base.stamp}};
  for (const {id, ...variant} of variants) result[id] = variant;
  for (const {plan} of Object.values(result)) {
    freezeDeep(plan);
    bindTravelSkills(plan);
    admitted.add(plan);
  }
  return result;
}

function prepareVariant(preset, preview, base, attacks) {
  const {set, equipment, locomotionActions} = preset;
  requireMob(isFormPlan(base) && set.id === equipment.id &&
    preview[set.id].equipment.revision === equipment.revision && preview[set.id].skillSet.revision === set.revision,
    'inconsistent Travel loadout');
  const actions = avatarActions(preset.avatar);
  for (const action of Object.values(locomotionActions)) requireMob(actions[action], 'missing preset pose');
  const effects = {}, specs = {};
  if (set.chargeBar) effects.chargeBar = effect(chargeBarTrack(set.chargeBar).clip.frames);
  let hitCapacity = 0;
  requireMob(JSON.stringify(preview[set.id].summonBindings) === JSON.stringify(set.summonBindings),
    'inconsistent summon bindings');
  const limits = {
    hero:heroLimits,paladin:paladinLimits,'dawn-warrior':dawnLimits,striker:strikerLimits,
    archer:{'3111004':6,'3111006':1,'3121003':6,'3121004':1},
    marksman:{[ERUPTION]:6,[ICE_ARROW]:6,[PIERCE]:6,[PHOENIX]:4},
    bishop:{'2301005':1,'2301002':5,'2321007':1,'2311004':6,'2321003':3},
    captain:{'5201004':3,'5210000':1,[GRENADE]:6,'5221007':1,'5221008':6},
    'night-lord':{'4121007':1,'4111005':6},'chief-bandit':{'4211002':1,'4201005':1},
    'ice-lightning':{'2211003':1,'2211002':6,'2121005':3},'fire-poison':{'2111002':6,'2111006':1,'2111003':1},
    'blaze-wizard':{'12101006':6,'12111006':6,'12111005':1}
  }[set.id] ?? {'1311001':3, '1311003':6, '1311006':15, '1321003':15};
  const forms = {normal:{bindings:set.buttons, actions}};
  if (set.id === 'captain') {
    const ship = forms.armed = set.forms.armed;
    validateMorphData({actions:ship.actions});
    requireMob(ship.enterSkill === BATTLESHIP && ship.morphId === '1932000' &&
      ship.actions.dash && ship.actions.cannon && ship.actions.torpedo, 'invalid ship');
    const tracks = set.tracks.filter(t=>t.id===BATTLESHIP).map(t=>({
      ...effect(t.clip.frames),relation:t.behind?'before':'after',
    }));
    requireMob(tracks.length===2 && tracks.every(track=>track.durationMs===990), 'invalid boarding tracks');
    effects[BATTLESHIP] = {tracks, durationMs:990};
  } else if (set.teleport) {
    const move = set.tracks.find(t => t.id === set.teleport.id);
    requireMob(move && !move.slots && set.teleport.range === 150, 'invalid teleport');
    effects[set.teleport.id] = effect(move.clip.frames);
  } else if (set.darkSight) {
    const {id, action, body, effectEndMs} = set.darkSight;
    const smoke = set.tracks.find(t => t.id === id);
    requireMob(smoke && smoke.endMs === effectEndMs &&
      actions[action]?.frames.reduce((ms,f) => ms + f.durationMs,0) === body.durationMs, 'invalid dark sight');
    effects[id] = effect(smoke.clip.frames);
    if (set.flashJump) {
      const jump = set.flashJump;
      effects[jump.id] = effect(set.tracks.find(t => t.id === jump.id).clip.frames);
      requireMob(effects[jump.id].durationMs === jump.effectEndMs, 'invalid flash jump');
    }
    if (set.shadowPartner) {
      const {id,action,body,effectEndMs} = set.shadowPartner;
      const tracks = set.tracks.filter(t=>t.id===id).map(t=>({
        ...effect(t.clip.frames),relation:t.behind?'before':'after',...(t.alpha && {alpha:t.alpha}),
      }));
      requireMob(tracks.length===2 && actions[action].frames.reduce((ms,f)=>ms+f.durationMs,0)===body.durationMs,
        'invalid partner cast');
      effects[id] = {tracks,durationMs:effectEndMs};
      effects[PARTNER_LAYER] = effect(set.tracks.find(t=>t.id===PARTNER_LAYER).clip.frames);
    }
    const buff = set.pickpocket;
    if (set.revealAttackId) {
      requireMob(set.id === 'chief-bandit' && set.revealAttackId === ASSASSINATE, 'invalid reveal skill');
      limits[ASSASSINATE] = 1;
      const finish = set.tracks.find(t=>t.id===ASSASSINATE_FINISH);
      effects[ASSASSINATE_FINISH] = effect(finish.clip.frames);
    }
    if (buff) {
      limits[set.buttons.north] = 6;
      effects[buff.id] = effect(set.tracks.find(t=>t.id===buff.id).clip.frames);
      requireMob(set.blasts.length===9 && buff.prop===60 && buff.durationMs===180000, 'invalid pickpocket');
      for (const clip of set.blasts) validateEffectData({clip});
    }
  } else if (set.energy) {
    for (const id of [set.energy.id,'energyAura']) {
      const track = set.tracks.find(t=>t.id===id);
      effects[id] = effect(track.clip.frames);
      requireMob(effects[id].durationMs === (id === 'energyAura' ? 1500 : 1350),'invalid energy effect');
    }
    requireMob(actions.dash && effects.chargeBar, 'missing striker charge');
  } else if (set.enchant) {
    const {charges, magnet} = set.enchant;
    for (const id of [...chargeIds, magnet.id, 'catchSuccess', 'catchFail']) {
      const track = set.tracks.find(t => t.id === id);
      effects[id] = effect(track.clip.frames);
      requireMob(effects[id].durationMs === track.endMs, 'invalid paladin effect '+id);
    }
    for (const id of chargeIds) requireMob(charges[id].action === 'alert4' && charges[id].body.durationMs === 900 &&
      effects[id].durationMs >= 900, 'invalid charge '+id);
    requireMob(actions[magnet.action]?.frames.length && effects[magnet.id].durationMs === 1080,'invalid magnet');
    // X uses a zero-time release node to commit control on the map's next transaction.
    // Do not register a fifth attack binding or an ordinary damage skill for it.
    attacks[magnet.id] = {action:magnet.action, nodeTimesMs:[0], maxTargets:magnet.level.mobCount, level:magnet.rank,
      body:'avatar', sourceFacing:'left', range:contactRectFromPoints([-magnet.level.range,-28],[-50,-27]),
      effects:{catchSuccess:effects.catchSuccess,catchFail:effects.catchFail}};
  } else if (set.hero) {
    const {combo, final, stance}=set.hero;
    for (const skill of [combo,final,stance]) {
      const {action,body,id}=skill;
      const cast=set.tracks.find(t=>t.id===id && !t.pose);
      effects[id]=effect(cast.clip.frames);
      requireMob(actions[action]?.frames.reduce((ms,f)=>ms+f.durationMs,0)===body.durationMs,
        'invalid Hero support '+id);
    }
    effects.comboOrbit=effect(set.tracks.find(t=>t.id==='comboOrbit').clip.frames);
    requireMob(effects.comboOrbit.clip.frames.length===12,'invalid Hero orbit');
    effects.special1121002=effect(set.tracks.find(t=>t.id==='special1121002').clip.frames);
    // Follow-up is a separate hit, never a fifth bindable attack. Its victims
    // come from the committed positive targets of the original sweep.
    const hit=set.tracks.find(t=>t.id==='hit'+HERO.final);
    const {action,area,atMs}=final.variants[0];
    for (const v of final.variants) requireMob(actions[v.action]?.frames.reduce((ms,f)=>ms+f.durationMs,0)===v.durationMs &&
      v.atMs<v.durationMs,'invalid final swing');
    attacks[HERO.final]={action, variants:final.variants, nodeTimesMs:[atMs], maxTargets:6, level:final.rank, body:'avatar',sourceFacing:'left',
      range:contactRectFromPoints(area.lt,area.rb),effects:{hit:{...effect(hit.clip.frames), ...impactMetadata(hit)}}};
    effects.finalSwing={tracks:set.tracks.filter(t=>t.id===HERO.final && t.pose).map(t=>({
      clip:t.clip,pose:t.pose,durationMs:t.endMs,startMs:t.startMs,relation:t.behind?'before':'after',
      ...(t.alpha && {alpha:t.alpha}),
    }))};
    hitCapacity+=6;
  } else if (set.combo) {
    const cast=set.tracks.find(t=>t.id===set.combo.id);
    effects[set.combo.id]=effect(cast.clip.frames);
    effects.comboOrbit=effect(set.tracks.find(t=>t.id==='comboOrbit').clip.frames);
    requireMob(effects.comboOrbit.clip.frames.length===12 && effects[set.combo.id].durationMs===900,
      'invalid Combo clips');
  } else if (set.id !== 'archer' && set.id !== 'marksman') requireMob(set.tracks.length === preset.effects.length, 'unmatched dragon effects');
  for (const [id, maxTargets] of Object.entries(limits)) {
    const {action, nodes, rank, level, area, body, dawn, paladin, hero, stun, throwing, charge, projectile, freezeMs, zone, poison, summon, heal, form='normal'} = set.definitions[id];
    const upper = id === '5101003';
    const lines = upper ? 1 : id==='4211006' ? 5 : throwing?.count ?? level.attackCount ?? 1;
    const {prepare} = body;
    const length = name => forms[form].actions[name]?.frames.reduce((ms,f) => ms + f.durationMs,0);
    if (prepare) requireMob(length(prepare.action) === prepare.durationMs, 'invalid preparation ' + id);
    const duration = length(action) + (prepare?.durationMs ?? 0);
    const finisher = id === ASSASSINATE && set.definitions[id].finisher;
    if (id === ASSASSINATE) {
      requireMob(finisher?.action === FINISH_ACTION && length(finisher.action) === finisher.durationMs &&
        finisher.atMs === duration && finisher.effectEndMs === effects[ASSASSINATE_FINISH].durationMs &&
        nodes[0].lines === 3 && nodes[1]?.lines === 1 && nodes[1].operation === 'release' &&
        nodes[1].atMs >= duration && nodes[1].atMs < duration + finisher.durationMs, 'invalid assassination follow-up');
    }
    const expected = {'3111006':4,'5210000':3,'5221007':4,'4121007':3,'1311001':3,'4201005':6,'4211006':5}[id] ?? (dawn ? dawnLines(id) : finisher ? 3 : 1);
    if (upper) requireMob(duration === 1140 && uppercutTimes.every((ms,i)=>nodes[i]?.atMs===ms &&
      nodes[i].operation==='release' && (nodes[i].lines ?? 1)===1),'invalid uppercut');
    requireMob(duration === body.durationMs && nodes.length === (finisher || upper ? 2 : 1) && nodes[0].operation === (summon ? 'summon' : 'release') &&
      nodes[0].atMs < duration && level.mobCount === maxTargets && lines === expected,
      'invalid preset skill ' + id);
    const tracks = [], impacts = {};
    skillTracks(set).forEach((track,i) => {
      const {id:owner, startMs, endMs, behind, anchor, particle, mist, alpha, clip:source} = track;
      if (summon && owner.startsWith('summon/')) impacts[owner] = {...effect(source.frames), ...(alpha && {alpha})};
      if (owner === 'mob' + id) impacts[stun || id===HERO.coma ? 'mob' : 'status'] = {...effect(source.frames), ...impactMetadata(track)};
      if (owner.startsWith('tile' + id + '/')) {
        validateEffectData({clip:source});
        impacts[owner] = {clip:source, durationMs:endMs, ...(mist && {mist}), ...(alpha && {alpha})};
      }
      if (owner === 'keydown' + id || owner === 'keydownend' + id || owner === 'prepare' + id ||
          (owner === track.branch + id && track.branch.startsWith('special')))
        impacts[track.branch] = {...effect(source.frames), clip:source};
      if (owner === 'ball' + id) impacts.ball = {...effect(source.frames), clip:source};
      if (owner === 'special' + id) impacts.special = effect(source.frames);
      if (owner === 'hit' + id) impacts[track.variant ? 'hit' + track.variant : 'hit'] = {...effect(source.frames), ...impactMetadata(track), ...(alpha && {alpha})};
      if (owner === 'affected' + id) impacts.affected = {...effect(source.frames), ...(alpha && {alpha})};
      if (owner !== id) return;
      const clip = source ?? preset.effects[i].data.clip;
      validateEffectData({clip});
      requireMob(startMs >= 0 && endMs > startMs, 'invalid preset track');
      tracks.push({clip, startMs, ...(track.pose && {pose:track.pose}), ...(track.element && {element:track.element}), ...(track.finish && {finish:track.finish}), ...(anchor && {anchor}), ...(particle && {particle}), ...(alpha && {alpha}), durationMs:endMs, relation:behind ? 'before' : 'after'});
    });
    requireMob(Boolean(projectile || throwing || id===GRENADE) === Boolean(impacts.ball), 'unmatched projectile');
    if (id === GRENADE) requireMob(impacts.special && forms.armed.actions[action].frames.reduce((ms,f)=>ms+f.durationMs,0)===duration,
      'invalid shared grenade');
    requireMob(summon ? Object.keys(summon.durations).every(name =>
      impacts['summon/'+name]?.durationMs === summon.durations[name]) : tracks.length, 'missing preset effects');
    if (paladin) {
      // Charged attacks have only element-indexed impact tracks. Keep the longest as the tail bound.
      const hits=Object.entries(impacts).filter(([name])=>name.startsWith('hit')).map(([,track])=>track);
      requireMob(hits.length>0,'missing paladin impact '+id);
      impacts.hit ??= hits.sort((a,b)=>b.durationMs-a.durationMs)[0];
    }
    if (throwing?.periodMs) requireMob(impacts.keydown && impacts.keydownend,'missing channel effects');
    if (id === PIERCE) requireMob(length(charge?.action) > 0 && impacts.keydown && impacts.prepare?.durationMs === charge.prepareMs &&
      [1,2,3,4,5].every(i=>impacts['hit'+i]), 'incomplete charged crossbow poses');
    if (id === '15101003') requireMob(charge?.action === 'dash' && impacts.keydown && impacts.hit5, 'missing screw effects');
    if (id === ICE_ARROW) requireMob([0,1,2].every(i=>impacts['special'+i]), 'missing ice splash');
    if (id === PHOENIX) requireMob(summon?.mobCount === maxTargets && impacts.hit1 &&
      [0,1,2].every(i=>impacts['tile'+id+'/'+i]), 'missing phoenix effects');
    if (impacts.hit && !zone) hitCapacity += maxTargets * (throwing ? 4*lines : 1) * effectCopies(impacts.hit.durationMs, duration);
    effects[id] = {tracks, durationMs:summon ? duration : Math.max(...tracks.map(t => t.durationMs))};
    const times = nodes.map(node=>node.atMs);
    specs[id] = {action, ...(hero && {hero}), ...(paladin && {paladin}), ...(dawn && {dawn}), ...(prepare && {prepare}), ...(charge && {charge}), nodes:times, form, extraReuseMs:0,
      groundOnly:throwing?.weapon === 'bow' || set.id === 'marksman' || id === '4211002' || id === '1311006' || id === '1321003', selfStunMs:id === '1311006' ? level.y * 1000 : 0};
    attacks[id] = {action, ...(dawn && {dawn}), ...(prepare && {prepare}), nodeTimesMs:times, lines, maxTargets, level:rank,
      body:form==='normal'?'avatar':'morph/'+forms[form].morphId,
      ...(finisher && {finisher, nodeLines:nodes.map(node=>node.lines)}),
      ...(throwing && {throwing}), ...((stun || id===HERO.coma) && {stun:stun ?? {chance:level.prop,durationMs:level.time*1000}}), ...(id==='4211002' && {assaultRange:Math.abs(area.lt[0])}),
      sourceFacing:'left', range:contactRectFromPoints(area.lt, area.ray ? [area.rb[0],area.rb[1]+1] : area.rb),
      ...(heal && {heal}), ...(summon && {summon}), ...(zone && {zone}), ...(poison && {poison}), ...(projectile && {projectile}), ...(freezeMs && {freezeMs}), ...(area.ray && {ray:true}), effects:impacts};
  }
  const plan = {...base, attacks, effects, hitCapacity:Math.max(8,hitCapacity), teleport:set.teleport, summonBindings:set.summonBindings, darkSight:set.darkSight, transformEffects:{},
    ...(set.revealAttackId && {revealAttackId:set.revealAttackId}), presetId:set.id,
    hero:set.hero, energy:set.energy, enchant:set.enchant, combo:set.combo, shadowPartner:set.shadowPartner, pickpocket:set.pickpocket, blasts:set.blasts, flashJump:set.flashJump,
    forms, specs, stamp:set.revision, actions, locomotionActions, avatar:preset.avatar};
  return {id:set.id, avatar:preset.avatar, plan, equipment, skills:{id:set.id, revision:set.revision}};
}
