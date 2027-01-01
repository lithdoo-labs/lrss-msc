import {DAWN,releaseCombo} from '../../../../src/simulation/skills/dawn-warrior.mjs';
import {PARTNER_LAYER,partnerFrame} from '../../../../src/simulation/skills/shadow-partner.mjs';
import {createFeedbackSlots} from '../../../../src/presentation/projection/feedback-slots.mjs';
import {enterDropField, stepDrops} from '../../../../src/simulation/drops/field-drops.mjs';
import {projectDrops, dropVolume} from '../../../../src/presentation/projection/field-drops.mjs';
import {canRepeatCommand} from '../../../../src/simulation/skills/cast-admission.mjs';
import {phoenixTiles,PHOENIX} from '../../../../src/simulation/skills/crossbow.mjs';
import {chargeFrames,chargeSupported,chargeTiming,mobileCast} from '../../../../src/simulation/skills/held-skill.mjs';
import {cancelCharge} from './avatar/avatar-body-action.mjs';
import {summonTrack, projectileTrack, grenadeTracks, projectPlayerProjectiles, projectEruptionVolley} from './presentation/combat/attack-feedback-projection.mjs';
import {createSessionInput} from '../../../shared/game-flow/session-input.mjs';
import {createGameSession} from './game-session.mjs';
import {worldMapCandidate} from './portal/logic/world-map-travel.mjs';
import {createSettings} from '../game-settings/settings.mjs';
import {mountTravelSettings} from '../game-settings/host.mjs';
import {mobViewBounds} from '../../../../src/presentation/projection/mob-visibility.mjs';
import {bindAvatarCatalog, createAvatarCatalog, avatarReference} from '../../../../src/presentation/projection/avatar-catalog.mjs';
import {createFieldView} from '../../../../src/presentation/projection/field-view.mjs';
import {createSceneProjection, publishSceneChanges} from '../../../../src/presentation/projection/scene-projection.mjs';
import {frameTiming} from './diagnostics/frame-timing.mjs';
import {loadFormPlan, loadTravelLoadouts} from './presentation/combat/form-plan.mjs';
import {withFormAttacks} from './combat/player/player-attack-content-plan.mjs';
import {repeatAttack} from '../../../../src/simulation/skills/skill-timing.mjs';
import {activeForm,resolveSkillCommand} from './avatar/form-skills.mjs';
import {prepareAudio, readAudioPlan, sceneRoots, emitSounds} from './presentation/audio/scene-audio.mjs';
import {collectSounds} from './presentation/audio/combat-audio.mjs';
import {combatBusiness} from './combat/map-combat-phases.mjs';
import {canCleanse} from './combat/player-cleanse.mjs';
import {attackBusiness} from './combat/player/player-attack-runtime.mjs';
import {unpackField} from './map/field-record.mjs';
import {ASSASSINATE_FINISH} from '../../../../src/simulation/skills/assassinate.mjs';
import {prepareActorTicks,earnDrops} from './avatar/actor-tick.mjs';
import {installBodyCarrier} from './avatar/body-carrier.mjs';
import {decimalAttr} from './presentation/render-attribute.mjs';
import { portalExecutionWrites } from './portal/logic/portal-execution-writes.mjs';
import { avatarExecutionWrites } from './avatar/avatar-execution-writes.mjs';
import { createAvatarSkillAdmission, avatarSkillWrites } from './avatar/avatar-skill-admission.mjs';
import { grenadeReleaseInput, cancelMagnet, applyHeroRelease } from './avatar/avatar-body-action.mjs';
import {Handler} from "../../../../src/simulation/index.mjs";
import { createContactRuntime, contactMobPositions, contactBodySelection, prepareContactVisuals } from "./combat/contact/contact-runtime.mjs";
import { createDamageNumberProjection } from "./presentation/combat/damage-number-projection.mjs";
import { createScenePresentationGate, sceneEventFromOwnerPublication } from "./presentation/scene-presentation-gate.mjs";
import { createMapTransition } from "../../../../src/presentation/components/ms-viewport/src/map-transition.mjs";
import { SCENE_PRESENTATION_CHANNEL } from "../../../../src/presentation/components/ms-viewport/src/scene-presentation-contract.mjs";
import { createMapSession, MAP_SESSION_DEFAULT_CONFIG } from "./map/map-session.mjs";
import { skillHandoff } from "./avatar/skill-handoff-config.mjs";
import { createPortalPreparation } from "./portal/host/portal-preparation.mjs";
import { stationPatch } from "./presentation/field/helios-door.mjs";
import { passengerTransfer } from "./transport/helios-elevator.mjs";
import { preparePortalHandoff } from "./portal/host/portal-handoff.mjs";
import { stableChildren } from "./presentation/field/world-rank-plan.mjs";
import { loadPlayerAttackContentPlan } from "./combat/player/player-attack-content-plan.mjs";
import { createPlayerAttackRuntime, stepPlayerAttackRuntime } from "./combat/player/player-attack-runtime.mjs";
import { createAttackFeedbackProjection, eruptionNumberReserve, withAttackResources } from "./presentation/combat/attack-feedback-projection.mjs";
import { createMapCombatRuntime, nextCombatContext } from './combat/map-combat-runtime.mjs';
import { createMobOrdinaryFeedbackProjection } from './presentation/combat/mob-ordinary-feedback-projection.mjs';
import { loadMobOrdinaryAttackPlan } from './combat/mob/mob-ordinary-attack-plan.mjs';
import { playerDynamicOrderKey } from './presentation/field/world-depth-plan.mjs';
/**
 * Adventure Map Subsystem — authoritative Movement + Camera (M5) on the unified
 * Controls channel provided by Base's `game-controls-input`.
 */
import { ContentReadError, cancelled, defineSubsystem, failed } from "@loomrealm/subsystem";
import { ADVENTURE_DATABASE_PATH } from "./map/content-database.mjs";
import { createControlsConsumer } from "@loomrealm-game/common-controls/subsystem";
import {
  FIELD_PLAN_KEY,
  FIELD_PLAN_NAMESPACE,
} from "./map/field-plan-model.mjs";
import {
  FIELD_SCENE_ROOT_KEY,
  projectAdventureMapFieldSceneFromPlan,
} from "./presentation/field/field-scene-runtime.mjs";
import {
  controlsUpEdgeFromEvent,
  movementIntentAfterPortal,
  movementIntentFromHeldForState,
} from "./portal/host/portal-controls.mjs";
import { playerInPortalRevealBox } from "./portal/logic/portal-trigger.mjs";
import { createAutomaticPortalGate } from "./portal/logic/portal-automatic.mjs";
import {
  bootstrapPortalState,
  evaluatePortalOnUpEdge,
  evaluatePortalCandidate,
} from "./portal/host/portal-runtime-bridge.mjs";
import {
  PLAYER_AVATAR_KEY,
  PLAYER_WORLD_ITEM_KEY,
  projectAvatarLocomotionAttrs,
  withLiveWorldPlacement,
} from "./avatar/avatar-locomotion.mjs";
import {
  createPresentationState, forkPresentation,
  comboOrbitTracks,
  displayedBodyAction,
  effectRenderNode,
  loadSkillPresentationPlan,
  skillResourcesRenderNode,
  markPresentationBodyReady,
  markTransformEffectReady,
  morphRenderNode,
  movementEffect,
  presentationPhase,
  rekeyAvatarNode, allocateBodyKey,
} from "./presentation/combat/skill-presentation.mjs";
import { BODY_READY_CHANNEL, BODY_READY_EVENT, EFFECT_READY_CHANNEL, EFFECT_READY_EVENT, EFFECT_FAILED_EVENT } from "../../../../src/presentation/components/ms-avatar/src/body-presentation.mjs";
import { assertViewportRelayoutEnvelope } from "../../../../src/presentation/projection/map-adapter/viewport-envelope.mjs";
import {
  logicalViewportFromResolutionEvent,
  logicalViewportFromScreen,
  VIEWPORT_RESOLUTION_CHANNEL,
} from "./presentation/field/viewport-frame.mjs";
import { movementIntentDuringSkillBody, movementIntentFromHeld } from "../../../../src/simulation/movement/movement-intent.mjs";
import {
  PortalRenderPublicationError,
} from "./portal/host/portal-cross-map-commit.mjs";
import {resolveSimulationTiming} from "../../../../src/simulation/timing/simulation-timing.mjs";
import {applyMovementToFieldState} from "./avatar/movement-field-projection.mjs";
import { validateFootholdCollisionPlan } from "../../../../src/simulation/movement/foothold-collision-plan.mjs";
import { validateRopeCollisionPlan } from "../../../../src/simulation/movement/rope-collision-plan.mjs";
import { projectControlFeedback, projectCasterEffects } from "./presentation/combat/mob-skill-feedback.mjs";
import { prepareSkillField, hasOrdinaryCombat } from "./combat/mob/mob-skill-content.mjs";
import { prepareAdventureField } from './map/prepare-field-content.mjs';
const npcFrameOwners=new WeakMap();
const frameSnapshots = new WeakMap();
// Read on demand so diagnostics never sample or copy state in the tick loop.
export function mapFrameSnapshot(frame) {
  return frameSnapshots.get(frame)?.() ?? null;
}
export function replaceNpcDisplayBatch(frame,batch){const session=npcFrameOwners.get(frame);if(!session)throw new TypeError('NPC Frame is not active');return session.replaceNpcDisplayBatch(batch);}
export function npcFrameDiagnostics(frame){return npcFrameOwners.get(frame)?.diagnostics()??null;}
import { planSchedulerDrain } from "../../../../src/simulation/movement/simulation-scheduler.mjs";
import { validateMovementConfig } from "./avatar/movement-config.mjs";
import {
  playerStackRankPlan,
  projectInitialMovementRoot,
} from "./presentation/field/movement-render-projection.mjs";
import { applyCameraToFieldState } from "./presentation/field/camera-state.mjs";

