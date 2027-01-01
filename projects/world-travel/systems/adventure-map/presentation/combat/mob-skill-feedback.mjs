import { actionDuration } from "../../../../../../src/simulation/execution/action-state.mjs";
/** Project monster casts and player control effects from the same simulation candidate. */
import { mobPosition } from '../../map/map-runtime-state.mjs';
import { admittedSkillBinding } from '../../combat/mob/mob-skill-content.mjs';
import { mobPlacement } from '../../combat/mob/mob-placement.mjs';
import { affectedAnchor } from '../../../../../../src/presentation/projection/effect-anchor.mjs';
import { mobMistOpacity } from '../../../../../../src/presentation/projection/mist-layout.mjs';
import { ordinaryClipTiming } from './mob-ordinary-feedback-projection.mjs';
import { ordinaryBodyAppearance } from '../../combat/mob/mob-ordinary-attack-plan.mjs';
import { mobDecimalAttr } from '../field/mob-render-projection.mjs';
import { validateEffectAttrs, validateEffectData } from '../../../../../../src/presentation/components/ms-skill-visual/src/validate.mjs';

const clips = new WeakMap();
const controlLayout = {
  seal: { offsetX: -16, componentIndex: 0 },
  stun: { offsetX: 0, componentIndex: 1 },
  slow: { offsetX: 16, componentIndex: 2 },
  poison: { offsetX: -32, componentIndex: 7 },
  curse: { offsetX: 0, componentIndex: 8 },
  darkness: { offsetX: 48, componentIndex: 9 },
  weaken: { offsetX: 32, componentIndex: 10 },
  mist: { offsetX: 0, componentIndex: 6 },
  banish: { offsetX: 0, componentIndex: 5 },
  dispel: { offsetX: 0, componentIndex: 4 },
};

function preparedClip(raw, mode) {
  if (!clips.has(raw)) {
    const durationMs = actionDuration(raw);
    const frames = durationMs ? raw.frames : raw.frames.map(frame => ({...frame, durationMs: 0}));
    const timeline = { ...raw, frames, sourceFacing: 'left', playback: { mode }, durationMs };
    clips.set(raw, { clip: ordinaryBodyAppearance(timeline), timeline });
  }
  return clips.get(raw);
}

function effectNode(key, sceneEpoch, { clip, timeline }, age, facing, x, y, opacity) {
  const data = { presentation: { sceneEpoch, effectKey: key, notifyReady: false }, clip };
  const attrs = {
    'world-x': mobDecimalAttr(x),
    'world-y': mobDecimalAttr(y),
    'stack-rank': '1',
    facing,
    visible: 'true',
    ...(timeline.durationMs ? ordinaryClipTiming(timeline, age) : {'frame-index':'0','elapsed-ms':'0',opacity:'255'}),
    ...(opacity!==undefined && {opacity:String(opacity)}),
  };
  validateEffectData(data);
  validateEffectAttrs(attrs, data);
  return { key, tag: 'ms-effect', attrs, data, children: [] };
}

export function projectControlFeedback(slot, context, bodyKey, visual, bodyAttrs, player) {
  const anchor = affectedAnchor(slot.family, slot.affected, visual, bodyAttrs, player);
  const { sceneEpoch, playerSessionToken } = context;
  const key = ['m86', slot.family, playerSessionToken, sceneEpoch, slot.applicationSequence, bodyKey].join(':');
  const oneShot = slot.family === 'dispel' || slot.family === 'banish' || slot.family === 'mist';
  const prepared = preparedClip(slot.affected, oneShot ? 'hold' : 'loop');
  const age = slot.elapsedMs % prepared.timeline.durationMs;
  const { offsetX, componentIndex } = controlLayout[slot.family];
  return {
    node: effectNode(key, sceneEpoch, prepared, age, 'left', anchor.worldX + offsetX, anchor.worldY),
    effect: { key, relation: 'after', effectClass:'status', orderSerial: oneShot ? slot.applicationSequence : 0, componentIndex },
  };
}

