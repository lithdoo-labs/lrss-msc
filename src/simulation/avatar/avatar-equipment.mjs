import {requireContract} from '../contracts/definitions.mjs';
import {buildPlayerContactPlan} from '../contact/contact-plan.mjs';

const {ordinary} = buildPlayerContactPlan([], {});

export function avatarActionFor(movement, locomotion) {
  if (movement.mode === 'climb' && movement.ropeContact?.l === 1) return 'ladder';
  return locomotion[movement.locomotion] ?? locomotion.stand;
}

// Ordinary equipment can change animation lengths, never the physical size of the player.
export function equipmentGeometry(actions, locomotion) {
  for (const key of ['stand', 'walk', 'jump', 'prone', 'sit', 'swim', 'climb']) {
    requireContract(typeof locomotion?.[key] === 'string' && Object.hasOwn(actions, locomotion[key]),
      'MISSING_LOCOMOTION_ACTION');
  }
  requireContract(Object.values(locomotion).every(name => typeof name === 'string' && Object.hasOwn(actions, name)) &&
    Object.hasOwn(actions, 'ladder') && locomotion.stand !== locomotion.prone, 'MISSING_LOCOMOTION_ACTION');
  const standing = Object.freeze({mainRect: ordinary.standing, contactRects: Object.freeze([])});
  const prone = Object.freeze({mainRect: ordinary.prone, contactRects: Object.freeze([])});
  return Object.freeze(Object.fromEntries(Object.entries(actions).map(([name, clip]) => [
    name, Object.freeze(clip.frames.map(() => name === locomotion.prone ? prone : standing)),
  ])));
}
