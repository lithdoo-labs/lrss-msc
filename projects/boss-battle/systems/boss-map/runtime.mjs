import {ASSASSINATE_FINISH,finishDue} from '../../../../src/simulation/skills/assassinate.mjs';
import {BATTLESHIP,GRENADE} from '../../../../src/simulation/skills/captain.mjs';
import {bowSupported,HURRICANE} from '../../../../src/simulation/skills/bow.mjs';
import {PHOENIX} from '../../../../src/simulation/skills/crossbow.mjs';
import {sampleReactor} from '../../../../src/simulation/map/reactor.mjs';
import {canRepeatCommand, controlDenial, skillOperation} from '../../../../src/simulation/skills/cast-admission.mjs';
import {MESO_BOMB,pickpocket} from '../../../../src/simulation/skills/meso-skills.mjs';
import {castPose} from '../../../../src/simulation/skills/cast-effects.mjs';
import {summonOrderKey} from '../../../../src/presentation/projection/player-summon.mjs';
import {createFieldView} from '../../../../src/presentation/projection/field-view.mjs';
import {createSceneProjection} from '../../../../src/presentation/projection/scene-projection.mjs';
import {repeatAttack} from '../../../../src/simulation/skills/skill-timing.mjs';
import {HERO} from '../../../../src/simulation/skills/hero.mjs';
import {PALADIN} from '../../../../src/simulation/skills/paladin.mjs';
import {cancelMagnet,releaseMagnet} from './skill/magnet.mjs';
import {advanceOnGround} from '../../../../src/simulation/skills/ground-motion.mjs';
import {finishSpells, inflict, projectSpells} from './boss/spells.mjs';
import {ailmentIntent, ailmentPolicy, stepAilments} from '../../../../src/simulation/actor/ailments.mjs';
import {skillSound, chargeSound, attackSounds, damageSounds, lineHitSounds, incomingSound, dropSound} from './audio.mjs';
import {enterDropField, stepDrops} from '../../../../src/simulation/drops/field-drops.mjs';
import {projectDrops} from '../../../../src/presentation/projection/field-drops.mjs';
import {retainEffects,effectTails} from './boss/effect-tails.mjs';
import {finishMonsterEffects,projectMonsterEffects} from './boss/monster-effects.mjs';
import {checkProximity} from './boss/detonation.mjs';
import {enterIncoming, playerContact, receive, projectIncoming} from './boss/incoming.mjs';
import {resetIncomingHitContext} from '../../../../src/simulation/contact/incoming-hit-state.mjs';
import {playerBodies, projectBody} from './skill/loadout.mjs';
import {projectContactFeedbackAttrs} from '../../../../src/presentation/projection/contact/contact-feedback-projection.mjs';
import {createFallRecovery, deckDropLimit, skillLimit} from './deck.mjs';
import {receivers, settle} from './boss/combat.mjs';
import {createBoss, stepBoss, projectBoss} from './boss/boss-runtime.mjs';
import {trembleCamera} from './boss/altar-quake.mjs';
import {stepRush} from './skill/rush-motion.mjs';
import {teleport} from '../../../../src/simulation/movement/teleport.mjs';
import {bindBossSkills, initialSkills, dispelPlayer, admitCommand, releaseCharge, stepSkills, advanceBossAreas, finishAssassinate, updateGrenadeHold} from './skill/skill-runtime.mjs';
import {projectTracks, hitEffects} from './skill/skill-presentation.mjs';
import {Handler} from '../../../../src/simulation/orchestration/handler.mjs';
import {MAX_CATCH_UP_TICKS} from '../../../../src/simulation/movement/simulation-scheduler.mjs';
import {stepMovementForMap} from '../../../../src/simulation/movement/movement-step.mjs';
import {createPlayerMovementConfig} from '../../../../src/simulation/movement/player-movement-config.mjs';
import {movementIntentDuringSkillBody, movementIntentFromHeldForState} from '../../../../src/simulation/movement/movement-intent.mjs';
import {cameraForViewport, stepCameraFollow} from '../../../../src/presentation/components/ms-field/src/camera.mjs';
import {projectLocalPlayer} from '../../../../src/simulation/movement/local-player-projection.mjs';
import {UNCONTACTED_LAYER} from '../../../../src/simulation/movement/movement-sim.mjs';
import {planWorldRanks, stableChildren} from '../../../../src/presentation/projection/world-rank-plan.mjs';
import {projectedEffectOrderKey, playerWorldOrderKey, mobWorldOrderKey} from '../../../../src/content/map/world-order.mjs';
import {presentationTimingAttrs} from '../../../../src/presentation/components/ms-avatar/src/presentation-attrs.mjs';

