import {bindAvatarCatalog} from '../../../../../../src/presentation/projection/avatar-catalog.mjs';
import { prepareBodyArrival } from '../../avatar/avatar-body-action.mjs';
import { activeForm } from '../../avatar/form-skills.mjs';
import { morphRenderNode } from '../../presentation/combat/skill-presentation.mjs';
import { carryPortalControls } from '../logic/portal-control-carry.mjs';
import { portalExecutionWrites } from '../logic/portal-execution-writes.mjs';
/** World Travel final cross-map plan; all product policy remains here. */
import { prepareHandoff } from '../../../../../../src/simulation/orchestration/handoff.mjs';
import { nextCombatContext, createMapCombatRuntime } from '../../combat/map-combat-runtime.mjs';
import { rekeyAvatarNode, crossMapBodyRoot, createPresentationState } from '../../presentation/combat/skill-presentation.mjs';
import { PLAYER_WORLD_ITEM_KEY, PLAYER_AVATAR_KEY, projectAvatarLocomotionAttrs } from '../../avatar/avatar-locomotion.mjs';
import { prepareContactVisuals, contactBodySelection } from '../../combat/contact/contact-runtime.mjs';
import { applyProjectionPatches } from '../../presentation/render-node-patches.mjs';
import { createPlayerAttackRuntime } from '../../combat/player/player-attack-runtime.mjs';
import { projectControlFeedback } from '../../presentation/combat/mob-skill-feedback.mjs';
import { authorityAfterCrossMapReplace, applyCrossMapPortalRenderReplace } from './portal-cross-map-commit.mjs';
import { movementIntentAfterPortal } from './portal-controls.mjs';

