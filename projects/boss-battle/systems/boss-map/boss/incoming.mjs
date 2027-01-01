import {createIncomingHitState, incomingHitContext, resetIncomingHitContext,
  setIncomingHitAdmission, stepIncomingHitTick} from '../../../../../src/simulation/contact/incoming-hit-state.mjs';
import {contactRandomDefaults} from '../../../../../src/simulation/contact/contact-random-defaults.mjs';
import {contactRectFromPoints} from '../../../../../src/simulation/contact/contact-plan.mjs';
import {playerCenter} from '../../../../../src/simulation/contact/contact-geometry.mjs';
import {applyContactOutcomeToMovement} from '../../../../../src/simulation/contact/contact-impulse.mjs';
import {bodyNumberAnchor} from '../../../../../src/presentation/projection/contact/body-visual-plan.mjs';
import {layoutDamageGlyphs} from '../../../../../src/presentation/components/ms-skill-visual/src/damage-number-layout.mjs';

const point = ({worldX, worldY}) => ({worldX, worldY});

export function enterIncoming(field, previous, timing) {
  if (!previous && !field.boss?.damage) return null;
  const context = {playerId: field.player.nodeKey, playerSessionToken: 'boss-battle-player',
    sceneEpoch: field.sceneEpoch, contextRevision: field.sceneEpoch};
  if (!previous) return createIncomingHitState({context, timing, admission: 'ready', ...contactRandomDefaults()});
  // Travel clears numbers and stale targets, preserving player protection and alert clocks.
  return setIncomingHitAdmission(resetIncomingHitContext(previous, {kind: 'scene', context}), 'ready');
}

export function playerContact(state, before, movement, attrs, visual, geometry) {
  const {action, facing, expression} = attrs;
  const {mainRect, contactRects} = geometry[action][Number(attrs['frame-index'])];
  const frame = {facing, mainRect, contactRects};
  const motion = {previous: point(before), current: point(movement), discontinuous: false};
  const numberAnchor = bodyNumberAnchor(visual, {action, expression, frameIndex: Number(attrs['frame-index']), ...motion.current});
  return {targetId: state.targetId, frame, motion, numberAnchor};
}

// Adapt only the encounter's roster and attack tracks. MSC owns candidate priority,
// hit/MISS resolution, independent random streams, timers and impulse merging.
export function receive(state, previous, boss, field, player, movement, hidden = false, stanceMs = 0) {
  const context = incomingHitContext(state);
  const {nextTick: tick, geometryRevision, sceneEpoch} = state;
  const candidates = [], ordinaryCandidates = [], sources = [], blindSources = [];
  for (const [sourceOrder, mob] of (boss?.mobs ?? []).entries()) {
    if (!mob.hp || mob.detonating || mob.retired || mob.hidden) continue;
    if (mob.blindUntil > boss.time) blindSources.push(mob.key);
    const identity = {sourcePlacementId: mob.slotKey ?? mob.key, sourceOrder};
    sources.push({...identity,...(mob.generation && {generation:mob.generation}),instanceId: mob.key, alive: true, issuedSerial: mob.castSerial, target: context});
    const template = field.boss.templates[mob.templateId];
    const data = template.geometry[mob.action][mob.frameIndex];
    const frame = {eligible: (mob.capabilities?.contact ?? !!template.info.bodyAttack) && !!data.lt, facing: mob.facing,
      mainRect: data.lt ? contactRectFromPoints(data.lt, data.rb) : null,
      contactRects: (data.rect ?? []).map(({lt, rb}, index) => ({index, ...contactRectFromPoints(lt, rb)}))};
    const prior = previous.mobs[sourceOrder]?.key === mob.key ? previous.mobs[sourceOrder] : null;
    candidates.push({...identity, instanceId: mob.key, sceneEpoch, active: true, frame,
      motion: {previous: point(prior?.hp ? prior : mob), current: point(mob), discontinuous: !prior?.hp}});
    // Only authored attach tracks follow the player. Replace the candidate value for rollback.
    if (mob.hit && template.attacks[mob.hit.name]?.attach) {
      mob.hit = {...mob.hit, ...playerCenter(player, mob.hit)};
    }
    if (mob.impact) {
      // MSC accepts a single rectangle contact (0) for the resolved BB zone overlap (3).
      const contact = mob.impact.sourceType === 3 ? {...mob.impact, sourceType: 0} : mob.impact;
      ordinaryCandidates.push({...identity, ...contact, kind: 'ordinary', tick, geometryRevision, sceneEpoch,
        contextRevision: context.contextRevision, targetSessionToken: context.playerSessionToken,
        sourceInstanceId: mob.key, numberAnchor: player.numberAnchor});
      mob.impact = null;
    }
  }
  const releasedAreas = (boss?.releasedAreas ?? []).filter(a=>a.sceneEpoch===sceneEpoch)
    .map(({areaId,sourcePoint,sourceOrder,sourceInstanceId,sourcePlacementId,generation,serial,rect})=>({
      areaId,sourcePoint,sourceOrder,sourceInstanceId,sourcePlacementId,generation,serial,rect,
      tick,geometryRevision,target:context}));
  const result = stepIncomingHitTick(state, {tick, geometryRevision, sceneEpoch, player, context,
    sources, candidates:hidden ? [] : candidates, ordinaryCandidates,releasedAreas,stanceMs,blindSources});
  const {outcome} = result;
  if (outcome) {
    boss.hits++;
    if (outcome.kind === 'damage') {
      // Unattached hit clips retain the initial player center and cast direction.
      for (const mob of boss.mobs) mob.hit = null;
      if (outcome.sourceKind === 'ordinary') {
        const source = boss.mobs.find(m => m.key === outcome.sourceInstanceId);
        source.hit = {name: outcome.action, at: boss.time, facing: source.castFacing, ...playerCenter(player)};
      }
    }
  }
  return {outcome, incoming:result.state, resisted:result.resisted,
    movement:result.resisted ? movement : applyContactOutcomeToMovement(movement,outcome)};
}

export function projectIncoming(state, previous, plan, add) {
  const row = state.numbers[0];
  const key = plan.incomingKey;
  if (!row) return add({key, attrs: {set: {visible: 'false'}}});
  const {outcome, ageMs} = row;
  const {worldX, worldY} = outcome.numberAnchor;
  const patch = {key, attrs: {set: {visible: 'true', 'elapsed-ms': String(ageMs),
    'world-x': String(worldX), 'world-y': String(worldY)}}};
  if (outcome !== previous.numbers[0]?.outcome) {
    patch.data = {set: layoutDamageGlyphs(outcome, plan.incomingGlyphs)};
  }
  add(patch);
}