import {avatarActionFor as actionFor} from '../../../../src/simulation/avatar/avatar-equipment.mjs';
import {chargeSupported,heldAction,isChargedAttack,isScrewHold,mobileCast} from '../../../../src/simulation/skills/held-skill.mjs';
export {actionFor};

function movementAction(skills,movement,body) {
  const ordinary = actionFor(movement,body.locomotion);
  return heldAction(skills,movement.simulationTimeMs,movement.locomotion,ordinary,skills?.form==='armed') ?? ordinary;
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

export function worldRanks(field, movement, companion, dropKeys = [], mobs = [], tails = []) {
  const player = projectLocalPlayer(field.player, movement);
  // Before first contact, draw the falling player on the exit's authored layer.
  const owner = playerWorldOrderKey(player.layer === UNCONTACTED_LAYER && field.arrivalLayer !== undefined
    ? {...player, layer: field.arrivalLayer} : player);
  const dynamics = [...field.npcOrderKeys, {key: player.nodeKey, orderKey: owner}, ...dropKeys];
  const foreground = [];
  const attach = (key, orderKey, componentIndex, track, clip) => {
    // BB preallocates one distinct track per concurrent instance. Keep the
    // track index as a tie-breaker inside MSC's shared attachment class.
    dynamics.push({key, orderKey: projectedEffectOrderKey(orderKey, {
      relation: track.behind ? 'before' : 'after', orderSerial: 0, componentIndex,
      skillId:track.id, branch:track.branch, particle:track.particle, clip,
    })});
  };
  for (const [index,slot] of (field.boss?.slots ?? []).entries()) {
    const m = mobs[index];
    const orderKey = m?.capabilities && Number.isInteger(m.layer) ? mobWorldOrderKey({
      placementId:slot.orderKey.stableOwnerId,sourceOrder:index,depthAnchor:m}) : slot.orderKey;
    dynamics.push({key:slot.key,orderKey});
    let pose = 0;
    for (const [id, key] of Object.entries(slot.effects)) {
      if (id.endsWith(':pose')) attach(key, orderKey, pose++, {branch:'mob'});
      else foreground.push(key);
    }
  }
  const tracks = field.skillSet?.tracks ?? [];
  if (tracks.length) {
    const hosts = field.root.children.filter(n => n.tag === 'ms-effect' && n.key.startsWith('use:'));
    tracks.forEach((track, i) => {
      if (track.summon && companion) dynamics.push({key:hosts[i].key,orderKey:summonOrderKey(companion,i)});
      else attach(hosts[i].key,owner,i,track,hosts[i].data.clip);
    });
  }
  let status = tracks.length;
  for (const [tag, key] of Object.entries(field.boss?.tracks ?? {})) {
    if (tag.endsWith(':affected')) attach(key, owner, status++, {branch:'mob'});
    else foreground.push(key);
  }
  // Keep the shared plan immutable. Encounter-specific layers belong to this scene.
  const ranks = {...planWorldRanks({staticUnits: field.staticUnits, dynamics}).ranks};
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
    for (const key of foreground) ranks[key] = String(++next);
    for (const tail of tails) ranks[tail.key] = String(++next);
    for (const key of field.boss.numbers) ranks[key] = String(++next);
    if (field.boss.incomingKey) ranks[field.boss.incomingKey] = String(++next);
  }
  return ranks;
}

