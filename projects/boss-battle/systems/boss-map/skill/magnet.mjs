import {MAGNET_CHANCE, magnetPull, magnetTargets} from '../../../../../src/simulation/skills/paladin.mjs';
import {hittable} from '../boss/roster.mjs';
import {roll} from '../boss/motion.mjs';

export function mobileSummon(mob, template) {
  if (mob.part !== 'summon' || template.info.boss || mob.capabilities?.control === false ||
      mob.capabilities?.motion === 'fixed') return false;
  return template.idle === 'fly' || !!template.geometry.move;
}

export function cancelMagnet(state) {
  return {...state,magnet:null,activeCast:null,remainder:0};
}

// The current step owns the roster and RNG. This command has no damage request,
// HP, reaction, stagger or immunity-roll side effects.
export function releaseMagnet(state, movement, boss, field) {
  const {serial,elapsedMs} = state.magnet;
  const {worldX,worldY,facing} = movement;
  const {skillSet:set} = field;
  const spec = set.enchant.magnet;
  const candidates = [];
  for (const mob of boss?.mobs ?? []) {
    if (hittable(mob) && mobileSummon(mob,field.boss.templates[mob.templateId])) {
      candidates.push({key:mob.key,boxes:[mob.body],mob});
    }
  }
  const origin = {worldX,worldY};
  const targets = magnetTargets(origin,facing,elapsedMs,candidates);
  const effects = [...state.effects,{id:spec.id,serial,origin,facing,elapsedMs:0,endMs:spec.effectEndMs}];
  const feedback = (id,lane,anchor) => {
    const track = set.tracks.find(row => row.id === id);
    effects.push({id,lane,serial,elapsedMs:0,endMs:track.endMs,facing:'left',...anchor});
  };
  if (!targets.length) feedback('catchFail',0,{origin:{worldX,worldY:worldY-60}});
  for (const [i,{mob}] of targets.entries()) {
    const success = roll(boss,100) < MAGNET_CHANCE;
    if (success) {
      const remaining = magnetPull(worldX,mob.worldX);
      if (remaining) mob.push = {remaining,age:0,magnet:true};
    }
    feedback(success ? 'catchSuccess' : 'catchFail',i,{target:mob.key,spawnedAt:mob.spawnedAt});
  }
  return {...cancelMagnet(state),effects};
}
