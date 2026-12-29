import {endPartner} from '../../../../../src/simulation/skills/shadow-partner.mjs';
/** Original 20ms body/movement/combat ordering, shared by the PWA and render-free host. */
import {startRush, stepRush} from '../../../../../src/simulation/skills/rush-motion.mjs';
import {pickpocket} from '../../../../../src/simulation/skills/meso-skills.mjs';
import {combatBusiness} from '../combat/map-combat-phases.mjs';
import {advanceOnGround} from '../../../../../src/simulation/skills/ground-motion.mjs';
import {movementIntentDuringSkillBody} from '../../../../../src/simulation/movement/movement-intent.mjs';
import {applyMovementToFieldState} from './movement-field-projection.mjs';
import {projectAvatarLocomotionAttrs} from './avatar-locomotion.mjs';
import {avatarCombatQueries} from './avatar-combat-queries.mjs';

export function prepareActorTicks({handler,combat,count,body,field,segments,movement,jump,intent,stepMovement,writes,
  forkBody=structuredClone,contactView=value=>value,ready,ordinaryPrepared,travelPending,avatar,skillPlan,visuals,afterTick}) {
  let stunned=false;
  const use=(state,work)=>handler.withAvatarWrites(writes(state),work);
  const ticket=combat.prepareTicks(count,prior=>{
    const previousBodyKey=body.activeBody.key;body=forkBody(body);
    const expired=body.activeBody.kind==='morph'&&body.morphRemainingMs!==null&&body.morphRemainingMs<=20;
    return use(body,write=>{
      if(expired)write.write('morph',field);
      stunned=Boolean(prior.stun) || body.stunnedUntil > body.elapsedMs;
      const locked=body.activeCast!=null||stunned,pressed=!locked&&jump;
      const input=locked?movementIntentDuringSkillBody(intent,body.activeCast?.facing??movement.facing):intent;
      const sealed = Boolean(prior.seal) || !ready || travelPending(field);
      let moved=stepMovement(movement,input,pressed,prior.slow?.activeMotionScale??1,sealed);
      if (body.rush) {
        if (stunned || !moved.grounded) body.rush = null;
        else ({movement:moved, rush:body.rush} = stepRush(moved, body.rush, 20, segments));
      }
      const cast=body.activeCast;
      if (cast?.skillId==='5121007' && cast.elapsedMs<750 && cast.elapsedMs+20>=750) {
        moved=advanceOnGround(moved,segments,cast.facing==='left'?-14:14,14) ?? moved;
      }
      const before=projectAvatarLocomotionAttrs(field).action;
      field=applyMovementToFieldState(field,moved);
      if(!body.activeCast&&before!==projectAvatarLocomotionAttrs(field).action)body.locomotionElapsedMs=0;
      write.write('advance',movement,moved);
      if(!expired)write.write('morph',field);jump=false;
      const args={ready,ordinaryPrepared,travelPending:travelPending(field),previousPlayer:movement,movement:moved,
        presentation:contactView(body),fieldState:field,avatar,skillPlan,visuals,
        bodyChanged:previousBodyKey!==body.activeBody.key,morphExpired:expired};
      return {...args,avatarQueries:handler.prepareAvatarQueries(handler.currentMap,avatarCombatQueries(args))};
    });
  },(result,runtime)=>{
    const before=projectAvatarLocomotionAttrs(field).action;
    const cast = body.activeCast;
    if (cast?.skillId === '1321003' && combatBusiness(result)?.outgoing?.outcomes.some(o => o.amount > 0)) {
      body = forkBody(body);
      body.rush = startRush({range:250, facing:cast.facing});
      body.reuseDeadlineBySkill[cast.skillId] = cast.startedAtMs + 1770;
    }
    movement=result.movement;field=applyMovementToFieldState(field,movement);
    if (result.dispelReleased && body.partner) body = {...body,partner:endPartner(body.partner)};
    if (result.dispelReleased && body.darkSightMs > 0) body = {...body,darkSightMs:0};
    if (result.dispelReleased && body.pickpocketMs > 0) body = {...body,pickpocketMs:0};
    if(result.dispelMorph){body=forkBody(body);use(body,write=>write.write('dispel',field));}
    if(!body.activeCast&&before!==projectAvatarLocomotionAttrs(field).action)body={...body,locomotionElapsedMs:0};
    return afterTick?.(result,{body,field,movement,stunned,runtime});
  });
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