/** A publication failure leaves logical movement, animation and camera at the last commit. */
export function createMapHost(field, arrival, priorIncoming, priorSkills, prepared) {
  const scene = prepared?.scene ?? createSceneProjection(field.root);
  const viewUpdates = createFieldView(scene);
  const set = field.skillSet;
  const punchControls = !!(set?.forms?.super || set?.energy);
  const tracks = set && field.root.children.filter(node => node.tag === 'ms-effect' && node.key.startsWith('use:'));
  const handler = prepared?.handler ?? new Handler({avatarId: 'boss-battle-player'});
  const {timing} = handler;
  const {fixedStepMs} = timing;
  const start = arrival ?? handler.createMovement({...field.player, platform: field.player.zM,
    mapEnvironment: field.mapEnvironment, segments: field.footholdCollisionPlan.segments});
  if (!prepared) handler.movement = start;
  let pending = prepared?.change;
  const movementConfig = createPlayerMovementConfig();
  const recoverFall = createFallRecovery(field);
  // A market outfit change retains the scene's incoming-hit context and clocks.
  const contact = prepared?.sameMarket ? priorIncoming : enterIncoming(field, priorIncoming, timing);
  const bodyFor = prepared?.combat.bodyFor ?? playerBodies(field);
  const bindings = prepared?.combat.bindings ?? (set && bindBossSkills(set, bodyFor));
  function appearance(incoming, movement, skills, action, elapsedMs) {
    const {actions, node} = bodyFor(skills);
    const cast = skills?.activeCast;
    if (cast?.dispelled) action = actionFor(movement,bodyFor(skills).locomotion);
    else if (cast?.body.offsetMs && elapsedMs >= cast.body.offsetMs) {
      action = cast.skill.finisher.action;
      elapsedMs -= cast.body.offsetMs;
    }
    else ({action, elapsedMs} = castPose(action, elapsedMs, cast?.body.prepare));
    const bodyAttrs = {action, facing: cast?.facing ?? movement.facing, ...presentationTimingAttrs(actions[action], elapsedMs)};
    if (skills?.form) bodyAttrs.opacity = String(Math.round(255 * (1 - skills.fadeMs / 500)));
    if (set?.darkSight) bodyAttrs.opacity = skills.darkSightMs > 0 ? '128' : '255';
    if (!incoming) return {bodyAttrs};
    return projectContactFeedbackAttrs(incoming, {bodyKind: node.tag === 'ms-morph' ? 'morph' : 'avatar', locomotion: movement.locomotion,
      skillActive: !!cast || skills?.chargeStartedAt !== undefined, bodyAttrs, actionClips: actions});
  }
  const fighting = Boolean(field.boss?.damage);
  if (field.boss?.spells && !contact) throw new Error('Spell encounter requires incoming hit state');
  const bossNodes = new Map();
  if (field.boss) for (const node of field.root.children) {
    bossNodes.set(node.key, node);
    if (node.children[0]?.tag === 'ms-mob') bossNodes.set(node.children[0].key, node.children[0]);
  }
  const initial = set && initialSkills(set.forms, priorSkills);
  let current = {incoming: contact, boss: createBoss(field), skills: initial, movement: start,
    drops: prepared?.marketDrops ?? enterDropField(field.drops,field.mapId,field.footholdCollisionPlan.segments),
    action: actionFor(start, bodyFor(initial).locomotion), elapsedMs: 0,
    repeatButton: null, follow: null, root: field.root, viewport: null};
  if (field.boss?.spells && !Array.isArray(current.boss.ailments)) throw new Error('Spell encounter requires ailments');
  let closed = false;
  const map = {installAvatarAccess(access) { this.avatar = access; }};
  function assertActive() {
    if (closed || (prepared && !pending && !map.avatar?.active)) throw new Error('map host closed');
    if (pending) prepared.guard?.();
    pending?.assertCurrent();
  }
  function stage(ticks, held, jumpPressed, viewport, presses, releases, combat, readyAction, chargeInput) {
    const {northReleased,northPending,northCancelled,eastReleased,eastPending,cancelCharge} = chargeInput;
    assertActive();
    if (!Number.isInteger(ticks) || ticks < 0 || ticks > MAX_CATCH_UP_TICKS) throw new TypeError('invalid tick drain');
    let {movement, action, elapsedMs, skills, boss, incoming, repeatButton, drops} = current;
    let relocated = false;
    const requests = [], sounds = [];
    const rawIntent = movementIntentFromHeldForState(held);
    const config = pending?.result ?? handler.avatar.configuration;
    const physics = movementConfig(field.movementConfig, config.attributes);
    // Only a fresh skill press in this map can start repeating. Never inherit a held key on entry.
    if (set && ticks) {
      // A new press can arrive before the first tick after blur or resume.
      // Cancel both forms of the old hold before admitting this tick's input.
      if (northCancelled && (skills.chargeStartedAt !== undefined || skills.pendingChargeAt !== undefined)) {
        const {chargeStartedAt, pendingChargeAt, ...rest} = skills;
        skills = rest;
      }
      repeatButton = skills?.activeCast?.dispelled || mobileCast(skills) ? null : repeatAttack(repeatButton, presses, held,
        key => !(skills.darkSightMs > 0) && canRepeatCommand(bindings.command(skills.form ?? 'normal', key,skills.combo ?? skills.enchant ?? skills.energy ?? skills.summon)));
    }
    for (let i = 0; i < ticks; i++) {
      let previous = movement;
      const west = i === 0 && presses.includes('west');
      if (skills?.pickpocketMs > 0 && skills.pickpocketMs <= fixedStepMs) skills = {...skills,pickpocketMs:0};
      // Decide once from the live pre-cleanse state, including the exact removable/expiry tick.
      const nextBossTime = (boss?.time ?? 0) + fixedStepMs;
      const cleanse = west && boss?.ailments && ailmentPolicy(boss.ailments,nextBossTime).canCleanse;
      const completed = boss?.phase === 'victory' && field.boss.event.kind === 'sequence';
      if (boss?.ailments && !completed) boss = {...boss, ailments: stepAilments(boss.ailments, nextBossTime, cleanse)};
      // Advance landings and resolve West before North. The body uses the full tick.
      const tickStart = drops.timeMs;
      if (drops.items.length) {
        const next = stepDrops(drops,fixedStepMs,{player:movement,pickup:west && !cleanse});
        drops = next.field;
        if (field.drops?.sounds) for (const event of next.events) sounds.push(dropSound(field,event,movement));
      }
      const external = ailmentPolicy(boss?.ailments ?? [], nextBossTime);
      const policy = skills?.selfStunMs > 0
        ? {...external, stunned: true, canCast: false, canJump: false} : external;
      const intent = ailmentIntent(policy, rawIntent);
      // Resolve the sequence's frame once before first lock. An unaccepted intent must
      // still leave the normal movement step available, with no speculative damage roll.
      const before = boss;
      const sequence = field.boss?.event.kind === 'sequence';
      if (sequence && !completed) {
        const currentBody = bodyFor(skills);
        const {bodyAttrs} = appearance(incoming,movement,skills,action,elapsedMs);
        const sample = playerContact(incoming,movement,movement,bodyAttrs,currentBody.visual,currentBody.geometry);
        boss = stepBoss(boss,field,bossNodes,movement,sample,readyAction,timing);
      }
      if (skills?.activeCast?.channel && (!held.includes('east') || !policy.canCast || !bowSupported(movement))) {
        skills = {...skills,activeCast:null,effects:skills.effects.filter(e=>e.id!==HURRICANE)};
      }
      // A missing held snapshot alone can be a pause or lost input. Only an
      // actual up edge can fire, including a complete tap between two ticks.
      const finishCharge = () => {
        const aim = intent.facing ? {...movement,facing:intent.facing} : movement;
        const next = releaseCharge(skills,aim,fighting ? receivers(boss,field.boss).receivers : combat?.receivers,field);
        if (next.activeCast && !next.activeCast.melee) sounds.push(skillSound(field,next));
        skills = next;
      };
      const released = i === 0 && eastReleased;
      if (skills?.activeCast?.chargeMs !== undefined) {
        const interrupted = cancelCharge || !policy.canCast || !chargeSupported(skills.activeCast,movement);
        if (interrupted || released || (!eastPending && !held.includes('east'))) {
          sounds.push(chargeSound(field,skills,true));
          if (!interrupted && released) finishCharge();
          else skills = {...skills,activeCast:null};
        }
      }
      const dismiss = i === 0 && skills?.summon && presses.some(key => {
        const command = bindings.command(skills.form ?? 'normal',key,skills.summon);
        return skillOperation(command,skills.summon) === 'dismiss' &&
          !controlDenial(command,policy.canCast,{summon:skills.summon,dismissWhenSealed:true});
      });
      if (dismiss) {
        skills = {...skills,summon:null};
        if (set.summonBindings) repeatButton = null;
      }
      if (set && !dismiss && !skills.activeCast) {
        const buttons = i !== 0 ? [] : set.combo || set.enchant || set.hero || punchControls
          ? ['north','east','leftBumper','rightBumper'].filter(k=>presses.includes(k))
          : set.summonBindings && presses.includes('north')
            ? ['north', ...presses.filter(key => key !== 'north')] : presses;
        let paired;
        for (const button of repeatButton ? [...buttons, repeatButton] : buttons) {
          const command = bindings.command(skills.form ?? 'normal', button, skills.combo ?? skills.enchant ?? skills.energy ?? skills.summon);
          if (!command || (paired && command.skillId !== paired) || (command.skillId===HURRICANE && !held.includes(button))) continue;
          if (isChargedAttack(command.skillId) && (cancelCharge || (!released && !eastPending && !held.includes(button)))) continue;
          if (command.kind === 'teleport') {
            if (skills.rush || controlDenial(command, policy.canCast)) continue;
            const landing = teleport(movement, intent, command.range, field, skills.teleportReadyAt);
            if (!landing) continue;
            previous = movement = landing.movement;
            const id = command.skillId;
            const {endMs} = set.tracks.find(track => track.id === id);
            const flash = {id, facing:movement.facing, elapsedMs:0, endMs};
            skills = {...skills, serial:skills.serial + 1, teleportReadyAt:landing.readyAt,
              effects:[...skills.effects, flash]};
            sounds.push(skillSound(field, skills, id));
            break;
          }
          // Travel turns before processing North. Here admission precedes movement,
          // so capture this tick's turn for both the item selection and the cast.
          const aim = ((sequence && !command.revealAttack) || set.combo || set.enchant || set.hero || punchControls ||
            command.skillId === MESO_BOMB || command.definition?.throwing || set.id === 'captain') && intent.facing
            ? {...movement,facing:intent.facing} : movement;
          const targets = fighting ? receivers(boss,field.boss) : combat;
          const next = admitCommand(skills, command, aim, {field, canCast: policy.canCast,drops,tickStart,
            receivers:targets?.receivers, canAttach:targets?.canAttach});
          if (next === skills) continue;
          const toggle = ((set.combo || set.enchant) && button==='north') || (set.hero && (button==='north' || button==='east')) ||
            command.kind === 'darkSight' || command.kind === 'shadowPartner' || command.skillId === MESO_BOMB;
          if (toggle || mobileCast(next) || command.skillId === GRENADE || (punchControls && (button === 'east' || button === 'north')) ||
              (set.summonBindings && next.summon !== skills.summon)) repeatButton = null;
          const cue = next.activeCast?.melee || next.magnet || next.activeCast?.chargeMs !== undefined ? null
            : command.skillId === PHOENIX ? 'summon'+PHOENIX : command.skillId === PALADIN.blast
            ? PALADIN.blast + '_' + next.activeCast.paladin.branch : toggle ? next.activeCast?.skill.id : command.skillId;
          if (command.kind === 'energy') {
            if (next.energy && set.sounds?.[cue]) sounds.push(skillSound(field,next,cue,next.serial));
          } else if (command.kind !== 'cancel' && command.skillId !== GRENADE && set.sounds?.[cue]) sounds.push(skillSound(field, next, cue));
          if (skills.form !== next.form) {
            repeatButton = null;
            elapsedMs = 0;
            if (incoming) incoming = resetIncomingHitContext(incoming, {kind: 'body'});
          }
          if (next.reserved) {
            const {reserved,...committed} = next;
            skills = committed;
            drops = reserved;
          } else if (next.landing) {
            const {landing,...committed} = next;
            previous = movement = landing;
            skills = committed;
            relocated = true;
          } else skills = next;
          // X and V can arrive between the same two ticks, in either order.
          // Accept only the other edge, never an old shoulder repeat.
          if (!paired && (command.skillId === BATTLESHIP || command.skillId === GRENADE)) {
            paired = command.skillId === BATTLESHIP ? GRENADE : BATTLESHIP;
            continue;
          }
          if (released && skills.activeCast?.chargeMs !== undefined) finishCharge();
          break;
        }
      }
      if (skills?.chargeStartedAt !== undefined || skills?.pendingChargeAt !== undefined) {
        const aim = intent.facing ? {...movement,facing:intent.facing} : movement;
        skills = updateGrenadeHold(skills,set.definitions[GRENADE],aim,held.includes('north'),i===0 && northReleased,
          policy.canCast,northPending);
        if (skills.activeCast?.skill.id === GRENADE) sounds.push(skillSound(field,skills,GRENADE));
      }
      const magnetReleased = i === 0 && releases.includes('east');
      if (skills?.magnet) {
        if (cancelCharge || !policy.canCast || movement.mode === 'climb' || (!magnetReleased && !eastPending && !held.includes('east'))) {
          skills = cancelMagnet(skills);
        }
      }
      const casting = skills?.activeCast;
      const loop = chargeSound(field,skills);
      if (loop) sounds.push(loop);
      const body = bodyFor(skills);
      const locked = casting && !mobileCast(skills);
      const stepIntent = locked ? movementIntentDuringSkillBody(intent, casting.facing) : intent;
      const dropPressed = policy.canJump && !locked && i === 0 && jumpPressed && intent.down;
      movement = stepMovementForMap(movement, stepIntent, field.footholdCollisionPlan, field.ropeCollisionPlan,
        physics, field.mapEnvironment, {jumpPressed: policy.canJump && !locked && i === 0 && jumpPressed && !intent.down,
          blockClimb:skills?.form==='armed',
          activeMotionScale: policy.activeMotionScale, flashJump: set?.flashJump, sealed: !policy.canCast,
          jumpHeld: stepIntent.jump, dropPressed,
          fieldLimit: dropPressed ? deckDropLimit(field, movement) : skillLimit(field, set?.flashJump?.id)}, timing);
      if (mobileCast(skills) && movement.facing !== casting.facing)
        skills = {...skills,activeCast:{...casting,facing:movement.facing}};
      if (movement.flashJump) {
        skills = {...skills, serial:skills.serial + 1, effects:[...skills.effects, movement.flashJump]};
        sounds.push(skillSound(field,skills,movement.flashJump.id));
      }
      if (casting?.skill.id === '5121007' && casting.elapsedMs < 750 && casting.elapsedMs + fixedStepMs >= 750) {
        const stride = casting.facing === 'left' ? -14 : 14;
        movement = advanceOnGround(movement, field.footholdCollisionPlan.segments, stride, 14) ?? movement;
      }
      if (finishDue(casting,casting?.skill.finisher,fixedStepMs)) {
        const finish = finishAssassinate(skills,movement,field,fighting ? receivers(boss,field.boss) : combat);
        if (finish) {
          previous = movement = finish.landing;
          relocated = true;
          skills = finish.skills;
          sounds.push(skillSound(field,skills,ASSASSINATE_FINISH));
        }
      }
      const recovery = recoverFall(movement);
      if (recovery) {
        movement = recovery;
        relocated = true;
        if (skills?.rush) skills = {...skills, rush: null};
        if (skills?.magnet) skills = cancelMagnet(skills);
      }
      let player;
      if (incoming) {
        const pose = locked ? casting.skill.action : movementAction(skills,movement,body);
        const age = locked ? casting.elapsedMs : (pose === action ? elapsedMs : 0);
        const {bodyAttrs} = appearance(incoming, movement, skills, pose, age);
        // A recovery must not sweep the player's hitbox across the field.
        player = playerContact(incoming, recovery ?? previous, movement, bodyAttrs, body.visual, body.geometry);
      }
      if (boss) {
        if (!sequence) boss = stepBoss(boss, field, bossNodes, movement, player, readyAction, timing);
        if (fighting) attackSounds(sounds, before, boss, movement, field.boss);
      }
      const firstRequest = requests.length;
      if (magnetReleased && skills?.magnet) {
        const {serial} = skills.magnet;
        skills = releaseMagnet(skills,movement,boss,field);
        sounds.push(skillSound(field,skills,PALADIN.magnet,serial));
      }
      const targets = fighting ? receivers(boss,field.boss) : combat;
      if (fighting) targets.submit = request => {
        const committed = settle(boss,request,field,timing);
        // Each subsequent request sees the previous settlement before evaluating any damage.
        Object.assign(targets,receivers(boss,field.boss));
        return committed;
      };
      if (skills) skills = stepSkills(skills, previous, field.sceneEpoch, fixedStepMs, requests, targets, movement, field);
      for (const {clip,serial} of skills?.volleys?.cues ?? []) sounds.push(skillSound(field,skills,clip,serial));
      for (let j=firstRequest;j<requests.length;j++) {
        const hit = requests[j];
        if (hit.id === GRENADE) sounds.push(skillSound(field,skills,'hit'+GRENADE,hit.serial));
      }
      for (let j = firstRequest; fighting && j < requests.length; j++) {
        const request = requests[j];
        if (skills.pickpocketMs > 0) for (const hit of request.targets) {
          const mob = boss.mobs.find(m=>m.key===hit.key);
          if (mob && hit.hit) drops = pickpocket(drops,field.footholdCollisionPlan.segments,
            request.id,hit.damage,{x:mob.worldX,y:mob.worldY},set.pickpocket.prop,boss.time+request.serial);
        }
        damageSounds(sounds, boss, requests[j], movement, field.boss, field);
        skills = hitEffects(skills, set, requests[j], boss, timing);
      }
      if (skills && (skills.summon || skills.companion || skills.placement || skills.areas || requests.length > firstRequest)) {
        skills = advanceBossAreas(skills, set.definitions, requests.slice(firstRequest),
          () => fighting ? receivers(boss, field.boss) : combat, field.sceneEpoch, movement.simulationTimeMs,
          (state, request) => {
            if (fighting) request = settle(boss,request,field,timing);
            requests.push(request);
            if (!fighting) return state;
            damageSounds(sounds, boss, request, movement, field.boss, field);
            return hitEffects(state, set, request, boss, timing);
          },field,movement,timing);
        const bird = skills.companion;
        if (bird?.id === PHOENIX && bird.action === 'attack1' && bird.elapsedMs === 0)
          sounds.push(skillSound(field,skills,PHOENIX,bird.serial+':'+bird.round));
      }
      if (sequence && !completed) checkProximity(boss,field,movement);
      if (fighting) lineHitSounds(sounds, boss, field, movement);
      // Match World Travel's simultaneous-hit order. A defeated mob cannot
      // deal contact or ordinary damage on its killing tick.
      if (incoming) {
        const result = receive(incoming, before, fighting ? boss : null, field, player, movement, skills?.darkSightMs > 0, skills?.stanceMs);
        if (result.resisted) {
          const id = 'special' + HERO.stance;
          const {endMs} = set.tracks.find(t=>t.id===id);
          skills = {...skills,effects:[...skills.effects,{id,facing:movement.facing,elapsedMs:0,endMs}]};
          sounds.push(skillSound(field,skills,HERO.stance+'_1',incoming.nextTick));
        }
        if (boss?.ailments && !completed && boss.phase !== 'victory') {
          finishSpells(boss, field, movement, timing);
          if (boss.dispelAt === boss.time) {
            if (skills.enchant || skills.energy || set.hero) repeatButton = null;
            if (isScrewHold(skills.activeCast)) sounds.push(chargeSound(field,skills,true));
            const prior = skills.summon;
            skills = dispelPlayer(skills,set.definitions,timing);
            if (set.summonBindings && prior !== skills.summon) repeatButton = null;
          }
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
      if (sequence && !completed) retainEffects(before,boss,field.boss,bossNodes);
      if (boss && !completed) finishMonsterEffects(boss,timing);
      if (skills?.activeCast?.chargeMs !== undefined && (recovery || !chargeSupported(skills.activeCast,movement) ||
          (boss?.ailments && !ailmentPolicy(boss.ailments,boss.time).canCast))) {
        sounds.push(chargeSound(field,skills,true));
        skills = {...skills,activeCast:null};
      }
      if (skills?.rush) {
        const next = stepRush(movement, skills.rush, fixedStepMs, field.footholdCollisionPlan.segments);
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
      if (locked) {
        action = skills.activeCast?.dispelled ? actionFor(movement,body.locomotion)
          : skills.activeCast?.body.offsetMs ? skills.activeCast.skill.finisher.action
          : skills.activeCast?.skill.action ?? actionFor(movement, body.locomotion);
        elapsedMs = skills.activeCast?.dispelled ? elapsedMs+fixedStepMs : skills.activeCast?.elapsedMs ?? skills.remainder;
        continue;
      }
      const nextAction = movementAction(skills,movement,body);
      if (nextAction !== action) elapsedMs = 0;
      action = nextAction;
      if (movement.mode !== 'climb' || previous.mode === 'climb' && previous.worldY !== movement.worldY) elapsedMs += fixedStepMs;
    }
    const follow = stepCameraFollow(relocated ? null : current.follow, movement, movement.simulationTimeMs);
    const camera = trembleCamera(cameraForViewport({worldX: follow.x, worldY: follow.y}, viewport, field.root.data.bounds),boss,timing);
    const root = scene.root;
    const updates = [], add = patch => updates.push(patch);
    add({key: root.key, attrs: {set: {'camera-x': String(camera.cameraX), 'camera-y': String(camera.cameraY)}}});
    const appearanceAttrs = appearance(incoming, movement, skills, action, elapsedMs);
    const activeBody = bodyFor(skills);
    const loose = projectDrops(drops,field.drops?.clips,field.sceneEpoch,movement,activeBody.visual,appearanceAttrs.bodyAttrs,
      set?.blasts ?? field.drops?.blasts);
    const previousKeys = current.drops.items.filter(d=>d.state!=='waiting');
    // A retained drop can switch to its hit clip and foreground depth in place.
    // Reconcile the data and ranks together, including a retry after rollback.
    const changed = previousKeys.length !== loose.nodes.length ||
      loose.nodes.some(n=>scene.get(n.key)?.data.presentation?.effectKey !== n.data.presentation.effectKey);
    const tails = boss?.tails || boss?.visuals?.length ? effectTails(boss,field.boss,bossNodes) : [];
    if (boss?.ornaments?.length) tails.push(...projectMonsterEffects(boss,field.boss,bossNodes));
    const oldTails = current.boss?.tails || current.boss?.visuals?.length || current.boss?.ornaments?.length ? root.children.filter(n=>n.key.startsWith('tail:'))
      .sort((a,b)=>Number(a.attrs['stack-rank'])-Number(b.attrs['stack-rank'])) : [];
    const tailChange = tails.length!==oldTails.length || tails.some((n,i)=>n.key!==oldTails[i].key);
    const movedLayer = boss?.mobs.some((m,i)=>m.capabilities &&
      (m.layer !== current.boss.mobs[i]?.layer || m.platform !== current.boss.mobs[i]?.platform));
    if (changed || tailChange || movedLayer || !current.viewport || skills?.companion?.layer !== current.skills?.companion?.layer ||
        skills?.companion?.platform !== current.skills?.companion?.platform || movement.layer !== current.movement.layer || movement.platform !== current.movement.platform) {
      for (const [key, rank] of Object.entries(worldRanks(field, movement, skills?.companion,loose.dynamics,boss?.mobs,tails))) add({key, attrs: {set: {'stack-rank': rank}}});
    }
    add({key: field.player.nodeKey, attrs: {set: {'world-x': String(movement.worldX), 'world-y': String(movement.worldY)}}});
    if (ticks && boss?.visuals?.some(v=>v.flash && !v.published)) {
      boss = {...boss,visuals:boss.visuals.map(v=>v.flash ? {...v,published:true} : v)};
    }
    if (boss) projectSpells(boss, field.boss, bossNodes, add, movement, activeBody.visual, appearanceAttrs.bodyAttrs);
    if (boss) projectBoss(boss, field, bossNodes, add, current.boss);
    if (skills) projectTracks(set.tracks, tracks, skills, movement, add, boss, scene, set.shadowPartner, appearanceAttrs.bodyAttrs);
    if (appearanceAttrs.hostAttrs) add({key: field.player.nodeKey, attrs: {set: appearanceAttrs.hostAttrs}});
    let children = projectBody(scene, field, skills, activeBody, appearanceAttrs.bodyAttrs, add, prepared?.normalKey);
    if (changed || tailChange) {
      // Like World Travel, keep surviving siblings mounted. Only stack-rank controls depth.
      const desired = new Map();
      for (const node of children ?? root.children) {
        if (!node.key.startsWith('drop:e') && !node.key.startsWith('tail:')) desired.set(node.key, node);
      }
      const births = [];
      for (const node of [...loose.nodes, ...tails]) {
        if (desired.has(node.key)) throw new Error('duplicate scene key ' + node.key);
        desired.set(node.key, node);
        if (!scene.get(node.key)) births.push(node.key);
      }
      children = stableChildren(root.children, desired, births);
    } else {
      for (const group of [loose.nodes, tails]) for (const {key,attrs} of group) {
        const {'stack-rank':rank,...pose} = attrs;
        add({key,attrs:{set:pose}});
      }
    }
    if (fighting) projectIncoming(incoming, current.incoming, field.boss, add);
    for (const host of root.children) {
      if (host.tag === 'ms-reactor' && host.data.frames.length > 1) {
        let frameIndex;
        if (boss?.reactor) frameIndex = sampleReactor(boss.reactor,boss.time).frame;
        else {
          const idle = field.boss?.event.idleFrames;
          const frames = idle ? host.data.frames.slice(0,idle) : host.data.frames;
          const duration = frames.reduce((sum, f) => sum + f.delay, 0);
          const phase = (idle ? boss.time : movement.simulationTimeMs) % duration;
          let end = 0;
          frameIndex = frames.findIndex(f => (end += f.delay) > phase);
        }
        if (frameIndex !== host.data.frameIndex) add({key: host.key, data: {set: {frameIndex}}});
      }
      const npc = host.children?.find(n => n.tag === 'ms-npc');
      if (npc) add({key: npc.key, attrs: {set: {'visual-state': JSON.stringify(ambientNpcState(npc.data, movement.simulationTimeMs, movement.tickIndex))}}});
    }
    const resized = current.viewport?.width !== viewport.width || current.viewport?.height !== viewport.height;
    updates.push(...viewUpdates(camera, viewport, resized));
    const batch = scene.prepare({updates, children});
    return {next: {movement, action, elapsedMs, follow, root: batch.root, viewport, skills, repeatButton, boss, incoming, requests, drops}, batch, sounds};
  }
  return {
    get state() { return current; },
    get configuration() { return handler.avatar.configuration; },
    setMovementSettings({speed = 100, jump = 100} = {}) {
      assertActive();
      if (pending) throw new Error('Map not yet published');
      handler.prepareAvatarConfiguration({attributes: {speed, jump}}).commit();
    },
    publish({ticks = 0, held = [], jumpPressed = false, viewport, presses = [], releases = [], combat, readyAction,
      northReleased = false, northPending = false, northCancelled = false, eastReleased = false, eastPending = false, cancelCharge = false}, publish, emit) {
      const candidate = stage(ticks, held, jumpPressed, viewport, presses, releases, combat, readyAction,
        {northReleased,northPending,northCancelled,eastReleased,eastPending,cancelCharge});
      const updateActor = pending || ticks > 0;
      const render = () => publish(candidate.batch.nodes, candidate.next.root, candidate.next.boss, candidate.batch.edits);
      if (pending) {
        const transfer = handler.prepareArrival(map, candidate.next.movement);
        transfer.assertCurrent();
        pending.publish(render);
        transfer.install();
        pending = null;
      } else {
        render();
        handler.movement = candidate.next.movement;
      }
      candidate.batch.commit();
      current = candidate.next;
      if (prepared && updateActor) handler.actor.install({action: current.action, elapsedMs: current.elapsedMs,
        form: current.skills.form ?? 'normal', activeCast: current.skills.activeCast?.skill.id ?? null,
        repeatButton: current.repeatButton});
      if (emit) for (const sound of candidate.sounds) emit(sound);
      return current;
    },
    close() {
      closed = true;
      pending?.cancel();
      if (!prepared || prepared.owned) handler.close();
    },
  };
}