/** Logical Subsystem key this module implements (game.json / launch.*.json). */
export const ADVENTURE_MAP_SUBSYSTEM_KEY = "adventure-map";

export { FIELD_PLAN_KEY, FIELD_PLAN_NAMESPACE, FIELD_SCENE_ROOT_KEY };

export const ADVENTURE_FIELD_SCENE_ROOT_KEY = FIELD_SCENE_ROOT_KEY;
export const ADVENTURE_PLAYER_NODE_KEY = PLAYER_WORLD_ITEM_KEY;

export const FIELD_PLAN_RECORD_NAMESPACE = FIELD_PLAN_NAMESPACE;
export const FIELD_PLAN_RECORD_KEY = FIELD_PLAN_KEY;

export const ADVENTURE_FAILURE_CODES = Object.freeze({
  fieldContentUnavailable: "ADVENTURE_FIELD_CONTENT_UNAVAILABLE",
  initFailed: "ADVENTURE_MAP_INIT_FAILED",
  inputProjectionFailed: "ADVENTURE_INPUT_PROJECTION_FAILED",
  simulationFailed: "ADVENTURE_SIMULATION_FAILED",
  viewportProjectionFailed: "ADVENTURE_VIEWPORT_PROJECTION_FAILED",
  portalSceneReplaceFailed: "ADVENTURE_PORTAL_SCENE_REPLACE_FAILED",
  unexpectedExit: "ADVENTURE_MAP_UNEXPECTED_EXIT",
});

const WALL_CLOCK_POLL_MS = 4;


function failureMessage(code, cause) {
  const detail = cause instanceof Error ? cause.message : cause === undefined ? "" : String(cause);
  return detail.length === 0 ? code : `${code}: ${detail}`;
}

function contentErrorCode(cause) {
  if (cause !== null && typeof cause === "object"
    && (cause instanceof ContentReadError || cause.name === "ContentReadError")
    && typeof cause.code === "string" && cause.code.startsWith("CONTENT_")) {
    return cause.code;
  }
  return null;
}

