import { BUSINESS_TICK_MS } from '../../../../../src/simulation/movement/movement-sim.mjs';
import { advancePresentation, movementEffect, tickMorph, endMorph } from '../presentation/combat/skill-presentation.mjs';
import { projectAvatarLocomotionAttrs } from './avatar-locomotion.mjs';

export function avatarBodyContext(field) {
  return {locomotion:field.player.locomotion,facing:projectAvatarLocomotionAttrs(field).facing};
}

/** The captured presentation belongs to this private Tick (or the legacy live step).
 * These capabilities never install a different Actor or publish a candidate. */
export function avatarExecutionWrites(presentation,plan) {
  const bodyInput=field=>({plan,...avatarBodyContext(field)});
  return {
    advance(previous,current) {
      if (current.flashJump) presentation.effects.push(movementEffect(presentation,plan,current.flashJump));
      const climbing=current.mode==='climb'&&presentation.activeCast==null;
      return advancePresentation(presentation,{player:current,deltaMs:BUSINESS_TICK_MS,climbing,
        ...(climbing?{climbStepMs:previous.mode==='climb'&&current.worldY!==previous.worldY?BUSINESS_TICK_MS:0}:{})});
    },
    morph:field=>tickMorph(presentation,BUSINESS_TICK_MS,bodyInput(field)),
    dispel:field=>endMorph(presentation,bodyInput(field)),
  };
}