// Several independent casters may affect the same recipient. Keep the
// original anchor for a single badge and for animated application effects.
// Only static badges share a row, with a two-pixel gap between distinct icons.
function placeStatusIcons(effects) {
  const rows = new Map();
  for (const {node, effect} of effects) {
    if (effect.effectClass !== 'status' || node.data.clip.frames.length !== 1) continue;
    const id = effect.owner.instanceId, [frame] = node.data.clip.frames;
    if (!rows.has(id)) rows.set(id, new Map());
    const row = rows.get(id), image = frame.resource.contentVersion;
    if (!row.has(image)) row.set(image, []);
    row.get(image).push(node);
  }
  const duplicates = new Set();
  for (const row of rows.values()) {
    const width = [...row.values()].reduce((w, [node]) => w + node.data.clip.frames[0].width + 2, -2);
    let dx = -Math.floor(width / 2);
    for (const [first, ...sameImage] of row.values()) {
      for (const duplicate of sameImage) duplicates.add(duplicate);
      if (row.size === 1) continue;
      const [frame] = first.data.clip.frames;
      first.attrs['world-x'] = mobDecimalAttr(Number(first.attrs['world-x']) + dx + frame.origin[0]);
      dx += frame.width + 2;
    }
  }
  return duplicates.size ? effects.filter(e => !duplicates.has(e.node)) : effects;
}

