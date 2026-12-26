/** World Travel cross-map preparation policy. The LRSS lifetime owns only the
 * generation and abort linkage; source checks, resources and publication stay here.
 */
import { skillHandoff } from '../../avatar/skill-handoff-config.mjs';
import {stationPatch} from '../../presentation/field/helios-door.mjs';
import {tripStillValid} from '../../transport/helios-elevator.mjs';
import {applyProjectionPatches} from '../../presentation/render-node-patches.mjs';
import { planCrossMapPortalCommit } from './portal-transaction.mjs';
import { contentErrorCode as portalContentErrorCode, idlePortalTravelAfterFailedPrepare, prepareCrossMapPortalCommit } from './portal-runtime-bridge.mjs';
import { prepareNpcTarget } from '../../npc/npc-preparation-owner.mjs';
import { PortalRenderPublicationError } from './portal-cross-map-commit.mjs';

export function createPortalPreparation(host, failureCode) {
  return (cross) => {
    const transition = host.transition?.begin();
    host.lifetime.cancel();
    host.fieldState = cross.fieldState;
    const operation = host.lifetime.begin(host.signal);
    const generation = operation.generation;
    const travelToken = cross.travelToken;
    const navigation = cross.sourcePortal?.kind === 'world-map';
    const source = host.activePlan;
    const sourceContext=host.combat?{...host.combat.context}:null;

    void (async () => {
      let preparedResources = null,npcPrepared=null;
      try {
        if (transition && (!await transition.delay || host.closed || host.fatalCode !== null ||
            operation.signal.aborted || generation !== host.lifetime.generation ||
            travelToken !== host.fieldState.portalTravel?.activeToken)) return;
        const prepared = await prepareCrossMapPortalCommit({
          scope: host.scope,
          signal: operation.signal,
          sourcePlan: host.activePlan,
          bootstrapMapId: host.bootstrapMapId,
          fieldState: host.fieldState,
          movementState: host.movement,
          sourcePortal: cross.sourcePortal, banish:cross.banish,
          viewport: host.viewport(),
          travelToken,
          sceneEpoch: host.sceneEpoch,
          deferCommit: true, prepareGeneration: generation,
          sourceInstanceGeneration: host.maps?.active.runtime.instanceGeneration ?? null,
        });
        const targetMobPlan = prepared.ticket?.targetPlan?.mobPlan;
        const skillSeed = targetMobPlan?.formatVersion === 5 ? await host.maps.prepareSkillSeed(targetMobPlan) : undefined;
        if (host.closed || host.fatalCode !== null || host.signal.aborted) return;
        if (generation !== host.lifetime.generation) return;
        if (travelToken !== host.fieldState.portalTravel?.activeToken) return;
        if (!prepared.ok) {
          host.applySafely(() => {
            host.fieldState = idlePortalTravelAfterFailedPrepare(host.fieldState, prepared.code,host.transportMs);
          });
          return;
        }
        let handoffEpoch;
        if (skillHandoff && targetMobPlan?.formatVersion === 5) {
          handoffEpoch = host.maps.nextEpoch();
          try {
            preparedResources = await skillHandoff.prepare(host.scope, token =>
              host.prepareResourceDomain(prepared.ticket.targetPlan, handoffEpoch, host.activePlan.mapId, token), operation.signal);
          } catch {
            // A rejected subscription or domain open also leaves the source authoritative.
            preparedResources = null;
          }
          if (host.closed || host.fatalCode !== null || host.signal.aborted || generation !== host.lifetime.generation ||
              travelToken !== host.fieldState.portalTravel?.activeToken) return;
          if (!preparedResources || (sourceContext && ['playerSessionToken','sceneEpoch','contextRevision']
            .some(key=>host.combat?.context?.[key]!==sourceContext[key]))) {
            host.fieldState = idlePortalTravelAfterFailedPrepare(host.fieldState,undefined,host.transportMs);
            return;
          }
        }
        if(prepared.ticket.targetPlan.npcPlan){
          handoffEpoch??=host.maps.nextEpoch();
          npcPrepared=await prepareNpcTarget(host.scope,host.domain,prepared.ticket.targetPlan,handoffEpoch,operation.signal);
          if (host.closed || host.signal.aborted || generation !== host.lifetime.generation ||
              travelToken !== host.fieldState.portalTravel?.activeToken) return;
          if (!npcPrepared) {
            host.fieldState = idlePortalTravelAfterFailedPrepare(host.fieldState,undefined,host.transportMs);
            return;
          }
        }
        host.applySafely(() => {
          try {
            const ticket = prepared.ticket;
            if (ticket.sourceMapId !== host.activePlan.mapId || ticket.prepareGeneration !== generation
              || ticket.sourceInstanceGeneration !== (host.maps?.active.runtime.instanceGeneration ?? null)) return;
            if(sourceContext&&['playerSessionToken','sceneEpoch','contextRevision'].some(key=>host.combat?.context?.[key]!==sourceContext[key]))return;
            host.onWallClock();
            if (host.fatalCode !== null) return;
            if (ticket.sourcePortal?.elevator && !tripStillValid(ticket.sourcePortal,host.transportMs)) {
              host.fieldState = idlePortalTravelAfterFailedPrepare(host.fieldState,'HELIOS_DEPARTED',host.transportMs);
              return;
            }
            let commit = planCrossMapPortalCommit({ sourcePlan: host.activePlan, targetPlan: ticket.targetPlan,
              fieldState: host.fieldState, movementState: host.movement, sourcePortal: ticket.sourcePortal, targetPortal: ticket.targetPortal,
              viewport: host.viewport(), travelToken, nextSceneEpoch: handoffEpoch ?? (host.maps ? host.maps.nextEpoch() : host.sceneEpoch + 1) });
            const index = ticket.targetPlan.portalLogicalIndex;
            const door = index?.elevator && stationPatch(index,commit.renderRoot.children,host.transportMs);
            if (door) commit={...commit,renderRoot:{...commit.renderRoot,
              children:applyProjectionPatches(commit.renderRoot.children,[door])}};
            host.applyCrossMapPortalCommit(commit, skillSeed, cross.banish, preparedResources);
            preparedResources = null;
          } catch (cause) {
            // replace failed before the authority commit. Preserve the
            // current source-map movement state and only clear travel.
            host.fieldState = idlePortalTravelAfterFailedPrepare(host.fieldState,undefined,host.transportMs);
            if((host.combat || navigation) && cause instanceof PortalRenderPublicationError)return;
            throw cause;
          }
        }, failureCode);
      } catch (cause) {
        if (host.closed || host.fatalCode !== null || host.signal.aborted) return;
        if (generation !== host.lifetime.generation) return;
        if (travelToken !== host.fieldState.portalTravel?.activeToken) return;
        if (navigation || portalContentErrorCode(cause) === "CONTENT_CANCELLED" || operation.signal.aborted) {
          host.applySafely(() => {
            host.fieldState = idlePortalTravelAfterFailedPrepare(host.fieldState,undefined,host.transportMs);
          });
          return;
        }
        host.applySafely(() => { throw cause; }, failureCode);
      } finally {
        npcPrepared?.close();
        preparedResources?.close();
        operation.finish();
        if (transition) host.applySafely(() => {
          // An invalidated source may have returned before its ticket was installed.
          if (generation === host.lifetime.generation && travelToken === host.fieldState.portalTravel?.activeToken &&
              host.fieldState.portalTravel.phase === 'preparing') {
            host.fieldState = idlePortalTravelAfterFailedPrepare(host.fieldState, undefined, host.transportMs);
          }
          transition.finish();
          if (navigation && !host.closed && !host.signal.aborted && host.fatalCode === null &&
              host.activePlan === source && generation === host.lifetime.generation &&
              travelToken === host.fieldState.portalTravel?.activeToken && host.fieldState.portalTravel.phase === 'idle') {
            host.travelFailed?.();
          }
        }, failureCode);
      }
    })();
  };

}
