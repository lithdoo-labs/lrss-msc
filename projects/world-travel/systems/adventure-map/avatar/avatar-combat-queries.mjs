/** World Travel projections for one private Avatar tick, not committed movement.
 * Body/action selection and presentation assets stay behind this product adapter.
 */
import { selectAvatarContactInput } from '../combat/contact/contact-runtime.mjs';

export function avatarCombatQueries(args) {
  return {
    attack() {
      const { presentation, fieldState } = args;
      const {movement} = args;
      return Object.freeze({
        ...(presentation.summon && {support:Object.freeze({footholdId:movement.contact?.footholdId,
          layer:movement.layer,platform:movement.platform,facing:movement.facing})}),
        presentation: Object.freeze({sceneEpoch:presentation.sceneEpoch,elapsedMs:presentation.elapsedMs,
          ...(presentation.activeCast && {castSerial:presentation.activeCast.serial}),
          ...(presentation.finalAttack && {finalAttack:true}),
          ...(presentation.combo && {comboSerial:presentation.combo.serial}),
          ...(presentation.activeCast?.channel && {bowSerial:presentation.activeCast.serial}),
          ...(presentation.summon && {summon:Object.freeze({...presentation.summon})}),
          activeBody:Object.freeze({...presentation.activeBody}),morphRemainingMs:presentation.morphRemainingMs}),
        player:Object.freeze({worldX:fieldState.player.worldX,worldY:fieldState.player.worldY, facing:movement.facing}),
      });
    },
    contact: state => selectAvatarContactInput({...args,state}),
    movement: () => args.movement,
    bodyKind: () => args.presentation.activeBody.kind,
  };
}
