import {createFieldView} from '../../../../src/presentation/projection/field-view.mjs';
import {createSceneProjection} from '../../../../src/presentation/projection/scene-projection.mjs';
import {repeatAttack} from '../../../../src/simulation/skills/skill-timing.mjs';
import {advanceOnGround} from '../../../../src/simulation/skills/ground-motion.mjs';
import {finishSpells, inflict, projectSpells} from './boss/spells.mjs';
import {ailmentIntent, ailmentPolicy, stepAilments} from '../../../../src/simulation/actor/ailments.mjs';
import {skillSound, attackSounds, damageSounds, incomingSound} from './audio.mjs';
import {enterIncoming, playerContact, receive, projectIncoming} from './boss/incoming.mjs';
import {resetIncomingHitContext} from '../../../../src/simulation/contact/incoming-hit-state.mjs';
import {playerBodies, projectBody} from './skill/loadout.mjs';
import {playerMovementConfig} from './skill/player-movement.mjs';
import {projectContactFeedbackAttrs} from '../../../../src/presentation/projection/contact/contact-feedback-projection.mjs';
import {deckDropLimit} from './deck.mjs';
import {receivers, settle} from './boss/combat.mjs';
import {createBoss, stepBoss, projectBoss} from './boss/boss-runtime.mjs';
import {stepRush} from './skill/rush-motion.mjs';
import {skillRegistry, initialSkills, admitCommand, stepSkills} from './skill/skill-runtime.mjs';
import {placeTracks, projectTracks, hitEffects} from './skill/skill-presentation.mjs';
import {Handler} from '../../../../src/simulation/orchestration/handler.mjs';
import {movementIntentDuringSkillBody, movementIntentFromHeldForState} from '../../../../src/simulation/movement/movement-intent.mjs';
import {cameraForViewport, stepCameraFollow} from '../../../../src/presentation/components/ms-field/src/camera.mjs';
import {compareWorldOrder, playerWorldOrderKey} from '../../../../src/content/map/world-order.mjs';
import {presentationTimingAttrs} from '../../../../src/presentation/components/ms-avatar/src/presentation-attrs.mjs';

export function actionFor(movement, actions) {
  if (movement.mode === 'climb' && movement.ropeContact?.l === 1) return 'ladder';
  return actions[movement.locomotion] ?? actions.stand;
}

/** Original ambient NPC clip timing; no quest overrides or NPC business system. */
export function ambientNpcState(data, timeMs, sequence) {
  function seek(clip) {
    const phase = timeMs % clip.durationMs;
    let end = 0;
    return {phase, frame: clip.frames.findIndex(f => (end += f.delayMs) > phase)};
  }
  const body = seek(data.bodyClip), media = data.screenPlan ? seek(data.screenPlan.media) : null;
  return {sequence, bodyPhaseMs: body.phase, bodyFrame: body.frame,
    markerSemantic: 'none', markerPhaseMs: 0, markerFrame: null,
    mediaPhaseMs: media?.phase ?? null, mediaFrame: media?.frame ?? null};
}