export function preparePortalHandoff(host, commit, skillSeed, banish, preparedResources) {
  const { lrss, activePlan, ordinaryPlan, contactRuntime, presentation, skillPlan,
    attackOwner, attackContent, eventSequence, heldButtons, viewportSize, sceneGate,
    skillImages, prepareResourceDomain, domain, decimalAttr } = host;
  const map=lrss.currentMap,authority=lrss.prepareAvatarWrites(map,portalExecutionWrites(contactRuntime,attackOwner,()=>lrss.maps.active.runtime));
  return authority.use(map,writes=>{
    // Build every value that can fail before replacing the live Render tree.
    // After replace succeeds, the remaining assignments are the atomic
    // authority commit and must not re-run projection or validation.
    // A morph removes the plan avatar key. The next map must not insert it again.
    if(lrss.combat&&(commit.activePlan.mobPlan?.formatVersion!==activePlan.mobPlan.formatVersion
      ||commit.activePlan.mobPlan.ordinaryContentStamp!==ordinaryPlan.compatibilityStamp))throw new TypeError('incompatible target combat plan');
    const nextContext=lrss.combat?nextCombatContext(lrss.combat.context,commit.sceneEpoch):undefined;
    const contactTicket=writes.write('transition',lrss.combat?{kind:'scene',context:nextContext}:{kind:"scene",sceneEpoch:commit.sceneEpoch});
    let retargetedRoot = crossMapBodyRoot(
      commit.renderRoot,
      presentation.activeBody?.key ?? null,
      commit.sceneEpoch,
    );
    if (skillPlan.avatar) {
      retargetedRoot = {...retargetedRoot, children:retargetedRoot.children.map(host => {
        if (host.key !== PLAYER_WORLD_ITEM_KEY) return host;
        const [body] = host.children;
        const replacement = rekeyAvatarNode(skillPlan.avatar, body.key);
        return {...host, children:[{...replacement, data:{...replacement.data, presentation:{sceneEpoch:commit.sceneEpoch,bodyKey:body.key}}}]};
      })};
    }
    const targetAvatar=retargetedRoot.children.find(child=>child.key===PLAYER_WORLD_ITEM_KEY).children[0];
    const nextContactVisuals=prepareContactVisuals(targetAvatar,skillPlan);
    const targetPresentation=createPresentationState(commit.sceneEpoch);
    targetPresentation.activeBody={kind:'avatar',morphId:null,key:targetAvatar.key};
    if (skillPlan.forms) prepareBodyArrival(presentation,targetPresentation);
    const targetFeedback=contactBodySelection(contactTicket.state,targetPresentation,commit.fieldState,targetAvatar,skillPlan);
    const arrivalBody = targetPresentation.activeBody;
    if (arrivalBody.kind === 'morph') {
      const {phase,bodyAttrs} = targetFeedback;
      const body = morphRenderNode({key:arrivalBody.key,action:phase.action,facing:bodyAttrs.facing,
        timing:phase.timing,actions:activeForm(skillPlan,arrivalBody).actions,sceneEpoch:commit.sceneEpoch});
      retargetedRoot = {...retargetedRoot,children:retargetedRoot.children.map(node => node.key !== PLAYER_WORLD_ITEM_KEY
        ? node : {...node,data:{...node.data,presentation:body.data.presentation},children:[body]})};
    }
    retargetedRoot={...retargetedRoot,children:applyProjectionPatches(retargetedRoot.children,[
      {key:PLAYER_WORLD_ITEM_KEY,attrs:{set:targetFeedback.hostAttrs}},
      {key:arrivalBody.key,attrs:{set:targetFeedback.bodyAttrs}},
    ])};
    const sourceAttack = !lrss.combat&&attackOwner ? writes.write('cancel'):null;
    const carried = carryPortalControls(contactTicket.controls,banish);
    const carriedEffects = [carried?.seal,carried?.stun,carried?.slow,...(carried?.arrivalEffects ?? [])].filter(Boolean).map(slot =>
      projectControlFeedback(slot,nextContext,arrivalBody.key,nextContactVisuals[arrivalBody.morphId] ?? nextContactVisuals.avatar,targetFeedback.bodyAttrs,commit.fieldState.player));
    const mapCandidate = lrss.maps?.prepare(commit.activePlan, retargetedRoot, commit.fieldState.player, commit.sceneEpoch, performance.now(),
      lrss.combat?contactTicket.runtime:sourceAttack?.ticket.runtime,nextContext,skillSeed,carriedEffects);
    const nextCombat= lrss.combat&&mapCandidate ? createMapCombatRuntime(lrss.maps,mapCandidate.next.runtime,
      {contentPlan:attackContent,incomingState:contactTicket.state,eventSequence,controls:carried,timing:lrss.timing}):null;
    const nextAttack = nextCombat?.attack??(mapCandidate&&createPlayerAttackRuntime(mapCandidate.next.runtime,
      { contentPlan: attackContent, sceneEpoch: commit.sceneEpoch, eventSequence, timing:lrss.timing }));
    const projected = mapCandidate?.renderRoot ?? retargetedRoot;
    const targetRoot = skillPlan.forms ? bindAvatarCatalog(projected, PLAYER_WORLD_ITEM_KEY, targetAvatar) : projected;
    const sound = host.prepareAudio?.(commit.activePlan, commit.sceneEpoch);
    const applied = { ...commit, renderRoot: targetRoot, sound,
      ...(host.transition && {transition: host.transition.data}) };
    const next = authorityAfterCrossMapReplace(applied);
    const renderRoot = next.renderRoot;
    const nextRanks = new Map(renderRoot.children.map((child) => [child.key, child.attrs["stack-rank"]]));
    const nextAvatarNode = renderRoot.children
      .find((child) => child.key === PLAYER_WORLD_ITEM_KEY)
      ?.children?.[0] ?? null;
    const nextCameraX = decimalAttr(next.camera.cameraX);
    const nextCameraY = decimalAttr(next.camera.cameraY);
    const nextWorldX = decimalAttr(next.fieldState.player.worldX);
    const nextWorldY = decimalAttr(next.fieldState.player.worldY);
    const avatarAttrs = projectAvatarLocomotionAttrs(next.fieldState);
    const nextMovementIntent = movementIntentAfterPortal(heldButtons, false);

    const nextPresentation = skillPlan.forms ? targetPresentation : createPresentationState(next.sceneEpoch);
    if (!skillPlan.forms) nextPresentation.activeBody = { kind: "avatar", morphId: null, key: nextAvatarNode?.key ?? PLAYER_AVATAR_KEY };
    const nextHiddenPortals = new Map(renderRoot.children.filter((child) => child?.data?.phase === "sequence")
      .map((child) => [child.key, child.attrs?.visible ?? "false"]));
    const committedViewport = viewportSize();
    const nextSceneBinding=sceneGate.prepare(next.sceneRootKey,next.sceneEpoch);
    sourceAttack?.ticket.assertCurrent();
    const arrival=lrss.prepareArrival(mapCandidate?.next.map ?? null,next.movementState);
    const changeResources = commit.activePlan.mobPlan?.formatVersion===5 &&
      JSON.stringify(skillImages(commit.activePlan))!==JSON.stringify(skillImages(activePlan));
    const nextResources = preparedResources ?? (changeResources ? prepareResourceDomain(commit.activePlan) : null);
    const installation={...(skillPlan.forms && {targetAvatar}),next,sound,nextCombat,nextContactVisuals,nextAttack,nextSceneBinding,nextRanks,nextAvatarNode,nextCameraX,nextCameraY,nextWorldX,nextWorldY,avatarAttrs,nextMovementIntent,nextPresentation,nextHiddenPortals,committedViewport,arrival};
    return prepareHandoff({
      assertCurrent() {
        try { authority.assertBinding(map);arrival.assertCurrent(); }
        catch (error) { if (!preparedResources) nextResources?.close(); throw error; }
      },
      publish() {
        try {
          contactRuntime.publishTransition(contactTicket,()=>{
            if (mapCandidate) lrss.maps.publish(mapCandidate, () => applyCrossMapPortalRenderReplace(applied, domain, nextSceneBinding));
            else applyCrossMapPortalRenderReplace(applied, domain, nextSceneBinding);
          });
        } catch (error) {
          if (!preparedResources) nextResources?.close();
          throw error;
        }
      },
      install: [
        () => { if (nextResources) host.installResources(nextResources); },
        () => sourceAttack?.ticket.commit(),
        () => host.installCombat(installation),
        () => host.installPresentation(installation),
      ],
    });
  });
}
