import {ASSASSINATE_FINISH} from '../../../../../src/simulation/skills/assassinate.mjs';
import { resolveSimulationTiming } from '../../../../../src/simulation/timing/simulation-timing.mjs';
import { advancePresentation, movementEffect, tickMorph, endMorph } from '../presentation/combat/skill-presentation.mjs';
import { projectAvatarLocomotionAttrs } from './avatar-locomotion.mjs';

export function avatarBodyContext(field) {
  return {locomotion:field.player.locomotion,facing:projectAvatarLocomotionAttrs(field).facing};
}

/** The captured presentation belongs to this private Tick (or the legacy live step).
 * These capabilities never install a different Actor or publish a candidate. */
export function avatarExecutionWrites(presentation,plan,timing) {
  const {fixedStepMs}=resolveSimulationTiming(timing);
  const bodyInput=field=>({plan,...avatarBodyContext(field)});
  return {
    advance(previous,current,finish) {
      if (finish) {
        const {worldX,worldY,facing} = current;
        const effect = movementEffect(presentation,plan,{id:ASSASSINATE_FINISH,origin:{worldX,worldY},facing});
        effect.elapsedMs = presentation.activeCast.elapsedMs - finish.atMs;
        presentation.effects.push(effect);
      }
      if (current.flashJump) presentation.effects.push(movementEffect(presentation,plan,current.flashJump));
      const climbing=current.mode==='climb'&&presentation.activeCast==null;
      return advancePresentation(presentation,{plan,player:current,deltaMs:fixedStepMs,climbing,
        ...(climbing?{climbStepMs:previous.mode==='climb'&&current.worldY!==previous.worldY?fixedStepMs:0}:{})});
    },
    morph:field=>tickMorph(presentation,fixedStepMs,bodyInput(field)),
    dispel:field=>endMorph(presentation,bodyInput(field)),
  };
}
