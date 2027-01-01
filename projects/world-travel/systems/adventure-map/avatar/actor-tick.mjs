import {finishBody,finishDue,finishLanding} from '../../../../../src/simulation/skills/assassinate.mjs';
import {planMapAttack} from '../combat/map-attack-runtime.mjs';
import {applyHeroRelease,cancelMagnet,cancelCharge} from './avatar-body-action.mjs';
import {DAWN,releaseCombo,advanceOrbit} from '../../../../../src/simulation/skills/dawn-warrior.mjs';
import {bowSupported,HURRICANE} from '../../../../../src/simulation/skills/bow.mjs';
import {endPartner} from '../../../../../src/simulation/skills/shadow-partner.mjs';
/** Original body/movement/combat ordering, shared by the PWA and render-free host. */
import {startRush, stepRush} from '../../../../../src/simulation/skills/rush-motion.mjs';
import {punchMotion} from '../../../../../src/simulation/skills/brawler-combat.mjs';
import {pickpocket} from '../../../../../src/simulation/skills/meso-skills.mjs';
import {combatBusiness} from '../combat/map-combat-phases.mjs';
import {canCleanse} from '../combat/player-cleanse.mjs';
import {advanceOnGround} from '../../../../../src/simulation/skills/ground-motion.mjs';
import {movementIntentDuringSkillBody} from '../../../../../src/simulation/movement/movement-intent.mjs';
import {chargeSupported,isScrewHold,mobileCast} from '../../../../../src/simulation/skills/held-skill.mjs';
import {applyMovementToFieldState} from './movement-field-projection.mjs';
import {projectAvatarLocomotionAttrs} from './avatar-locomotion.mjs';
import {avatarCombatQueries} from './avatar-combat-queries.mjs';
import {frameTiming} from '../diagnostics/frame-timing.mjs';