export default defineSubsystem(scope => {
  return createGameSession(scope, initializeWorld);

  // Only attach/detach own Frame resources. All other closures live until close().
  async function initializeWorld(session) {
    const {signal} = session;
    const params = session.frame.params;
    const timing = resolveSimulationTiming(params?.simulation);
    const {fixedStepMs} = timing;
    const resumable = params?.key === 'initial';
    let bootstrap;
    try {
      bootstrap = await scope.content.record(ADVENTURE_DATABASE_PATH, FIELD_PLAN_NAMESPACE, FIELD_PLAN_KEY, {signal});
    } catch (cause) {
      const code = contentErrorCode(cause);
      if (signal.aborted || code === "CONTENT_CANCELLED") return cancelled();
      if (code !== null) {
        return failed({ code: ADVENTURE_FAILURE_CODES.fieldContentUnavailable, message: failureMessage(code, cause) });
      }
      return failed({ code: ADVENTURE_FAILURE_CODES.initFailed, message: failureMessage("field plan record read failed", cause) });
    }
    if (signal.aborted) return cancelled();

    let closed = false;
    let fatalCode = null;
    const applySafely = (work, code = ADVENTURE_FAILURE_CODES.inputProjectionFailed) => {
      if (closed || fatalCode !== null) return;
      try {
        work();
      } catch (cause) {
        fatalCode = code;
        session.fail({code, message: failureMessage(code, cause)});
      }
    };

    let domain = null;
    const sceneGate = createScenePresentationGate();
    let sceneListener = null;
    let contactRuntime = null, contactVisuals = null, numberProjection = null;
    let attackContent = null, attackOwner = null, attackProjection = null, eventSequence = 0;
    let ordinaryProjection = null, ordinaryPlan = null;
    const playerSessionToken = globalThis.crypto.randomUUID();
    const lrss = new Handler({avatarId:PLAYER_WORLD_ITEM_KEY,timing});
    let skillResourceDomain = null;
    let unsubscribeViewport = null;
    let consumer = null, menu = null;
    let activePlan = null;
    let portalIndex = null;
    let transportMs = 0;
    let automaticPortalGate = createAutomaticPortalGate();
    let sceneEpoch = 0;
    let sceneRootKey = FIELD_SCENE_ROOT_KEY;
    let heldButtons = [];
    let repeatButton = null, repeatSummon;
    let repeatBody = null;
    let scene;
    let projection = null;
    let fieldState = null;
    let footholdCollisionPlan = null;
    let ropeCollisionPlan = null;
    let movementConfig = null;
    let cameraX = null;
    let cameraY = null;
    let movementIntent = movementIntentFromHeld([]);
    let jumpLatch = false;
    let drops, dropPlan, westPressed = false, northPressed = false;
      let avatarAction = null;
      let presentation = installBodyCarrier(lrss,createPresentationState(0));
      let skillPlan = null, loadouts;
      let avatarTemplate = null;
    let avatarNode = null;
    let simAccumulatorMs = 0;
    let wallClockHandle = null;
    let wallClockLast = null;
    const transition = createMapTransition(sceneGate, patch => domain.update(patch), () => {
      wallClockLast = performance.now();
      simAccumulatorMs = 0;
      jumpLatch = false;
      westPressed = northPressed = false;
      movementIntent = movementIntentFromHeldForState(heldButtons);
    });
    let currentRankCapacity = 4;
      let schedulerDiscardedTicks = 0;
    let projectedViewportWidth = null;
    let projectedViewportHeight = null;
    let logicalViewport = logicalViewportFromScreen(scope.viewport.current);
    let closeResolutionEvents = () => {};

    let initialized = false;

    function updateSkillStatus() {
      const {combo,enchant,partner,pickpocketMs}=presentation;
      if (skillPlan.energy) return menu?.status(skillPlan.energy,0,{energy:!!presentation.energy});
      if (skillPlan.hero) return menu?.status(skillPlan.hero,presentation.stanceMs,combo,null,presentation.finalAttack);
      menu?.status(skillPlan.enchant ?? skillPlan.combo ?? skillPlan.shadowPartner ?? skillPlan.pickpocket,
        pickpocketMs,
        combo ?? {partner:partner?.active,phoenix:presentation.summon?.id===PHOENIX},
        enchant);
    }

    function cancelHeldMagnet() {
      if (!presentation?.magnet) return;
      cancelMagnet(presentation);
      if (!closed) updateSkillStatus();
    }

    let syncCharge = () => {};
    function interruptCharge() {
      cancelHeldMagnet();
      if (cancelCharge(presentation)) syncCharge();
    }

    function resetInput() {
      if (presentation) presentation.grenadeAt = undefined;
      interruptCharge();
      heldButtons = [];
      repeatButton = repeatBody = null;
      movementIntent = movementIntentFromHeld([]);
      jumpLatch = false;
      westPressed = northPressed = false;
      simAccumulatorMs = 0;
      wallClockLast = performance.now();
    }

    const canPause = () => session.running && !closed && !fatalCode && transition.playable;
    function requestMenu(entry) {
      if (!canPause()) return;
      applySafely(() => {
        const mapId = activePlan.mapId;
        const settings = menu?.snapshot() ?? createSettings({}).panel(mapId);
        session.pause({mapId, settings, ...(entry ? {entry} : {})});
      });
    }

    try {
      if (resumable && params.settings === true) {
        menu = mountTravelSettings(scope, session.frame, lrss, {
          mapId: () => activePlan.mapId,
          loadoutFor: id => loadouts[id], install: role => installLoadout(role),
          signal, requestMenu, cancelCharge:interruptCharge,
        });
        await menu.restore();
        if (signal.aborted) return cancelled();
      }
      const audioPlan = bootstrap.value?.audio ? await readAudioPlan(scope.content, signal) : null;
      if (signal.aborted) return cancelled();
      const portalBootstrap = bootstrapPortalState(await prepareAdventureField(await unpackField(bootstrap.value, signal),scope.content,signal));
      activePlan = portalBootstrap.activePlan;
      portalIndex = portalBootstrap.portalIndex;
      sceneEpoch = portalBootstrap.sceneEpoch;
      sceneRootKey = portalBootstrap.sceneRootKey;
      projection = projectAdventureMapFieldSceneFromPlan(activePlan, logicalViewport);
      if (!activePlan.footholdCollisionPlan) {
        throw new TypeError("AdventureFieldPlan requires footholdCollisionPlan for Movement");
      }
      if (!activePlan.ropeCollisionPlan) {
        throw new TypeError("AdventureFieldPlan requires ropeCollisionPlan for Movement");
      }
      footholdCollisionPlan = validateFootholdCollisionPlan(activePlan.footholdCollisionPlan);
      ropeCollisionPlan = validateRopeCollisionPlan(activePlan.ropeCollisionPlan);
      movementConfig = validateMovementConfig(activePlan.movementConfig);
      if (signal.aborted) return cancelled();

      lrss.movement = lrss.createMovement({
        mapEnvironment: activePlan.mapEnvironment,
        worldX: projection.fieldState.player.worldX,
        worldY: projection.fieldState.player.worldY,
        facing: projection.fieldState.player.facing ?? "right",
        layer: projection.fieldState.player.layer ?? 0,
        platform: projection.fieldState.player.zM ?? 0,
        segments: footholdCollisionPlan.segments,
      });
      fieldState = applyMovementToFieldState(projection.fieldState, lrss.movement);

      const initialCamera = applyCameraToFieldState(
        fieldState,
        logicalViewport,
        activePlan,
      );
      fieldState = initialCamera.fieldState;
      const cam0 = initialCamera.camera;
      cameraX = decimalAttr(cam0.cameraX);
      cameraY = decimalAttr(cam0.cameraY);
      if (logicalViewport) {
        projectedViewportWidth = logicalViewport.width;
        projectedViewportHeight = logicalViewport.height;
      }

      let renderRoot = projectInitialMovementRoot(projection.root, fieldState, cam0);
      let initialMapCandidate = null;
      if (activePlan.mobPlan) {
        lrss.maps = createMapSession(params?.mapStateCache ?? MAP_SESSION_DEFAULT_CONFIG, { reuseCombatFrames: true, timing, mobSpeech:params?.mobSpeech });
        const skillSeed = activePlan.mobPlan.formatVersion === 5 ? await lrss.maps.prepareSkillSeed(activePlan.mobPlan) : undefined;
        initialMapCandidate = lrss.maps.prepare(activePlan, renderRoot, fieldState.player, sceneEpoch, performance.now(), undefined,
          hasOrdinaryCombat(activePlan.mobPlan) ? {playerId:PLAYER_WORLD_ITEM_KEY,playerSessionToken,sceneEpoch,contextRevision:0}:undefined, skillSeed);
        renderRoot = initialMapCandidate.renderRoot;
      }


      avatarNode = renderRoot.children
        .find((child) => child.key === ADVENTURE_PLAYER_NODE_KEY)
        ?.children?.[0] ?? null;
      avatarTemplate = avatarNode;
      presentation = installBodyCarrier(lrss,createPresentationState(sceneEpoch));
      presentation.activeBody = { kind: "avatar", morphId: null, key: avatarNode?.key ?? PLAYER_AVATAR_KEY };
      if (typeof (scope.content ?? scope).group === "function") {
        try {
          skillPlan = await loadSkillPresentationPlan(scope.content ?? scope, signal, { includeDamageGlyphs: true });
        } catch (error) {
          if (signal.aborted) return cancelled();
          throw error;
        }
      }
      if (bootstrap.value?.skillStamp) {
        skillPlan = await loadFormPlan(scope.content ?? scope,signal,bootstrap.value.skillStamp,avatarTemplate,skillPlan);
        if (menu) {
          loadouts = await loadTravelLoadouts(scope.content ?? scope, signal, avatarTemplate, skillPlan);
          skillPlan = loadouts.brawler.plan;
          dropPlan = (await scope.content.record('adventure','struct.AdventureDropPlan','default',{signal})).value;
        }
      }
      drops = enterDropField(dropPlan,activePlan.mapId,footholdCollisionPlan.segments);
      const avatarAttrs = projectAvatarLocomotionAttrs(fieldState);
      avatarAction = avatarAttrs.action;
      contactRuntime = createContactRuntime({sceneEpoch,timing});
      contactVisuals = prepareContactVisuals(avatarTemplate,skillPlan);
      if (skillPlan?.forms) renderRoot = bindAvatarCatalog(renderRoot, PLAYER_WORLD_ITEM_KEY, avatarTemplate);
      scene = createSceneProjection(renderRoot, import.meta.wtFrameTiming ? {probe:frameTiming.scene(sceneEpoch)} : undefined);
      let viewUpdates = createFieldView(scene);
      numberProjection = createDamageNumberProjection(skillPlan.damageGlyphs);
      if (initialMapCandidate) {
        const playerFormat=activePlan.mobPlan.ordinaryPolicy?.playerAttackContentFormat ?? 1;
        attackContent = await loadPlayerAttackContentPlan(scope.content ?? scope, signal, playerFormat,activePlan.mobPlan);
        attackContent = withFormAttacks(attackContent,skillPlan);
        if(hasOrdinaryCombat(activePlan.mobPlan)){
          ordinaryPlan=await loadMobOrdinaryAttackPlan(scope.content??scope,signal);
          if(ordinaryPlan.compatibilityStamp!==activePlan.mobPlan.ordinaryContentStamp)throw new TypeError('foreign ordinary content stamp');
          contactRuntime.close();
          lrss.combat=createMapCombatRuntime(lrss.maps,initialMapCandidate.next.runtime,{contentPlan:attackContent,eventSequence,timing});
          contactRuntime=lrss.combat;attackOwner=lrss.combat.attack;ordinaryProjection=createMobOrdinaryFeedbackProjection();
        } else attackOwner = createPlayerAttackRuntime(initialMapCandidate.next.runtime, { contentPlan: attackContent, sceneEpoch, eventSequence, timing });
        attackProjection = createAttackFeedbackProjection(attackContent);
      }

      // Fixed framework owner-only publications use SessionEvents, not top-frame events.
      // Await actual subscription installation before any preparation/scene publication.
      sceneListener = await scope.events.subscribe([SCENE_PRESENTATION_CHANNEL],event=>applySafely(()=>{
        sceneGate.receive(sceneEventFromOwnerPublication(event),binding=>domain.update({nodes:[{key:"viewport:frame",data:{set:{presentation:binding}}}]}));
        transition.sync();
      },ADVENTURE_FAILURE_CODES.viewportProjectionFailed));
      sceneListener.closed.then(({reason})=>{
        if(reason!=='closed')applySafely(()=>{sceneGate.close();throw new Error(`scene subscription closed: ${reason}`);},ADVENTURE_FAILURE_CODES.viewportProjectionFailed);
      });
      if (signal.aborted) return cancelled();
      const initialSceneBinding = sceneGate.prepare(renderRoot.key,sceneEpoch);
      sceneGate.commit(initialSceneBinding);

      // Hold preparation outside the moving scene. A v5 target can add caster-only frames.
      const skillImages = plan => plan.mobPlan?.preparedImages?.filter(r=>r.namespace==='resource.MobSkill') ?? [];
      const skillManifest = (plan, role) => {
        const manifest = skillResourcesRenderNode(role);
        return attackContent ? withAttackResources(manifest,attackContent,skillImages(plan),role) : manifest;
      };
      const prepareResourceDomain = (plan, epoch, fromMapId, token) => {
        const manifest = {...skillManifest(plan,skillPlan)};
        if (skillHandoff && plan.mobPlan?.formatVersion === 5) {
          manifest.attrs = {'handoff-map':plan.mapId, 'handoff-epoch':String(epoch),
            ...(fromMapId ? {'handoff-from':fromMapId,'handoff-token':token} : {})};
        }
        return scope.createRenderDomain({ zIndex: 0, roots: [
          manifest,
        ] });
      };
      if (skillPlan) skillResourceDomain = prepareResourceDomain(activePlan, sceneEpoch);
      // Publish preparation before its consuming scene, including a fully warm cache.
      const initialArrival = lrss.prepareArrival(initialMapCandidate?.next.map ?? null, lrss.movement);
      initialArrival.assertCurrent();
      let sound = prepareAudio(audioPlan, activePlan, sceneEpoch);
      // The hold sound belongs to this committed cast and scene only.
      // A retry or a skipped paint cannot start a duplicate voice.
      let loop, loopKey;
      syncCharge = () => {
        const cast = presentation.activeCast;
        const active = cast?.chargeMs !== undefined;
        const timing = active && chargeTiming(cast);
        const key = active ? [sceneEpoch,cast.serial,Math.floor((cast.chargeAgeMs ?? 0)/timing.loopMs)].join(':') : null;
        if (key !== loopKey) {
          if (loop) emitSounds(domain,[{targetKey:loop.targetKey,name:'stop',data:{eventId:loop.data.eventId}}]);
          loopKey = key;
          loop = active && sound?.cue('skill','player','loop'+timing.id,key);
          if (loop) emitSounds(domain,[loop]);
        }
        updateSkillStatus();
      };
      domain = scope.createRenderDomain({
        zIndex: 0,
        roots: sceneRoots(renderRoot, sceneGate.binding, transition.data, sound),
      });

      if (initialMapCandidate) lrss.maps.publish(initialMapCandidate, () => {});
      initialArrival.install();
      const snapshot = () => {
        const feedback = attackOwner?.feedback;
        return structuredClone({
          player: fieldState.player, cameraX, cameraY, movement: lrss.movement,
          contact: contactRuntime.state, context: lrss.combat?.context, eventSequence,
          ...(skillPlan?.hero && {combo:presentation.combo,finalAttack:!!presentation.finalAttack,stanceMs:presentation.stanceMs ?? 0}),
          ...(skillPlan?.energy && {energy:!!presentation.energy}),
          ...(skillPlan?.enchant && {enchant:presentation.enchant,magnet:presentation.magnet}),
          numbers: feedback?.numbers, markers: feedback?.markers, hits: feedback?.hits,
          ordinary: lrss.combat?.ordinary,
          mapId: activePlan.mapId, sceneEpoch, playerSessionToken, transportMs,
          elapsedMs: presentation.elapsedMs, reuse: presentation.reuseDeadlineBySkill,
          effects: presentation.effects.map(({key, elapsedMs, durationMs}) => ({key, elapsedMs, durationMs})),
        });
      };

      const adoptLogicalViewport = size => {
        if (!size || (size.width === logicalViewport?.width && size.height === logicalViewport?.height)) return;
        assertViewportRelayoutEnvelope(size);
        logicalViewport = size;
        publishPresentation();
      };

      let committedRanks, slots;
      let prepareFeedback = createFeedbackSlots(sceneEpoch);
      const rankedNode = (node, rank) => node.attrs['stack-rank'] === rank ? node :
        {...node, attrs:{...node.attrs, 'stack-rank':rank}};

      // Build a complete candidate without installing render caches or player authority.
      const stagePresentation = (nextField = fieldState, contactState = contactRuntime.state, camera = {cameraX:Number(cameraX),cameraY:Number(cameraY)}, outgoing = attackOwner?.feedback, attackRuntime = lrss.maps?.active.runtime, ordinaryFeedback = lrss.combat?.ordinary,
        {replacementCatalog,playerPresentation=presentation,prepareMobRender=lrss.maps?.prepareRender,relayout=false,slow=lrss.combat?.slow,stun=lrss.combat?.stun,seal=lrss.combat?.seal,playerEffects=lrss.combat?.playerEffects ?? [],clock=transportMs,dropField=drops}={}) => {
        const selection = contactBodySelection(contactState,playerPresentation,nextField,avatarTemplate,skillPlan);
        const {phase,bodyAttrs,hostAttrs} = selection;
        const numberTicket = numberProjection.prepare(contactState.numbers);
        const attackTicket = outgoing && attackProjection.prepare(outgoing,attackRuntime);
        const playerOrder = prepareMobRender && playerDynamicOrderKey(nextField.player,lrss.maps.active.depth);
        const ordinaryTicket = ordinaryFeedback && ordinaryProjection.prepare(ordinaryFeedback,attackRuntime,playerOrder);
        const numbers = numberTicket.output, attack = attackTicket?.output ?? {nodes:[],dynamics:[]};
        const ordinary = ordinaryTicket?.output ?? {nodes:[],dynamics:[]};
        const activeRenderChildren = scene.root.children;
        const worldItem = scene.get(PLAYER_WORLD_ITEM_KEY);
        const currentBody = worldItem.children[0];
        const sourceBody = currentBody.key===playerPresentation.activeBody.key ? currentBody : phase.bodyKind==='morph'
          ? morphRenderNode({key:playerPresentation.activeBody.key,action:phase.action,facing:bodyAttrs.facing,
            timing:phase.timing,actions:activeForm(skillPlan,playerPresentation.activeBody).actions,sceneEpoch,opacity:phase.opacity})
          : {...rekeyAvatarNode(avatarTemplate,playerPresentation.activeBody.key),
            data:{...avatarTemplate.data,presentation:{sceneEpoch,bodyKey:playerPresentation.activeBody.key}}};
        const bound = worldItem.data.avatarCatalog && sourceBody !== currentBody && sourceBody.tag === 'ms-avatar'
          ? avatarReference(sourceBody) : sourceBody;
        const body = {...bound,attrs:{...bound.attrs,...bodyAttrs}};
        // A morph changes the body binding, never the host's admitted atlas.
        // Only a loadout publication replaces the catalog in an existing scene.
        const host = replacementCatalog && worldItem.data.avatarCatalog
          ? {...worldItem,data:{...worldItem.data,avatarCatalog:replacementCatalog}} : worldItem;
        const placed = withLiveWorldPlacement(host,nextField.player);
        const player = {...placed,attrs:{...placed.attrs,...hostAttrs},
          data:placed.data.presentation?.bodyKey === body.key ? placed.data :
            {...placed.data,presentation:{sceneEpoch,bodyKey:body.key}},children:[body]};
        let playerTracks = outgoing?.projectile
          ? [...phase.effects, projectileTrack(outgoing.projectile, outgoing.contentPlan, sceneEpoch)] : phase.effects;
        if (playerPresentation.orbit && (skillPlan.combo || skillPlan.hero)) {
          playerTracks = [...playerTracks, ...comboOrbitTracks(playerPresentation.orbit,
            nextField.player, skillPlan.effects.comboOrbit.clip, sceneEpoch)];
        }
        const shadow = partnerFrame(playerPresentation.partner,skillPlan?.shadowPartner,nextField.player,body.attrs);
        if (shadow) playerTracks = [...playerTracks, {...shadow, key:'player:adventure:partner:e'+sceneEpoch+':'+playerPresentation.partner.serial,
          clip:skillPlan.effects[PARTNER_LAYER].clip,orderSerial:0,componentIndex:3,relation:'before'}];
        const volleyIndex = playerTracks.length;
        if (outgoing?.grenades || outgoing?.bursts) playerTracks = [...playerTracks,...grenadeTracks(outgoing,sceneEpoch)];
        if (outgoing?.companion) playerTracks = [...playerTracks,summonTrack(outgoing,sceneEpoch)];
        if (outgoing?.companion?.id===PHOENIX) {
          for (const tile of phoenixTiles(outgoing.companion))
            playerTracks.push(projectileTrack(tile,outgoing.contentPlan,sceneEpoch));
        }
        if (playerPresentation.activeCast?.chargeMs!==undefined) {
          const phases=chargeFrames(playerPresentation.activeCast,nextField.player);
          playerTracks=[...playerTracks,...phases.map(shot=>projectileTrack(shot,{skills:skillPlan.attacks},sceneEpoch))];
        }
        if (attack.tiles) playerTracks = [...playerTracks, ...attack.tiles];
        const nodes = [...numbers.nodes,...attack.nodes,...ordinary.nodes];
        const order = [...numbers.dynamics,...attack.dynamics,...ordinary.dynamics];
        // Only short-lived projectile tracks have no external render-key
        // consumers. Transform readiness stays on its dedicated element.
        const otherShots = playerOrder && playerTracks.some(t => t.effectClass === 'projectile');
        const volley = playerOrder && !otherShots && outgoing?.volleys &&
          projectEruptionVolley(outgoing.volleys,outgoing.contentPlan,playerOrder,sceneEpoch,{nodes,dynamics:order});
        if (!volley && outgoing?.volleys?.shots.length) playerTracks = [...playerTracks.slice(0,volleyIndex),
          ...outgoing.volleys.shots.map(shot=>projectileTrack(shot,outgoing.contentPlan,sceneEpoch)), ...playerTracks.slice(volleyIndex)];
        if (playerOrder && (otherShots || outgoing?.volleys?.shots.length)) {
          const shots = volley || projectPlayerProjectiles(playerTracks.filter(track => track.effectClass === 'projectile'), playerOrder, sceneEpoch);
          if (import.meta.wtFrameTiming) frameTiming.projectiles(shots.nodes.length);
          nodes.push(...shots.nodes);
          order.push(...shots.dynamics);
          playerTracks = playerTracks.filter(track => track.effectClass !== 'projectile');
        }
        const effects = playerTracks.map(effect=>effectRenderNode({key:effect.key,
          worldX:effect.origin?.worldX ?? nextField.player.worldX,
          worldY:effect.origin?.worldY ?? nextField.player.worldY,rank:'1',
          facing:effect.facing ?? bodyAttrs.facing,timing:effect.timing,clip:effect.clip,alpha:effect.alpha,opacity:effect.opacity,scale:effect.scale,
          presentation:effect.presentation ?? {sceneEpoch,effectKey:effect.key,notifyReady:false},visible:effect.visible ?? true}));
        const skillEffects = projectCasterEffects(attackRuntime);
        for (const slot of [seal, stun, slow, ...playerEffects]) if (slot) skillEffects.push(
          projectControlFeedback(slot,attackRuntime.combatContext,body.key,contactVisuals[playerPresentation.activeBody.morphId] ?? contactVisuals[phase.bodyKind],bodyAttrs,nextField.player));
        effects.push(...skillEffects.map(entry => entry.node));
        const feedback = prepareFeedback(nodes, order, outgoing?.volleys && eruptionNumberReserve(outgoing));
        const loose = dropField.items.length && projectDrops(dropField,dropPlan.clips,sceneEpoch,nextField.player,
          contactVisuals[playerPresentation.activeBody.morphId] ?? contactVisuals[phase.bodyKind],bodyAttrs,loadouts?.['chief-bandit']?.plan.blasts);
        if (loose) effects.push(...loose.nodes);
        const transient = [player,...effects,...feedback.nodes];
        const dynamics = loose ? [...feedback.dynamics,...loose.dynamics] : feedback.dynamics;
        const renderCandidate = prepareMobRender?.(nextField.player,[...playerTracks,...skillEffects.map(entry => entry.effect)],dynamics,attackRuntime,mobViewBounds(camera, logicalViewport));
        let children, capacity;
        const nextRanks = renderCandidate?.ranks;
        const reuseSlots = nextRanks && committedRanks && !renderCandidate.births.length && !renderCandidate.removeKeys.length &&
          (nextRanks.orderedKeys === committedRanks.orderedKeys ||
            (nextRanks.orderedKeys.length === slots.size && nextRanks.orderedKeys.every(key => slots.has(key))));
        if (import.meta.wtFrameTiming) frameTiming.layout(!!nextRanks && nextRanks === committedRanks,
          !nextRanks ? 'unbound' : !committedRanks ? 'initial' : !reuseSlots ? 'membership' :
            nextRanks.ranks === committedRanks.ranks ? 'sameOrder' : 'depth');
        if (reuseSlots) {
          // Sibling slots follow insertion order. A depth crossing only
          // updates stack-rank via the map's patches and the live transients.
          children = activeRenderChildren.slice();
          for (const node of transient) {
            const slot = slots.get(node.key);
            if (slot === undefined) throw new Error('missing dynamic render slot ' + node.key);
            children[slot] = rankedNode(node, nextRanks.ranks[node.key]);
          }
        } else {
          const statics = activeRenderChildren.filter(child=>child.key!==PLAYER_WORLD_ITEM_KEY
            && child.tag!=='ms-effect' && child.tag!=='ms-damage-number');
          const assembled = [...statics,...transient,...(renderCandidate?.births ?? [])];
          const fallback = !nextRanks && playerStackRankPlan(assembled,nextField.player,playerTracks,currentRankCapacity,dynamics);
          capacity = nextRanks?.capacity ?? fallback.capacity;
          const byKey = new Map(assembled.map(child=>[child.key,child]));
          const rankedChildren = new Map();
          const addRank = (key,rank) => {
            const child=byKey.get(key);if(!child)throw new Error(`missing live rank node ${key}`);
            rankedChildren.set(key, rankedNode(child, rank));
          };
          if (nextRanks) for (const key of nextRanks.orderedKeys) addRank(key,nextRanks.ranks[key]);
          else for (const {key,rank} of fallback) addRank(key,rank);
          children = stableChildren(activeRenderChildren,rankedChildren,assembled.filter(child=>!scene.get(child.key)).map(child=>child.key));
        }
        const cameraPatches = viewUpdates(camera, logicalViewport, relayout);
        for (const entry of portalIndex?.entries ?? []) if(entry.type===10 || entry.type===11) {
          const key=`portal:map${portalIndex.mapId}:${entry.sourceOrder}:visual${sceneEpoch ? `:e${sceneEpoch}` : ''}`;
          if (scene.get(key)) cameraPatches.push({key,attrs:{set:{visible:playerInPortalRevealBox(nextField.player,entry) ? 'true':'false'}}});
        }
        const door=stationPatch(portalIndex,children,clock);
        const updates = [
          ...(renderCandidate?.nodes ?? []), ...cameraPatches,
          {key:sceneRootKey, attrs:{set:{'camera-x':decimalAttr(camera.cameraX),'camera-y':decimalAttr(camera.cameraY)}}},
        ];
        if (door) updates.push(door);
        const batch = scene.prepare({children, updates});
        return {root:batch.root, publish:() => publishSceneChanges(domain,batch), commit() {
          renderCandidate?.commit?.();numberTicket.commit();attackTicket?.commit();ordinaryTicket?.commit();
          batch.commit();
          feedback.commit();
          currentRankCapacity = nextRanks?.capacity ?? capacity;
          committedRanks = nextRanks;
          if (!reuseSlots) slots = new Map(children.map((node, i) => [node.key, i]));
          avatarAction=bodyAttrs.action;
        }};
      };

      const publishPresentation = ({replacementCatalog} = {}) => {
        const view = logicalViewport ? applyCameraToFieldState(fieldState,logicalViewport,activePlan)
          : {fieldState,camera:{cameraX:Number(cameraX),cameraY:Number(cameraY)}};
        const relayout = logicalViewport && (logicalViewport.width !== projectedViewportWidth ||
          logicalViewport.height !== projectedViewportHeight);
        const staged = stagePresentation(view.fieldState, contactRuntime.state, view.camera,
          undefined, undefined, undefined, {relayout, replacementCatalog});
        staged.publish();
        staged.commit();
        fieldState = view.fieldState;
        cameraX = staged.root.attrs['camera-x'];
        cameraY = staged.root.attrs['camera-y'];
        if (relayout) { projectedViewportWidth = logicalViewport.width; projectedViewportHeight = logicalViewport.height; }
      };

      function installLoadout({plan, avatar}) {
        if (plan === skillPlan) return;
        const previous = {skillPlan, avatarTemplate, contactVisuals, presentation};
        const {elapsedMs, bodySerial, castSerial, effectSerial} = presentation;
        const next = {...createPresentationState(sceneEpoch), elapsedMs, bodySerial, castSerial, effectSerial};
        next.activeBody.key = allocateBodyKey(next, 'avatar');
        const refresh = role => {
          const {key, data} = skillManifest(activePlan, role);
          skillResourceDomain.update({nodes:[{key, data:{set:data}}]});
        };
        contactVisuals = prepareContactVisuals(avatar, plan);
        skillPlan = plan;
        avatarTemplate = avatar;
        presentation = next;
        try {
          refresh(plan);
          publishPresentation({replacementCatalog:createAvatarCatalog(avatar)});
        } catch (error) {
          ({skillPlan, avatarTemplate, contactVisuals, presentation} = previous);
          refresh(skillPlan);
          throw error;
        }
        installBodyCarrier(lrss, next);
        syncCharge();
        contactRuntime.bodyChanged();
        attackOwner = lrss.combat.attack;
        repeatButton = repeatBody = null;
      }

      const stepAvatarMovement=(state,intent,jumpPressed,activeMotionScale,sealed=!sceneGate.ready,blockClimb=presentation.activeBody.morphId==='1932000')=>lrss.stepMovement(
        state,intent,footholdCollisionPlan,ropeCollisionPlan,movementConfig,activePlan.mapEnvironment,
        {jumpPressed:jumpPressed&&!intent.down,jumpHeld:intent.jump===true,dropPressed:jumpPressed&&intent.down===true,
          flashJump:skillPlan?.flashJump,sealed,blockClimb,
          ...(activeMotionScale===undefined?{}:{activeMotionScale}),portalEntries:portalIndex?.entries,fieldLimit:activePlan.mapEnvironment?.fieldLimit??0});

      const locomotionBodyAction=()=>displayedBodyAction({kind:presentation.activeBody.kind,
        locomotion:fieldState.player.locomotion,ropeLadder:fieldState.movement?.ropeContact?.l===1,
        avatarAction:projectAvatarLocomotionAttrs(fieldState).action,skillAction:null});

      function showStance(body, movement, cues, outcome) {
        if (!outcome?.resisted || !skillPlan.hero) return;
        body.effects.push(movementEffect(body,skillPlan,{id:'special1121002',facing:movement.facing}));
        if (sound) cues.push(sound.cue('skill','player','1121002_1',outcome.eventId));
      }
      function collectMovementSound(cues, movement) {
        if (sound && movement.flashJump) cues.push(sound.cue('skill','player',movement.flashJump.id,movement.tickIndex));
      }

      function advanceDrops(previous, player, pickup, cues) {
        if (!previous.items.length) return previous;
        const next = stepDrops(previous,fixedStepMs,{player,pickup});
        if (sound) for (const event of next.events)
          cues.push(event.clip === 'hit4211006' ? sound.cue('skill','player',event.clip,event.id)
            : sound.cue('game','drops',event.clip,event.id,dropVolume(event,player)));
        return next.field;
      }

      let retryingCombatPublication = false;
      const runCombatTicks = (count) => {
        const cues = [];
        let nextDrops = drops;
        let portalDecision=null;
        const gate=automaticPortalGate.fork();
        let clock=transportMs;
        if (import.meta.wtFrameTiming) frameTiming.startPrepare();
        let {ticket,field:nextField,movement:nextMovement,body:nextPresentation,jump}=prepareActorTicks({
          holdingBow:heldButtons.includes('east'),westPressed,
          handler:lrss,combat:lrss.combat,count,segments:footholdCollisionPlan.segments,mapPlan:activePlan,runtime:lrss.maps.active.runtime,
          body:presentation,field:fieldState,movement:lrss.movement,jump:jumpLatch,intent:movementIntent,
          forkBody:forkPresentation,stepMovement:stepAvatarMovement,writes:body=>avatarExecutionWrites(body,skillPlan,timing),ready:sceneGate.ready,
          ordinaryPrepared:sceneGate.ready&&ordinaryPlan!==null,travelPending:field=>field.portalTravel?.phase==='preparing',
          avatar:avatarTemplate,skillPlan,visuals:contactVisuals,
          afterTick(result,{body,field,movement,stunned,runtime,pickup}){
            showStance(body,movement,cues,result.outcome);
            collectMovementSound(cues,movement);
            const cast = body.activeCast;
            if (sound && cast?.body.offsetMs && cast.elapsedMs - cast.body.offsetMs < fixedStepMs)
              cues.push(sound.cue('skill','player',ASSASSINATE_FINISH,cast.serial));
            nextDrops = advanceDrops(nextDrops,field.player,pickup,cues);
            nextDrops = earnDrops(nextDrops,footholdCollisionPlan.segments,body,skillPlan,combatBusiness(result)?.outgoing);
            if (sound) collectSounds(cues, sound, runtime, field.player, {
              outgoing: combatBusiness(result)?.outgoing, numbers: result.attack.feedback.numbers, volleys: result.attack.feedback.volleys,
              companion:result.attack.feedback.companion, bursts: result.attack.feedback.bursts,
              incoming: result.outcome, starts: result.source.starts, skills: true,
            });
            clock+=fixedStepMs;
            portalDecision=automaticPortalDecision(gate,field,movement,body,stunned);
            const transfer=!portalDecision && sceneGate.ready && passengerTransfer(field,clock);
            if(transfer) portalDecision=evaluatePortalCandidate({activePlan,fieldState:field,candidate:transfer});
            if(!portalDecision&&result.banish){
              const binding=result.banish,decision=evaluatePortalCandidate({activePlan,fieldState:field,candidate:{
                name:'mobSkill/'+binding.skillId+'/'+binding.level,targetMap:binding.destination.field,targetName:binding.destination.portal}});
              if(decision.type==='cross-map')portalDecision={...decision,banish:binding};
            }
            return !portalDecision;
          },
        });
        if (import.meta.wtFrameTiming) frameTiming.prepared();
        const view=logicalViewport ? applyCameraToFieldState(nextField,logicalViewport,activePlan)
          : {fieldState:nextField,camera:{cameraX:Number(cameraX),cameraY:Number(cameraY)}};
        nextField=view.fieldState;
        const relayout=logicalViewport && (logicalViewport.width!==projectedViewportWidth || logicalViewport.height!==projectedViewportHeight);
        const staged=stagePresentation(nextField,ticket.state,view.camera,ticket.attack.feedback,ticket.runtime,ticket.ordinary,
          {clock,playerPresentation:nextPresentation,prepareMobRender:ticket.prepareRender,relayout,slow:ticket.slow,stun:ticket.stun,seal:ticket.seal,playerEffects:ticket.playerEffects,dropField:nextDrops});
        if (import.meta.wtFrameTiming) frameTiming.staged(ticket.attack.feedback);
        let rejected=false;
        try {
          ticket.publish(()=>{
            try {
              staged.publish();
            } catch(error){rejected=true;throw error;}
          });
        } catch(error){
          if(!rejected)throw error;
          simAccumulatorMs+=count*fixedStepMs;
          if(!retryingCombatPublication){
            retryingCombatPublication=true;
            try { globalThis.console?.warn?.('[adventure-map] combat render rejected, retry pending',error.message); }
            catch { /* Diagnostics must not consume the pending ticks. */ }
          }
          return;
        }
        if (import.meta.wtFrameTiming) frameTiming.published();
        retryingCombatPublication=false;
        transportMs=clock;
        staged.commit();
        if (import.meta.wtFrameTiming) frameTiming.committed();
        drops = nextDrops;
        westPressed = false;
        if (presentation.enchant !== nextPresentation.enchant || presentation.energy !== nextPresentation.energy ||
            skillPlan?.hero && !!presentation.combo !== !!nextPresentation.combo) repeatButton = null;
        fieldState=nextField;lrss.movement=nextMovement;presentation=installBodyCarrier(lrss,nextPresentation);jumpLatch=jump;
        attackOwner=lrss.combat.attack;eventSequence=lrss.combat.eventSequence;automaticPortalGate=gate;
        cameraX=staged.root.attrs['camera-x'];cameraY=staged.root.attrs['camera-y'];
        if(relayout){projectedViewportWidth=logicalViewport.width;projectedViewportHeight=logicalViewport.height;}
        emitSounds(domain, cues);
        syncCharge();
        menu?.cleanse(canCleanse(lrss.combat));
        if(portalDecision){
          if(portalDecision.type==='same-map'){
            simAccumulatorMs+=(count-ticket.executed)*fixedStepMs;
            applySameMapPortalCommit(portalDecision.commit);
          }
          else startCrossMapPortalPrepare(portalDecision);
        }
      };

      const runSimulationTicks = (count) => {
        if (lrss.combat) {
          // Retry on a simulation boundary, never via browser key-repeat or a recursive wall clock.
          while (count > 0) {
            // West and North can arrive in either order within the same tick.
            if (northPressed) {
              runCombatTicks(1);
              count--;
              if (retryingCombatPublication || !transition.playable || fieldState.portalTravel?.phase === 'preparing') {
                simAccumulatorMs += count*fixedStepMs;
                return;
              }
              northPressed = false;
              admitAvatarSkill({action:'down',button:'north'},true);
              continue;
            }
            if (repeatBody !== presentation.activeBody.key || !heldButtons.includes(repeatButton) ||
                (skillPlan?.summonBindings && repeatSummon !== presentation.summon?.serial)) repeatButton = null;
            if (!repeatButton) return runCombatTicks(count);
            if (!presentation.activeCast) admitAvatarSkill({action:'down',button:repeatButton},true);
            runCombatTicks(1);
            count--;
            if (retryingCombatPublication || !transition.playable || fieldState.portalTravel?.phase === 'preparing') {
              simAccumulatorMs += count*fixedStepMs;
              break;
            }
          }
          return;
        }
        const cues = [];
        let poseAction = avatarAction;
        for (let index = 0; index < count; index += 1) {
          if (!sceneGate.ready || !chargeSupported(presentation.activeCast,lrss.movement) || fieldState.portalTravel?.phase==='preparing') cancelCharge(presentation);
          const sequenceActive = presentation.activeCast != null && !mobileCast(presentation);
          if (sequenceActive) jumpLatch = false;
          const jumpPressed = sequenceActive ? false : jumpLatch;
          if (jumpPressed) jumpLatch = false;
          const intent = sequenceActive ? movementIntentDuringSkillBody(movementIntent, presentation.activeCast.facing) : movementIntent;
          const previousPlayer = lrss.movement;
          const previousMobs = contactMobPositions(lrss.maps?.active.runtime);
          const previousBodyKey = presentation.activeBody.key;
          lrss.movement=stepAvatarMovement(lrss.movement,intent,jumpPressed);
          if (!chargeSupported(presentation.activeCast,lrss.movement)) cancelCharge(presentation);
          if (mobileCast(presentation)) presentation.activeCast.facing=lrss.movement.facing;
          collectMovementSound(cues,lrss.movement);
          fieldState = applyMovementToFieldState(fieldState, lrss.movement);
          lrss.maps?.tick();
          let locomotionName = locomotionBodyAction();
          if (!sequenceActive && locomotionName !== poseAction) {
            presentation.locomotionElapsedMs = 0;
            poseAction = locomotionName;
          }
          if (attackOwner) {
            const attack = stepPlayerAttackRuntime(lrss.maps, attackOwner, { presentation, player: fieldState.player, eventSequence,
              support:{footholdId:lrss.movement.contact?.footholdId,layer:lrss.movement.layer,platform:lrss.movement.platform,facing:lrss.movement.facing} });
            if (sound) collectSounds(cues, sound, lrss.maps.active.runtime, fieldState.player,
              {outgoing: attackBusiness(attack), numbers: attack.owner.feedback.numbers, volleys: attack.owner.feedback.volleys,
                companion:attack.owner.feedback.companion, bursts: attack.owner.feedback.bursts});
            if (attack.error && !attackOwner.state.error) {
              try { globalThis.console?.error?.('[adventure-map] attack settlement error', attack.error); }
              catch { /* Diagnostics cannot change an already settled business transaction. */ }
            }
            const release=attackBusiness(attack).released;
            if (release?.hero) applyHeroRelease(presentation,release);
            else if (release && presentation.combo) presentation.combo=releaseCombo(presentation.combo,release.cast,release.count);
            attackOwner = attack.owner; eventSequence = attack.eventSequence;
          } else if (presentation.activeCast?.dawn?.id===DAWN.panic) {
            const {elapsedMs,dawn}=presentation.activeCast;
            if (elapsedMs<dawn.atMs && elapsedMs+fixedStepMs>=dawn.atMs)
              presentation.combo=releaseCombo(presentation.combo,dawn,0);
          }
          const contact = contactRuntime.step({ready:sceneGate.ready,previousPlayer,movement:lrss.movement,
            runtime:lrss.maps?.active.runtime,previousMobs,presentation,fieldState,avatar:avatarTemplate,
            skillPlan,visuals:contactVisuals,eventSequence});
          eventSequence = contact.state.eventSequence;
          lrss.movement=contact.movement;
          showStance(presentation,lrss.movement,cues,contact.outcome);
          fieldState=applyMovementToFieldState(fieldState,lrss.movement);
          const afterContactAction=locomotionBodyAction();
          if(!sequenceActive && afterContactAction!==locomotionName) presentation.locomotionElapsedMs=0;
          locomotionName=afterContactAction;
          lrss.withAvatarWrites({...avatarExecutionWrites(presentation,skillPlan,timing),
            bodyChanged:avatarSkillWrites(skillAdmissionHost).bodyChanged},writes=>{
          writes.write('advance',previousPlayer,lrss.movement);
          writes.write('morph',fieldState);
          if (presentation.activeBody.key!==previousBodyKey) writes.write('bodyChanged');
          });
          if (!sequenceActive || !presentation.activeCast?.body) poseAction = locomotionName;
          drops = advanceDrops(drops,fieldState.player,westPressed,cues);
          westPressed = false;
          if (tryAutomaticPortalTravel()) {
            if (transition.playable) simAccumulatorMs += (count - index - 1) * fixedStepMs;
            break;
          }
        }
        publishPresentation();
        emitSounds(domain, cues);
        syncCharge();
      };

      const drainSimulation = (elapsedMs) => {
        const plan = planSchedulerDrain(elapsedMs, simAccumulatorMs, timing);
        simAccumulatorMs = plan.nextAccumulatorMs;
        if (plan.diagnostic) {
          schedulerDiscardedTicks += plan.diagnostic.discardedTicks;
          try {
            globalThis.console?.warn?.(
              `[adventure-map] ${plan.diagnostic.code}`,
              Object.freeze({
                discardedTicks: plan.diagnostic.discardedTicks,
                totalDiscardedTicks: schedulerDiscardedTicks,
              }),
            );
          } catch {
            // Diagnostics are best-effort and never become simulation fate.
          }
        }
        if (plan.ticksToRun > 0) {
          if (import.meta.wtFrameTiming && lrss.combat) frameTiming.drain(plan, runSimulationTicks);
          else runSimulationTicks(plan.ticksToRun);
        }
      };

      const viewportSize = () => logicalViewport;

      const applySameMapPortalCommit = commit => {
        repeatButton = null;
        cancelHeldMagnet();
        return commitSameMap(commit);
      };
      const commitSameMap = (commit) => lrss.withAvatarWrites(
        portalExecutionWrites(contactRuntime,attackOwner,()=>lrss.maps.active.runtime),writes=>{
        const combat=lrss.combat;
        const ticket=writes.write('transition',combat?{kind:'teleport',context:nextCombatContext(combat.context)}:{kind:'teleport'});
        const nextAttack=combat?ticket.attack:writes.write('cancel',{sameMap:true});
        const staged=stagePresentation(commit.fieldState,ticket.state,commit.camera,
          combat?ticket.attack.feedback:nextAttack?.feedback,combat?ticket.runtime:nextAttack?.ticket.runtime,
          combat?ticket.ordinary:undefined,{...(combat && {playerEffects:ticket.playerEffects}),
            ...(presentation.grenadeAt !== undefined && {playerPresentation:{...presentation,grenadeAt:undefined}}),
            ...(presentation.activeCast?.chargeMs !== undefined && {playerPresentation:{...presentation,activeCast:null,locomotionElapsedMs:0}})});
        if(!combat)nextAttack?.ticket.assertCurrent();
        // Keep the installed scene, its transition gate and decoded resources on an intra-field move.
        try {
          (combat ?? contactRuntime).publishTransition(ticket,()=>{
            try { staged.publish(); } catch (cause) { throw new PortalRenderPublicationError(cause); }
            staged.commit();
          });
        } catch(error) { if(error instanceof PortalRenderPublicationError)return;throw error; }
        if(combat){
          attackOwner=combat.attack;eventSequence=combat.eventSequence;
        }else{
          nextAttack?.ticket.commit();
          attackOwner=nextAttack;
        }
        presentation.grenadeAt = undefined;
        fieldState=commit.fieldState;lrss.movement=commit.movementState;
        if (cancelCharge(presentation)) syncCharge();
        if(combat)ordinaryProjection.clear();
        menu?.cleanse(canCleanse(combat));
        automaticPortalGate.arrive(portalIndex,fieldState.player);
        cameraX=decimalAttr(commit.camera.cameraX);cameraY=decimalAttr(commit.camera.cameraY);
      });

      const applyCrossMapPortalCommit = (commit, skillSeed, banish, preparedResources) => {
        const handoff = preparePortalHandoff({
          lrss, activePlan, ordinaryPlan, contactRuntime, presentation, skillPlan,
          attackOwner, attackContent, eventSequence, heldButtons, viewportSize, sceneGate,
          skillImages, prepareResourceDomain, domain, decimalAttr, transition,
          prepareAudio: (plan, epoch) => prepareAudio(audioPlan, plan, epoch),
          installResources(nextResources) {
            skillResourceDomain.close();
            skillResourceDomain = nextResources;
          },
          installCombat({nextCombat,nextContactVisuals,nextAttack,nextSceneBinding}) {
            if(nextCombat){lrss.combat=nextCombat;contactRuntime=nextCombat;ordinaryProjection.clear();}
            contactVisuals=nextContactVisuals;numberProjection.clear();
            attackOwner = nextAttack; attackProjection?.clear();
            sceneGate.commit(nextSceneBinding);

          },
          installPresentation({next,targetAvatar,sound:nextSound,nextAvatarNode,nextCameraX,nextCameraY,avatarAttrs,nextMovementIntent,nextPresentation,committedViewport,arrival}) {
            sound = nextSound;
            activePlan = next.activePlan;
            projection = next.projection;
            footholdCollisionPlan = next.footholdCollisionPlan;
            drops = enterDropField(dropPlan,activePlan.mapId,footholdCollisionPlan.segments);
            westPressed = northPressed = false;
            ropeCollisionPlan = next.ropeCollisionPlan;
            movementConfig = next.movementConfig;
            portalIndex = next.portalIndex;
            fieldState = next.fieldState;
            arrival.install();
            automaticPortalGate.arrive(portalIndex, fieldState.player);
            sceneEpoch = next.sceneEpoch;
            sceneRootKey = next.sceneRootKey;
            committedRanks = slots = undefined;
            scene = createSceneProjection(next.renderRoot, import.meta.wtFrameTiming ? {probe:frameTiming.scene(sceneEpoch)} : undefined);
            prepareFeedback = createFeedbackSlots(sceneEpoch);
            viewUpdates = createFieldView(scene);
            if (committedViewport && typeof committedViewport === "object") {
              projectedViewportWidth = committedViewport.width;
              projectedViewportHeight = committedViewport.height;
            } else {
              projectedViewportWidth = null;
              projectedViewportHeight = null;
            }
            currentRankCapacity = lrss.maps?.active.ranks.capacity ?? 4;
            avatarNode = nextAvatarNode;
            cameraX = nextCameraX;
            cameraY = nextCameraY;
            avatarAction = avatarAttrs.action;
            presentation = installBodyCarrier(lrss,nextPresentation);
            avatarTemplate = targetAvatar ?? nextAvatarNode ?? avatarTemplate;
            simAccumulatorMs = 0;
            movementIntent = nextMovementIntent;
          },
        }, commit, skillSeed, banish, preparedResources);
        handoff.commit();
        // The old scene's audio player has been unmounted with its hold.
        loop = loopKey = null;
        menu?.arrived();
        menu?.cleanse(canCleanse(lrss.combat));
        if (skillPlan?.enchant || skillPlan?.hero || skillPlan?.energy) updateSkillStatus();
      };

      const startCrossMapPortalPrepare = decision => {
        presentation.grenadeAt = undefined;
        repeatButton = null;
        cancelHeldMagnet();
        return prepareCrossMap(decision);
      };
      const prepareCrossMap = createPortalPreparation({
        travelFailed: () => menu?.travelFailed(),
        lifetime: lrss.transfers, scope, domain, transition, signal, bootstrapMapId: bootstrap.value.mapId,
        get transportMs() { return transportMs; },
        get fieldState() { return fieldState; }, set fieldState(value) { fieldState = value; },
        get activePlan() { return activePlan; }, get sceneEpoch() { return sceneEpoch; },
        get movement() { return lrss.movement; }, get maps() { return lrss.maps; },
        get combat() { return lrss.combat; }, get closed() { return closed; }, get fatalCode() { return fatalCode; },
        viewport: viewportSize, prepareResourceDomain, applySafely, applyCrossMapPortalCommit,
        onWallClock: () => onWallClock(),
      }, ADVENTURE_FAILURE_CODES.portalSceneReplaceFailed);

      const tryPortalTravel = (upEdge) => {
        if (!upEdge || lrss.combat?.stun || presentation.stunnedUntil > presentation.elapsedMs) return false;
        const decision = evaluatePortalOnUpEdge({
          transportMs, activePlan,
          portalIndex,
          fieldState,
          movementState: lrss.movement,
          viewport: viewportSize(),
        });
        if (decision.type === "none") return false;
        if (decision.type === "same-map") {
          applySameMapPortalCommit(decision.commit);
          return true;
        }
        startCrossMapPortalPrepare(decision);
        return true;
      };

      function automaticPortalDecision(gate,field,movement,playerPresentation,stunned=false) {
        const blocked=stunned || !sceneGate.ready || playerPresentation.activeCast!=null || field.portalTravel?.phase==='preparing';
        const candidate=gate.poll(portalIndex,field.player,blocked);
        if(!candidate)return null;
        const decision=evaluatePortalCandidate({activePlan,portalIndex,fieldState:field,movementState:movement,viewport:logicalViewport,candidate});
        return decision.type==='none' ? null : decision;
      }

      const tryAutomaticPortalTravel = () => {
        const decision=automaticPortalDecision(automaticPortalGate,fieldState,lrss.movement,presentation);
        if(!decision)return false;
        if (decision.type === "same-map") applySameMapPortalCommit(decision.commit);
        else startCrossMapPortalPrepare(decision);
        return true;
      };

      const onWallClock = () => {
        if (!session.running || closed || fatalCode !== null) return;
        const now = performance.now();
        const elapsed = wallClockLast === null ? WALL_CLOCK_POLL_MS : Math.max(0, now - wallClockLast);
        wallClockLast = now;
        applySafely(() => {
          if (transition.running) drainSimulation(elapsed);
          else { simAccumulatorMs = 0; jumpLatch = false; }
          lrss.maps?.cleanup(now);
        }, ADVENTURE_FAILURE_CODES.simulationFailed);
      };

      unsubscribeViewport = scope.viewport.subscribe(
        () => applySafely(
          () => adoptLogicalViewport(logicalViewportFromScreen(scope.viewport.current)),
          ADVENTURE_FAILURE_CODES.viewportProjectionFailed,
        ),
      );
      const resolutionSubscription = await scope.events.subscribe(
        [VIEWPORT_RESOLUTION_CHANNEL, BODY_READY_CHANNEL, EFFECT_READY_CHANNEL],
        (event) => applySafely(
          () => {
            if (event.channel === EFFECT_READY_CHANNEL && [EFFECT_READY_EVENT, EFFECT_FAILED_EVENT].includes(event.type)) {
              const binding = event.payload?.data;
              if (event.payload?.targetKey === binding?.effectKey) markTransformEffectReady(presentation, binding, event.type === EFFECT_FAILED_EVENT);
              return;
            }
            if (event.channel === BODY_READY_CHANNEL && event.type === BODY_READY_EVENT) {
              const binding = event.payload?.data;
              if (event.payload?.targetKey === binding?.bodyKey) markPresentationBodyReady(presentation, binding);
              return;
            }
            adoptLogicalViewport(logicalViewportFromResolutionEvent(event));
          },
          ADVENTURE_FAILURE_CODES.viewportProjectionFailed,
        ),
      );
      closeResolutionEvents = () => resolutionSubscription?.close?.();
      if (signal.aborted) return cancelled();

      const skillAdmissionHost={
        onWallClock,publishPresentation,transition,
        get heldButtons(){return heldButtons;},
        get drops(){ return drops; },
        get movement(){ return lrss.movement; }, get intent(){ return movementIntent; },
        land({movement, readyAt}, skillId) {
          const prior = {movement:lrss.movement, fieldState, effects:presentation.effects, serial:presentation.effectSerial};
          const flash = movementEffect(presentation,skillPlan,{id:skillId,facing:movement.facing});
          try {
            presentation.effects = [...prior.effects, flash];
            lrss.movement = movement;
            fieldState = applyMovementToFieldState(fieldState, movement);
            publishPresentation();
            presentation.teleportReadyAt = readyAt;
            jumpLatch = false;
          } catch (error) {
            presentation.effects = prior.effects;
            presentation.effectSerial = prior.serial;
            lrss.movement = prior.movement;
            fieldState = prior.fieldState;
            throw error;
          }
        },
        cancelCharge:interruptCharge,
        skillAccepted(skillId, serial) {
          if (sound) emitSounds(domain, [sound.cue('skill', 'player', skillId, serial)]);
        },
        get closed(){return closed;},get fatalCode(){return fatalCode;},
        get presentation(){return presentation;},get skillPlan(){return skillPlan;},
        get fieldState(){return fieldState;},get activePlan(){return activePlan;},
        get sceneGate(){return sceneGate;},get combat(){return lrss.combat;},
        get runtime(){return lrss.maps?.active.runtime;},
        get contactRuntime(){return contactRuntime;},
        get attackOwner(){return attackOwner;},set attackOwner(value){attackOwner=value;},
        withWrites(work, landing, reserved){
          const writes = avatarSkillWrites(skillAdmissionHost);
          if (!skillPlan?.darkSight && !skillPlan?.enchant && !skillPlan?.hero) return lrss.withAvatarWrites(writes,work);
          // Publish the old-position lock, new position and cast as one change.
          const prior = {presentation,fieldState,drops,movement:lrss.movement};
          presentation = forkPresentation(presentation);
          let commitAttack;
          const admit = writes.admitAttack;
          writes.admitAttack = selection => {
            if (!lrss.combat) {
              commitAttack = () => admit(selection);
              return;
            }
            const prepared = lrss.combat.prepareAdmission(presentation.activeCast,{
              selection,ready:sceneGate.ready,crossMapPreparing:fieldState.portalTravel?.phase==='preparing'});
            commitAttack = () => {attackOwner=prepared();};
          };
          writes.publish = () => {
            if (reserved) drops = reserved;
            if (landing) {
              lrss.movement = landing;
              fieldState = applyMovementToFieldState(fieldState,landing);
            }
            publishPresentation();
          };
          try {
            lrss.withAvatarWrites(writes,work);
            commitAttack?.();
            if (landing) jumpLatch = false;
            installBodyCarrier(lrss,presentation);
          } catch (error) {
            ({presentation,fieldState,drops}=prior);
            lrss.movement=prior.movement;
            throw error;
          }
        },
      };
      const admitAvatarSkill=createAvatarSkillAdmission(skillAdmissionHost);

      // The map is still bound but paused during this read. The session runs
      // the returned command once, before the first simulation or input.
      async function bindTravel(frame) {
        const source = activePlan;
        let candidate;
        try {
          const record = await scope.content.record(ADVENTURE_DATABASE_PATH,
            'struct.AdventureWorldMapPlan', 'default', {signal});
          candidate = worldMapCandidate(record.value, frame.params.travel, source.mapId);
        } catch (error) {
          if (!signal.aborted) console.warn('World map destination unavailable', error);
        }
        return () => {
          wallClockLast = performance.now();
          if (session.frame !== frame || !session.running || signal.aborted) return;
          if (candidate && activePlan === source && transition.playable && sceneGate.ready &&
              !closed && fatalCode === null && fieldState.portalTravel?.phase !== 'preparing') {
            const decision = evaluatePortalCandidate({activePlan, fieldState, candidate});
            if (decision.type === 'cross-map') {
              startCrossMapPortalPrepare(decision);
              return;
            }
          }
          menu?.travelFailed();
        };
      }

      function attach(frame, resume) {
        if (resume) {
          if (!menu && frame.params.settings !== undefined) throw new TypeError('Settings unavailable');
          menu?.resume(frame);
        }
        if (lrss.maps?.active.npc) npcFrameOwners.set(frame, lrss.maps);
        frameSnapshots.set(frame, snapshot);
        resetInput();
        const grenade = grenadeReleaseInput();
        wallClockHandle = globalThis.setInterval(onWallClock, WALL_CLOCK_POLL_MS);
        const acceptsInput = () => session.running && session.frame === frame;
        let switching = false;
        const input = createSessionInput(resume, (down,expired) => {
          grenade.snapshot(presentation,down,sceneEpoch);
          if (expired?.has('east')) interruptCharge();
          // A single pad poll may publish both a toggle and a shoulder edge.
          switching = (skillPlan?.summonBindings || skillPlan?.forms?.super || skillPlan?.energy) &&
            down.includes('north') && !heldButtons.includes('north');
          heldButtons = down;
          if (!heldButtons.includes(repeatButton)) repeatButton = null;
          const nextIntent = movementIntentFromHeldForState(down);
          if (transition.playable && nextIntent.jump && !movementIntent.jump && !lrss.combat?.stun) jumpLatch = true;
          movementIntent = nextIntent;
        });
        consumer = createControlsConsumer(scope.presentationEvents, frame, {
          onState(state) {
            if (acceptsInput()) applySafely(() => input.state(state.down));
          },
          onEvent(event) {
            if (!acceptsInput() || !input.accept(event)) return;
            if (event.button === 'start') {
              if (resumable && event.action === 'down' && !event.repeat) requestMenu();
              return;
            }
            applySafely(() => {
              if (!transition.playable) return;
              if (switching && (event.button === 'leftBumper' || event.button === 'rightBumper')) return;
              // A fresh North + East press selects the new row. A real East
              // release still belongs to the charging punch, even in that poll.
              if (switching && (skillPlan?.forms?.super || skillPlan?.energy) && event.button === 'east' && event.action === 'down') return;
              if (skillPlan?.pickpocket && event.button === 'north') {
                if (event.action === 'down' && !event.repeat && sceneGate.ready && !presentation.activeCast &&
                    fieldState.portalTravel?.phase !== 'preparing' && !lrss.combat?.stun && !lrss.combat?.seal) {
                  repeatButton = null;
                  northPressed = true;
                }
                return;
              }
              // A removable ailment owns West even on a map without drops.
              // Otherwise leave the legacy form binding intact when no drop plan is installed.
              if (event.button === 'west' && (dropPlan || canCleanse(lrss.combat,fixedStepMs))) {
                if (event.action === 'down' && !event.repeat && sceneGate.ready && fieldState.portalTravel?.phase !== 'preparing')
                  westPressed = true;
                return;
              }
              grenade.event(presentation,event,sceneEpoch);
              if (admitAvatarSkill(event)) {
                if (event.button==='east' || event.button==='north') syncCharge();
                if (skillPlan?.forms && event.action === 'down' && !event.repeat && sceneGate.ready && transition.playable) {
                  repeatBody = presentation.activeBody.key;
                  repeatSummon = presentation.summon?.serial;
                  repeatButton = mobileCast(presentation) ? null : repeatAttack(null,[event.button],heldButtons,
                    key => !(presentation.darkSightMs > 0) && canRepeatCommand(resolveSkillCommand(skillPlan,presentation.activeBody,key,presentation.combo ?? presentation.enchant ?? presentation.energy ?? presentation.summon)));
                }
                return;
              }
              if (presentation.activeCast) return;
              const upEdge = controlsUpEdgeFromEvent(event);
              if (upEdge && skillPlan?.teleport && heldButtons.includes('east')) return;
              const portalConsumed = tryPortalTravel(upEdge);
              if (portalConsumed) {
                jumpLatch = false;
                movementIntent = movementIntentAfterPortal(heldButtons, true);
                return;
              }
              if (upEdge) {
                if (lrss.movement.mode === "climb") {
                  // Up is the climb axis while attached. The state publication
                  // already carries it; do not reinterpret the matching event
                  // as the jump edge and detach from the rope.
                  jumpLatch = false;
                }
                // Up travels or grabs a rope. It is not the jump button.
                movementIntent = movementIntentFromHeldForState(heldButtons);
              }
            });
          },
        });
        if (resume && frame.params.travel) return bindTravel(frame);
      }

      function detach(frame) {
        frameSnapshots.delete(frame);
        npcFrameOwners.delete(frame);
        consumer?.close();
        consumer = null;
        menu?.unbind();
        if (wallClockHandle !== null) globalThis.clearInterval(wallClockHandle);
        wallClockHandle = null;
        resetInput();
      }

      menu?.arrived();
      publishPresentation();

      initialized = true;
      return {attach, detach, close};
    } catch (cause) {
      if (signal.aborted) return cancelled();
      return failed({
        code: ADVENTURE_FAILURE_CODES.initFailed,
        message: failureMessage("field scene initialization failed", cause),
      });
    } finally {
      if (!initialized) close();
    }

    function close() {
      if (closed) return;
      closed = true;
      lrss.transfers.cancel();
      menu?.close();
      unsubscribeViewport?.();
      closeResolutionEvents();
      transition.close();
      sceneGate.close();
      if (contactRuntime !== lrss.combat) contactRuntime?.close();
      numberProjection?.clear();contactVisuals=null;
      ordinaryProjection?.clear();ordinaryPlan=null;
      attackOwner=null;attackProjection?.clear();attackContent=null;
      sceneListener?.close();
      domain?.close();
      skillResourceDomain?.close();
      lrss.close(performance.now());
    }
  }
});