/** Same sparse rank allocation as the original, for this host's player, boss and ambient NPCs. */
export function worldRanks(field, movement) {
  const dynamics = [...field.npcOrderKeys, ...(field.boss?.slots ?? []), {key: field.player.nodeKey,
    orderKey: playerWorldOrderKey({...field.player, layer: movement.layer, zM: movement.platform})}]
    .sort((a, b) => compareWorldOrder(a.orderKey, b.orderKey));
  const capacity = 2 ** Math.ceil(Math.log2(Math.max(4, dynamics.length))), width = capacity + 1;
  const buckets = field.staticUnits.map(() => []); buckets.push([]);
  for (const d of dynamics) {
    let i = 0;
    while (i < field.staticUnits.length && compareWorldOrder(field.staticUnits[i].lastOrderKey, d.orderKey) < 0) i++;
    if (i < field.staticUnits.length && compareWorldOrder(d.orderKey, field.staticUnits[i].firstOrderKey) >= 0)
      throw new Error('dynamic depth inside an unsplit static unit');
    buckets[i].push(d.key);
  }
  const ranks = {};
  buckets.forEach((keys, i) => {
    keys.forEach((key, j) => { ranks[key] = String(width * i + j + 1); });
    if (i < field.staticUnits.length) ranks[field.staticUnits[i].key] = String(width * (i + 1));
  });
  // These exits double as spawn points. Keep the light behind the avatar.
  const exit = field.root.children.find(n => n.tag === 'ms-portal-visual');
  if (exit) {
    const playerRank = Number(ranks[field.player.nodeKey]);
    for (const key of Object.keys(ranks)) {
      if (Number(ranks[key]) >= playerRank) ranks[key] = String(Number(ranks[key]) + 1);
    }
    ranks[exit.key] = String(playerRank);
  }
  if (field.skillSet) placeTracks(ranks, field.player.nodeKey, field.skillSet.tracks,
    field.root.children.filter(node => node.tag === 'ms-effect' && node.key.startsWith('use:')));
  if (field.boss) {
    const {backdropKey} = field.boss.event;
    if (backdropKey) {
      // The encounter backdrop sits in front of the sky but behind the deck.
      const firstBatch = field.root.children.find(node => node.tag === 'ms-map-batch');
      const before = Math.min(Number(ranks[firstBatch.key]), Number(ranks[field.player.nodeKey]),
        ...field.boss.slots.map(slot => Number(ranks[slot.key])));
      for (const key of Object.keys(ranks)) if (Number(ranks[key]) >= before) ranks[key] = String(Number(ranks[key]) + 1);
      ranks[backdropKey] = String(before);
    }
    let next = Math.max(...Object.values(ranks).map(Number));
    for (const slot of field.boss.slots) for (const key of Object.values(slot.effects)) ranks[key] = String(++next);
    for (const key of Object.values(field.boss.tracks ?? {})) ranks[key] = String(++next);
    for (const key of field.boss.numbers) ranks[key] = String(++next);
    if (field.boss.incomingKey) ranks[field.boss.incomingKey] = String(++next);
  }
  if (field.boss?.tracks) {
    for (const key of Object.keys(ranks)) ranks[key] = String(Number(ranks[key]) * 8);
    for (const slot of field.boss.slots) {
      let offset = 0;
      for (const [id, key] of Object.entries(slot.effects)) {
        if (id.endsWith(':pose')) ranks[key] = String(Number(ranks[slot.key]) + ++offset);
      }
    }
  }
  return ranks;
}

