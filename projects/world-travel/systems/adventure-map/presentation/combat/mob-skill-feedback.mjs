import { actionDuration } from "../../../../../../src/simulation/execution/action-state.mjs";
/** Project monster casts and player control effects from the same simulation candidate. */
import { mobPosition } from '../../map/map-runtime-state.mjs';
import { admittedSkillBinding } from '../../combat/mob/mob-skill-content.mjs';
import { affectedAnchor } from '../../../../../../src/presentation/projection/effect-anchor.mjs';
import { ordinaryClipTiming } from './mob-ordinary-feedback-projection.mjs';
import { ordinaryBodyAppearance } from '../../combat/mob/mob-ordinary-attack-plan.mjs';
import { mobDecimalAttr } from '../field/mob-render-projection.mjs';
import { validateEffectAttrs, validateEffectData } from '../../../../../../src/presentation/components/ms-skill-visual/src/validate.mjs';

const clips = new WeakMap();
// Ordinary and player-hit feedback use indices 0–2 and have independent cast serials.
const casterComponentIndex = 3;
const controlLayout = {
  seal: { offsetX: -16, componentIndex: 0 },
  stun: { offsetX: 0, componentIndex: 1 },
  slow: { offsetX: 16, componentIndex: 2 },
  poison: { offsetX: -32, componentIndex: 7 },
  curse: { offsetX: 0, componentIndex: 8 },
  darkness: { offsetX: 48, componentIndex: 9 },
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

function effectNode(key, sceneEpoch, { clip, timeline }, age, facing, x, y) {
  const data = { presentation: { sceneEpoch, effectKey: key }, clip };
  const attrs = {
    'world-x': mobDecimalAttr(x),
    'world-y': mobDecimalAttr(y),
    'stack-rank': '1',
    facing,
    visible: 'true',
    ...(timeline.durationMs ? ordinaryClipTiming(timeline, age) : {'frame-index':'0','elapsed-ms':'0',opacity:'255'}),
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
    effect: { key, relation: 'after', orderSerial: oneShot ? slot.applicationSequence : 0, componentIndex },
  };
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
            effect: { key,relation:'after',orderSerial:attack.serial,
              componentIndex:(kind==='areaWarning'?20:30)+index,owner:{kind:'mob',instanceId:mob.instanceId} },
          });
        }
      }
    }
    const cast = mob.skill?.cast;
    if (!cast && !mob.skill?.selfBuffMs && !mob.skill?.immunityMs && !mob.skill?.mist && !mob.summon) continue;
    const template = runtime.plan.templates.find(t => t.templateId === mob.templateId);
    const binding = admittedSkillBinding(template,cast?.bindingIndex);
    const { worldX, worldY } = mobPosition(runtime.plan, mob);
    if (mob.summon && mob.summon.bornMs!==null && mob.combat.life==='alive') {
      const parent=runtime.mobs.find(m=>m.instanceId===mob.summon.owner);
      const summon=runtime.plan.templates.find(t=>t.templateId===parent.templateId).skillBindings.find(b=>b.family==='summon');
      const prepared=preparedClip(summon.clips.externalSummon,'hold'), age=runtime.simulationTimeMs-mob.summon.bornMs;
      if (age<prepared.timeline.durationMs) {
        const key=['m86:summon',sceneEpoch,mob.instanceId].join(':');
        effects.push({node:effectNode(key,sceneEpoch,prepared,age,'left',worldX,worldY),
          effect:{key,relation:'after',orderSerial:0,componentIndex:4,owner:{kind:'mob',instanceId:mob.instanceId}}});
      }
    }
    const area=mob.skill.mist;
    if (area) {
      const b=admittedSkillBinding(template,area.index);
      for (const [i,tile] of area.tiles.entries()) {
        const key=['m86:tile',sceneEpoch,mob.instanceId,area.serial,i].join(':');
        const prepared=preparedClip(b.clips['tile/'+tile.variant],'loop');
        effects.push({node:effectNode(key,sceneEpoch,prepared,(b.sourceFields.time*1000-area.remainingMs)%prepared.timeline.durationMs,'left',tile.x,area.box.bottom),
          effect:{key,relation:'after',orderSerial:area.serial,componentIndex:10+i,owner:{kind:'mob',instanceId:mob.instanceId}}});
      }
    }
    if (mob.skill.selfBuffMs) {
      const serial = mob.skill.nextSerial - 1;
      const key = ['m10:selfBuff', sceneEpoch, mob.instanceId, serial].join(':');
      effects.push({node:effectNode(key,sceneEpoch,preparedClip(binding.clips.mob,'hold'),0,'left',worldX,worldY),
        effect:{key,relation:'after',orderSerial:serial,componentIndex:4,owner:{kind:'mob',instanceId:mob.instanceId}}});
    }
    if (mob.skill.immunityMs) {
      const serial = mob.skill.immunitySerial ?? mob.skill.nextSerial - 1;
      const immunity=admittedSkillBinding(template,mob.skill.immunityIndex);
      const key = ['m86:'+immunity.family, sceneEpoch, mob.instanceId, serial].join(':');
      effects.push({node:effectNode(key,sceneEpoch,preparedClip(immunity.clips.mob,'hold'),0,'left',worldX,worldY),
        effect:{key,relation:'after',orderSerial:serial,componentIndex:4,owner:{kind:'mob',instanceId:mob.instanceId}}});
    }
    if (!cast) continue;
    const raw = binding.clips.effect;
    if (!raw) continue;
    const prepared = preparedClip(raw, 'hold');
    if (cast.ageMs >= prepared.timeline.durationMs) continue;
    const key = ['m86:caster', sceneEpoch, mob.instanceId, cast.serial].join(':');
    effects.push({
      node: effectNode(key, sceneEpoch, prepared, cast.ageMs, cast.facing, worldX, worldY),
      effect: { key, relation: 'after', orderSerial: cast.serial, componentIndex: casterComponentIndex, owner: { kind: 'mob', instanceId: mob.instanceId } },
    });
  }
  return effects;
}