export function projectCasterEffects(runtime) {
  const effects = [];
  if (runtime?.plan.formatVersion !== 5) return effects;
  const { sceneEpoch } = runtime.combatContext;
  for (const mob of runtime.mobs) {
    const attack = mob.ordinaryAttack;
    if (attack?.areas && mob.combat.life === 'alive') {
      const source = runtime.plan.templates.find(t => t.templateId === mob.templateId);
      const def = source.ordinaryAttacks[attack.actionIndex];
      for (const kind of ['areaWarning','effect']) {
        const clip = def.clips[kind];
        const age = attack.ageMs - (kind === 'areaWarning' ? 0 : def.effectStartAgeMs);
        if (!clip || age < 0 || age >= clip.durationMs) continue;
        for (const [index,point] of attack.areas.entries()) {
          const key = ['m104',sceneEpoch,mob.instanceId,attack.serial,kind,index].join(':');
          effects.push({
            node: effectNode(key,sceneEpoch,preparedClip(clip,'hold'),age,attack.facing,point.worldX,point.worldY),
            effect: { key,relation:'after',effectClass:'ordinary',orderSerial:attack.serial,
              componentIndex:(kind==='areaWarning'?20:30)+index,owner:{kind:'mob',instanceId:mob.instanceId} },
          });
        }
      }
    }
    const cast = mob.skill?.cast;
    if (!cast && !mob.skill?.buffs && !mob.skill?.selfBuffMs && !mob.skill?.immunityMs && !mob.skill?.mist && !mob.summon) continue;
    const template = runtime.plan.templates.find(t => t.templateId === mob.templateId);
    const binding = admittedSkillBinding(template,cast?.bindingIndex);
    const { worldX, worldY } = mobPosition(runtime.plan, mob);
    if (mob.summon && mob.summon.bornMs!==null && mob.combat.life!=='retired') {
      const parent=runtime.mobs.find(m=>m.instanceId===mob.summon.owner);
      const summon=runtime.plan.templates.find(t=>t.templateId===parent.templateId).skillBindings.find(b=>b.family==='summon');
      const {placement,release,bornMs}=mob.summon;
      const prepared=preparedClip(summon.clips.externalSummon,'hold'), age=runtime.simulationTimeMs-(release?.atMs ?? bornMs);
      // 00427af9 queues the emitted layer independently. Both admitted
      // children retain their death pose longer than the entire birth clip.
      // A release due on or after the lethal tick was never published.
      const emittedBeforeDeath=runtime.plan.mobDisplay===2 && mob.combat.life==='dying' &&
        age>mob.actionElapsedMs;
      if ((mob.combat.life==='alive' || emittedBeforeDeath) && age>=0 && age<prepared.timeline.durationMs) {
        const key=['m86:summon',sceneEpoch,mob.instanceId].join(':');
        const anchor=runtime.plan.mobDisplay===2 ? release ?? placement : {worldX,worldY};
        effects.push({node:effectNode(key,sceneEpoch,prepared,age,'left',anchor.worldX,anchor.worldY),
          effect:{key,relation:'after',effectClass:'summon',orderSerial:0,owner:{kind:'mob',instanceId:mob.instanceId}}});
      }
    }
    const area=mob.skill.mist;
    if (area) {
      const b=admittedSkillBinding(template,area.index);
      for (const [i,tile] of area.tiles.entries()) {
        const key=['m86:tile',sceneEpoch,mob.instanceId,area.serial,i].join(':');
        const prepared=preparedClip(b.clips['tile/'+tile.variant],'loop');
        const age=(b.sourceFields.time*1000-area.remainingMs)%prepared.timeline.durationMs;
        const opacity=runtime.plan.mobPursuit===2 ? mobMistOpacity(prepared.clip,age) : undefined;
        effects.push({node:effectNode(key,sceneEpoch,prepared,age,tile.facing ?? 'left',tile.x,tile.y ?? area.box.bottom,opacity),
          effect:{key,relation:'after',effectClass:'area',orderSerial:area.serial,componentIndex:i,owner:{kind:'mob',instanceId:mob.instanceId}}});
      }
    }
    for (const buff of mob.skill.buffs ?? []) {
      const active = admittedSkillBinding(template,buff.index);
      const age = active.durationMs-buff.remainingMs;
      for (const id of buff.targets) {
        const target=runtime.mobs.find(m=>m.instanceId===id);
        if (target?.combat.life!=='alive') continue;
        const pos=mobPosition(runtime.plan,target);
        for(const [kind,index] of [['mob',0],['mob0',1]]) {
          if(!active.clips[kind])continue;
          const prepared=preparedClip(active.clips[kind],'hold');
          if(index && age>=prepared.timeline.durationMs)continue;
          const key=['m11',sceneEpoch,mob.instanceId,buff.serial,id,kind].join(':');
          effects.push({node:effectNode(key,sceneEpoch,prepared,index ? age : 0,'left',pos.worldX,pos.worldY),
            effect:{key,relation:'after',effectClass:'status',orderSerial:buff.serial,componentIndex:2*buff.index+index,
              eventSequence:mobPlacement(runtime.plan,mob).sourceOrder + 1,
              owner:{kind:'mob',instanceId:id}}});
        }
      }
    }
    if (mob.skill.selfBuffMs) {
      const serial = mob.skill.nextSerial - 1;
      const key = ['m10:selfBuff', sceneEpoch, mob.instanceId, serial].join(':');
      effects.push({node:effectNode(key,sceneEpoch,preparedClip(binding.clips.mob,'hold'),0,'left',worldX,worldY),
        effect:{key,relation:'after',effectClass:'status',orderSerial:serial,componentIndex:0,owner:{kind:'mob',instanceId:mob.instanceId}}});
    }
    if (mob.skill.immunityMs) {
      const serial = mob.skill.immunitySerial ?? mob.skill.nextSerial - 1;
      const immunity=admittedSkillBinding(template,mob.skill.immunityIndex);
      const key = ['m86:'+immunity.family, sceneEpoch, mob.instanceId, serial].join(':');
      effects.push({node:effectNode(key,sceneEpoch,preparedClip(immunity.clips.mob,'hold'),0,'left',worldX,worldY),
        effect:{key,relation:'after',effectClass:'status',orderSerial:serial,componentIndex:1,owner:{kind:'mob',instanceId:mob.instanceId}}});
    }
    if (!cast) continue;
    const raw = binding.clips.effect;
    if (!raw) continue;
    const prepared = preparedClip(raw, 'hold');
    if (cast.ageMs >= prepared.timeline.durationMs) continue;
    const key = ['m86:caster', sceneEpoch, mob.instanceId, cast.serial].join(':');
    effects.push({
      node: effectNode(key, sceneEpoch, prepared, cast.ageMs, cast.facing, worldX, worldY),
      effect: { key, relation: 'after', orderSerial: cast.serial, owner: { kind: 'mob', instanceId: mob.instanceId } },
    });
  }
  return effects.length > 1 ? placeStatusIcons(effects) : effects;
}