/** A publication failure leaves logical movement, animation and camera at the last commit. */
export function createMapHost(field, arrival, priorIncoming, priorSkills) {
  const scene = createSceneProjection(field.root);
  const viewUpdates = createFieldView(scene);
  const set = field.skillSet;
  const registry = set && skillRegistry(set);
  const tracks = set && field.root.children.filter(node => node.tag === 'ms-effect' && node.key.startsWith('use:'));
  const handler = new Handler({avatarId: 'boss-battle-player'});
  handler.movement = arrival ?? handler.createMovement({...field.player, platform: field.player.zM,
    mapEnvironment: field.mapEnvironment, segments: field.footholdCollisionPlan.segments});
  const contact = enterIncoming(field, priorIncoming);
  const bodyFor = playerBodies(field, contact);
  let movementConfig = field.movementConfig;
  function appearance(incoming, movement, skills, action, elapsedMs) {
    const {actions, geometry} = bodyFor(skills);
    const cast = skills?.activeCast;
    const bodyAttrs = {action, facing: cast?.facing ?? movement.facing, ...presentationTimingAttrs(actions[action], elapsedMs)};
    if (skills?.form) bodyAttrs.opacity = String(Math.round(255 * (1 - skills.fadeMs / 500)));
    if (!incoming) return {bodyAttrs};
    return projectContactFeedbackAttrs(incoming, {bodyKind: geometry ? 'morph' : 'avatar', locomotion: movement.locomotion,
      skillActive: !!cast, bodyAttrs, actionClips: actions});
  }
  const fighting = Boolean(field.boss?.damage);
  const bossNodes = new Map();
  if (field.boss) for (const node of field.root.children) {
    bossNodes.set(node.key, node);
    if (node.children[0]?.tag === 'ms-mob') bossNodes.set(node.children[0].key, node.children[0]);
  }
  const initial = set && initialSkills(set.forms, priorSkills);
  let current = {incoming: contact, boss: createBoss(field), skills: initial, movement: handler.movement,
    action: actionFor(handler.movement, bodyFor(initial).locomotion), elapsedMs: 0,
    repeatButton: null, follow: null, root: field.root, viewport: null};
  let closed = false;
  function stage(ticks, held, jumpPressed, viewport, presses, combat, readyAction) {
    if (closed) throw new Error('map host closed');
    if (!Number.isInteger(ticks) || ticks < 0 || ticks > 8) throw new TypeError('invalid tick drain');
    let {movement, action, elapsedMs, skills, boss, incoming, repeatButton} = current;
    const requests = [], sounds = [];
    const rawIntent = movementIntentFromHeldForState(held);
    // Only a fresh skill press in this map can start repeating. Never inherit a held key on entry.
    if (set && ticks) {
      repeatButton = repeatAttack(repeatButton, presses, held, key => registry.has(set.buttons[key]));
    }
    for (let i = 0; i < ticks; i++) {
      const previous = movement;
      if (boss?.ailments) boss = {...boss, ailments: stepAilments(boss.ailments, boss.time + 20,
        i === 0 && presses.includes('west'))};
      const external = ailmentPolicy(boss?.ailments ?? [], (boss?.time ?? 0) + 20);
      const policy = skills?.selfStunMs > 0
        ? {...external, stunned: true, canCast: false, canJump: false} : external;
      const intent = ailmentIntent(policy, rawIntent);
      if (set && !skills.activeCast) {
        const buttons = i === 0 ? presses : [];
        for (const button of repeatButton ? [...buttons, repeatButton] : buttons) {
          const id = (set.forms?.[skills.form].bindings ?? set.buttons)[button];
          if (!id) continue;
          const next = admitCommand(skills, id, movement, {field, registry, canCast: policy.canCast,
            receivers: fighting ? receivers(boss, field.boss).receivers : combat?.receivers});
          if (next === skills) continue;
          if (set.sounds?.[id]) sounds.push(skillSound(field, next, id));
          if (skills.form !== next.form) {
            repeatButton = null;
            elapsedMs = 0;
            if (incoming) incoming = resetIncomingHitContext(incoming, {kind: 'body'});
          }
          skills = next;
          break;
        }
      }
      const casting = skills?.activeCast;
      const body = bodyFor(skills);
      const stepIntent = casting ? movementIntentDuringSkillBody(intent, casting.facing) : intent;
      const dropPressed = policy.canJump && !casting && i === 0 && jumpPressed && intent.down;
      movement = handler.stepMovement(movement, stepIntent, field.footholdCollisionPlan, field.ropeCollisionPlan,
        movementConfig, field.mapEnvironment, {jumpPressed: policy.canJump && !casting && i === 0 && jumpPressed && !intent.down,
          jumpHeld: stepIntent.jump, dropPressed, fieldLimit: dropPressed ? deckDropLimit(field, movement) : field.mapEnvironment.fieldLimit ?? 0});
      if (casting?.skill.id === '5121007' && casting.elapsedMs < 750 && casting.elapsedMs + 20 >= 750) {
        const stride = casting.facing === 'left' ? -14 : 14;
        movement = advanceOnGround(movement, field.footholdCollisionPlan.segments, stride, 14) ?? movement;
      }
      const before = boss;
      let player;
      if (incoming) {
        const pose = casting?.skill.action ?? actionFor(movement, body.locomotion);
        const age = casting?.elapsedMs ?? (pose === action ? elapsedMs : 0);
        const {bodyAttrs} = appearance(incoming, movement, skills, pose, age);
        player = playerContact(incoming, previous, movement, bodyAttrs, body.visual, body.geometry);
      }
      if (boss) {
        boss = stepBoss(boss, field, bossNodes, movement, player, readyAction);
        if (fighting) attackSounds(sounds, before, boss, movement, field.boss);
      }
      const pending = requests.length;
      if (skills) skills = stepSkills(skills, previous, field.sceneEpoch, 20, requests,
        fighting ? receivers(boss, field.boss) : combat);
      for (let j = pending; fighting && j < requests.length; j++) {
        settle(boss, requests[j], field);
        damageSounds(sounds, boss, requests[j], movement, field.boss, field);
        skills = hitEffects(skills, set, requests[j], boss);
      }
      // Match World Travel's simultaneous-hit order. A defeated mob cannot
      // deal contact or ordinary damage on its killing tick.
      if (incoming) {
        const result = receive(incoming, before, fighting ? boss : null, field, player, movement);
        if (boss?.ailments) {
          finishSpells(boss, field, movement);
          const outcome = result.outcome;
          if (outcome?.kind === 'damage' && outcome.amount > 0 && outcome.sourceKind === 'ordinary') {
            const caster = boss.mobs.find(m => m.key === outcome.sourceInstanceId);
            const attack = field.boss.templates[caster.templateId].attacks[outcome.action];
            if (attack?.disease) inflict(boss, field.boss, attack.disease + '/' + attack.level);
          }
        }
        if (boss && result.outcome) {
          const sound = incomingSound(field, boss, result.outcome, movement);
          if (sound) sounds.push(sound);
        }
        ({incoming, movement} = result);
      }
      if (skills?.rush) {
        const next = stepRush(movement, skills.rush, 20, field.footholdCollisionPlan.segments);
        movement = next.movement;
        skills = {...skills, rush: next.rush};
      }
      if (body !== bodyFor(skills)) {
        if (incoming) incoming = resetIncomingHitContext(incoming, {kind: 'body'});
        action = actionFor(movement, bodyFor(skills).locomotion);
        elapsedMs = 0;
        repeatButton = null;
        continue;
      }
      if (casting) {
        action = skills.activeCast?.skill.action ?? actionFor(movement, body.locomotion);
        elapsedMs = skills.activeCast?.elapsedMs ?? skills.remainder;
        continue;
      }
      const nextAction = actionFor(movement, body.locomotion);
      if (nextAction !== action) elapsedMs = 0;
      action = nextAction;
      if (movement.mode !== 'climb' || previous.mode === 'climb' && previous.worldY !== movement.worldY) elapsedMs += 20;
    }
    const follow = stepCameraFollow(current.follow, movement, movement.simulationTimeMs);
    const camera = cameraForViewport({worldX: follow.x, worldY: follow.y}, viewport, field.root.data.bounds);
    const root = scene.root;
    const updates = [], add = patch => updates.push(patch);
    add({key: root.key, attrs: {set: {'camera-x': String(camera.cameraX), 'camera-y': String(camera.cameraY)}}});
    // Static units, slots and track order stay fixed for the lifetime of this host.
    if (!current.viewport || movement.layer !== current.movement.layer || movement.platform !== current.movement.platform) {
      for (const [key, rank] of Object.entries(worldRanks(field, movement))) add({key, attrs: {set: {'stack-rank': rank}}});
    }
    add({key: field.player.nodeKey, attrs: {set: {'world-x': String(movement.worldX), 'world-y': String(movement.worldY)}}});
    if (boss) projectSpells(boss, field.boss, bossNodes, add, movement);
    if (boss) projectBoss(boss, field, bossNodes, add, current.boss);
    if (skills) projectTracks(set.tracks, tracks, skills, movement, add, boss);
    const appearanceAttrs = appearance(incoming, movement, skills, action, elapsedMs);
    if (appearanceAttrs.hostAttrs) add({key: field.player.nodeKey, attrs: {set: appearanceAttrs.hostAttrs}});
    const children = projectBody(scene, field, skills, bodyFor(skills), appearanceAttrs.bodyAttrs, add);
    if (fighting) projectIncoming(incoming, current.incoming, field.boss, add);
    for (const host of root.children) {
      if (host.tag === 'ms-reactor' && host.data.frames.length > 1) {
        const duration = host.data.frames.reduce((sum, f) => sum + f.delay, 0);
        const phase = movement.simulationTimeMs % duration;
        let end = 0;
        const frameIndex = host.data.frames.findIndex(f => (end += f.delay) > phase);
        if (frameIndex !== host.data.frameIndex) add({key: host.key, data: {set: {frameIndex}}});
      }
      const npc = host.children?.find(n => n.tag === 'ms-npc');
      if (npc) add({key: npc.key, attrs: {set: {'visual-state': JSON.stringify(ambientNpcState(npc.data, movement.simulationTimeMs, movement.tickIndex))}}});
    }
    const resized = current.viewport?.width !== viewport.width || current.viewport?.height !== viewport.height;
    updates.push(...viewUpdates(camera, viewport, resized));
    const batch = scene.prepare({updates, children});
    return {next: {movement, action, elapsedMs, follow, root: batch.root, viewport, skills, repeatButton, boss, incoming, requests}, batch, sounds};
  }
  return {
    get state() { return current; },
    setMovementSettings(settings) {
      movementConfig = playerMovementConfig(field.movementConfig, settings);
    },
    publish({ticks = 0, held = [], jumpPressed = false, viewport, presses = [], combat, readyAction}, publish, emit) {
      const candidate = stage(ticks, held, jumpPressed, viewport, presses, combat, readyAction);
      publish(candidate.batch.nodes, candidate.next.root, candidate.next.boss, candidate.batch.edits);
      candidate.batch.commit();
      handler.movement = candidate.next.movement;
      current = candidate.next;
      if (emit) for (const sound of candidate.sounds) emit(sound);
      return current;
    },
    close() { closed = true; handler.close(); },
  };
}