export function prepareActorTicks({holdingBow=false,westPressed=false,handler,combat,count,body,field,segments,mapPlan,runtime:currentMap,movement,jump,intent,stepMovement,writes,
  forkBody=structuredClone,contactView=value=>value,ready,ordinaryPrepared,travelPending,avatar,skillPlan,visuals,afterTick}) {
  const {fixedStepMs}=handler.timing;
  let stunned=false;
  const west=westPressed && ready && !travelPending(field);
  const cleanse=west && canCleanse(combat,fixedStepMs);
  let pickup=west && !cleanse;
  const use=(state,work)=>handler.withAvatarWrites(writes(state),work);
  const ticket=combat.prepareTicks(count,prior=>{
    if (import.meta.wtFrameTiming) frameTiming.startStep();
    const previousBodyKey=body.activeBody.key;body=forkBody(body);
    const expired=body.activeBody.kind==='morph'&&body.morphRemainingMs!==null&&body.morphRemainingMs<=fixedStepMs;
    return use(body,write=>{
      if(expired)write.write('morph',field);
      stunned=Boolean(prior.stun) || body.stunnedUntil > body.elapsedMs;
      if (body.magnet) {
        if (stunned || prior.seal || !ready || travelPending(field) || movement.mode === 'climb') cancelMagnet(body);
        else if (intent.facing) body.activeCast.facing = intent.facing;
      }
      const sealed = Boolean(prior.seal) || !ready || travelPending(field);
      if (stunned || sealed || !chargeSupported(body.activeCast,movement)) cancelCharge(body);
      if (body.activeCast?.channel && (!holdingBow || stunned || sealed || !bowSupported(movement))) {
        body.activeCast=null;
        body.locomotionElapsedMs=0;
        if (body.effects) body.effects=body.effects.filter(e=>e.skillId!==HURRICANE);
      }
      const mobile=mobileCast(body);
      // 122 suppresses both the edge (including drop-through) and held jump.
      // A West press has already removed eligible slots from this private frame.
      const weakened=prior.playerEffects.some(slot=>slot.family==='weaken' && slot.remainingMs>fixedStepMs);
      const locked=(body.activeCast!=null&&!mobile)||stunned,pressed=!locked&&!weakened&&jump;
      const input=locked?movementIntentDuringSkillBody(intent,body.activeCast?.facing??movement.facing):
        weakened && intent.jump ? {...intent,jump:false} : intent;
      let moved=stepMovement(movement,input,pressed,prior.slow?.activeMotionScale??1,sealed,body.activeBody.morphId==='1932000');
      if (mobile) body.activeCast.facing=moved.facing;
      if (body.grenadeAt !== undefined && (stunned || sealed || moved.mode === 'climb')) body.grenadeAt = undefined;
      if (!chargeSupported(body.activeCast,moved)) cancelCharge(body);
      if (body.rush) {
        if (stunned || !moved.grounded) body.rush = null;
        else ({movement:moved, rush:body.rush} = stepRush(moved, body.rush, fixedStepMs, segments));
      }
      const cast=body.activeCast;
      if (cast?.skillId==='5121007' && cast.elapsedMs<750 && cast.elapsedMs+fixedStepMs>=750) {
        moved=advanceOnGround(moved,segments,cast.facing==='left'?-14:14,14) ?? moved;
      }
      const finish = cast && skillPlan?.attacks?.[cast.skillId]?.finisher;
      let landing;
      if (finishDue(cast,finish,fixedStepMs)) {
        const attack = prior.attack.state;
        const originalId = attack.cast?.castSerial === cast.serial && attack.cast.selection.targets[0];
        const selected = originalId && planMapAttack(currentMap, attack,
          {skillId:cast.skillId,facing:cast.facing,originalId},moved);
        landing = finishLanding(moved,mapPlan,cast.facing,finish,selected?.targets?.length);
        if (landing) {
          moved = landing;
          cast.body = {...finishBody(cast.body,finish),action:finish.action,clip:skillPlan.actions[finish.action]};
        }
      }
      const before=projectAvatarLocomotionAttrs(field).action;
      field=applyMovementToFieldState(field,moved);
      if((!body.activeCast||mobile)&&before!==projectAvatarLocomotionAttrs(field).action)body.locomotionElapsedMs=0;
      write.write('advance',movement,moved,landing && finish);
      if(!expired)write.write('morph',field);jump=false;
      const args={ready,ordinaryPrepared,travelPending:travelPending(field),previousPlayer:landing ?? movement,movement:moved,
        presentation:contactView(body),fieldState:field,avatar,skillPlan,visuals,
        bodyChanged:previousBodyKey!==body.activeBody.key,morphExpired:expired};
      return {...args,avatarQueries:handler.prepareAvatarQueries(handler.currentMap,avatarCombatQueries(args))};
    });
  },(result,runtime)=>{
    currentMap = runtime;
    const before=projectAvatarLocomotionAttrs(field).action;
    const cast = body.activeCast;
    if (cast && combatBusiness(result)?.outgoing?.outcomes.some(o=>o.castSerial===cast.serial && o.skillId===cast.skillId)) {
      const motion = punchMotion(cast.skillId,cast.facing,cast.elapsedMs);
      if (motion) {
        body = forkBody(body);
        body.rush = motion.rush;
        for (const id of motion.skills) body.reuseDeadlineBySkill[id] = cast.startedAtMs + motion.deadline;
      }
    }
    if (cast?.skillId === '1321003' && combatBusiness(result)?.outgoing?.outcomes.some(o => o.amount > 0)) {
      body = forkBody(body);
      body.rush = startRush({range:250, facing:cast.facing});
      body.reuseDeadlineBySkill[cast.skillId] = cast.startedAtMs + 1770;
    }
    movement=result.movement;field=applyMovementToFieldState(field,movement);
    const release=combatBusiness(result)?.outgoing?.released;
    if (release?.hero) {
      body=forkBody(body);
      applyHeroRelease(body,release);
    } else if (release && body.combo) {
      const combo=releaseCombo(body.combo,release.cast,release.count);
      body={...body,combo,orbit:advanceOrbit(body.orbit,combo,0)};
    }
    if (result.dispelReleased && skillPlan.hero) body={...body,stanceMs:0,finalAttack:false};
    if (result.dispelReleased && body.enchant) body={...body,enchant:null};
    if (result.dispelReleased && body.energy) body={...body,energy:false,
      ...(body.effects && {effects:body.effects.filter(e=>e.skillId!==skillPlan.energy.id)})};
    if (body.magnet && (result.stun || result.seal || result.banish || movement.mode === 'climb')) cancelMagnet(body);
    if (isScrewHold(body.activeCast) && (result.dispelReleased || result.stun || result.seal || result.banish ||
        !chargeSupported(body.activeCast,movement))) cancelCharge(body);
    if (result.dispelReleased && body.combo) {
      const pending=cast?.skillId===DAWN.panic;
      body={...body,combo:null,...(pending && {activeCast:null}),
        ...(pending && body.effects && {effects:body.effects.filter(e=>e.skillId!==DAWN.panic)})};
    }
    if (result.dispelReleased && body.partner) body = {...body,partner:endPartner(body.partner)};
    if (result.dispelReleased && body.darkSightMs > 0) body = {...body,darkSightMs:0};
    if (result.dispelReleased && body.pickpocketMs > 0) body = {...body,pickpocketMs:0};
    if(result.dispelMorph){body=forkBody(body);use(body,write=>write.write('dispel',field));}
    if(!body.activeCast&&before!==projectAvatarLocomotionAttrs(field).action)body={...body,locomotionElapsedMs:0};
    if (result.outcome?.resisted) body=forkBody(body);
    const proceed = afterTick?.(result,{body,field,movement,stunned,runtime,pickup});
    pickup=false;
    if (import.meta.wtFrameTiming) frameTiming.endStep(combatBusiness(result)?.outgoing?.outcomes);
    return proceed;
  },{cleanse});
  return {ticket,body,field,movement,jump};
}

export function earnDrops(drops,segments,body,plan,outgoing) {
  if (!(body.pickpocketMs > 0) || !outgoing?.outcomes?.length) return drops;
  // Travel reports individual lines. Match Boss Battle's one batch per target and impact.
  const batches = new Map();
  for (const hit of outgoing.outcomes) {
    if (!hit.dropSource || hit.amount <= 0) continue;
    const key = `${hit.castSerial}:${hit.nodeIndex}:${hit.targetInstanceId}`;
    if (!batches.has(key)) batches.set(key,{hit,damage:[]});
    batches.get(key).damage.push(hit.amount);
  }
  for (const {hit,damage} of batches.values()) {
    drops = pickpocket(drops,segments,hit.skillId,damage,hit.dropSource,
      plan.pickpocket.prop,body.elapsedMs + body.castSerial);
  }
  return drops;
}
