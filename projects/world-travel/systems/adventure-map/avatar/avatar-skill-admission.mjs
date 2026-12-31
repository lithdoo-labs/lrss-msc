import {GRENADE, GRENADE_LIMIT} from '../../../../../src/simulation/skills/captain.mjs';
import {takeGrenadeCharge} from './avatar-body-action.mjs';
import {PALADIN} from '../../../../../src/simulation/skills/paladin.mjs';
import {assaultLanding} from '../../../../../src/simulation/skills/ground-motion.mjs';
import {PHOENIX} from '../../../../../src/simulation/skills/crossbow.mjs';
import {teleport} from '../../../../../src/simulation/movement/teleport.mjs';
import {planMapAttack} from '../combat/map-attack-runtime.mjs';
import { FORM_BUTTONS, resolveSkillCommand, canUseFormCommand } from './form-skills.mjs';
import { avatarBodyContext } from './avatar-execution-writes.mjs';
import { admitSkill, applyAdmission, SKILL_BY_BUTTON } from '../presentation/combat/skill-presentation.mjs';
import { admitPlayerAttack, cancelPlayerAttackRuntime } from '../combat/player/player-attack-runtime.mjs';

/** Product writes retain the original owners and each original commit boundary. */
export function avatarSkillWrites(host) {
  return {
    applyAdmission(admission) {
      const context = avatarBodyContext(host.fieldState);
      if (admission.skillId === '5121001' || admission.empty || host.skillPlan.effects?.[admission.skillId]?.tracks?.some(t => t.particle || t.anchor === 'snapshot')) {
        const {worldX, worldY} = host.fieldState.player;
        context.player = {worldX, worldY};
      }
      applyAdmission(host.presentation, admission, host.skillPlan, context);
    },
    admitAttack(selection) {
      const {attackOwner,combat,presentation,sceneGate,fieldState}=host;
      if (!attackOwner) return;
      const admission={selection,ready:sceneGate.ready,crossMapPreparing:fieldState.portalTravel?.phase==='preparing'};
      host.attackOwner=combat ? combat.admit(presentation.activeCast,admission)
        : admitPlayerAttack(attackOwner,presentation.activeCast,admission);
    },
    bodyChanged() {
      const keepShots = host.skillPlan?.forms?.armed && host.presentation.activeBody.key;
      host.contactRuntime.bodyChanged(keepShots);
      if (host.combat) host.attackOwner=host.combat.attack;
      else if (host.attackOwner && keepShots) host.attackOwner={...host.attackOwner,bodyKey:keepShots};
      else if (host.attackOwner) host.attackOwner=cancelPlayerAttackRuntime(host.attackOwner);
    },
    publish() { host.publishPresentation(); },
  };
}

/** True consumes this control event; false preserves the original portal fallthrough. */
export function createAvatarSkillAdmission(host) {
  return (event, repeating=false) => {
    const releasing = host.skillPlan?.enchant && event?.button === 'east' && event.action === 'up';
    const grenadeRelease = event?.action === 'up' && event.button === 'north' && host.skillPlan?.forms?.armed;
    const release = event?.action === 'up' && event.button === 'east' && host.presentation?.activeCast?.chargeMs !== undefined;
    if ((!grenadeRelease && !releasing && !release && event?.action !== 'down') || event.repeat === true || !(host.skillPlan?.forms ? FORM_BUTTONS.includes(event.button) : SKILL_BY_BUTTON[event.button])) return false;
    // The producer publishes the combined held state before its edges. A stale
    // key-up in a poll where East is still held cannot release a newer charge.
    if ((release || releasing) && host.heldButtons?.includes('east')) return true;
    const serial = release && host.presentation.activeCast.serial;
    // Settle elapsed ticks before reading readiness, controls, body or admission.
    if (!repeating) host.onWallClock();
    if (release && serial !== host.presentation.activeCast?.serial) return true;
    const chargeMs = grenadeRelease ? takeGrenadeCharge(host.presentation) : undefined;
    if (grenadeRelease && chargeMs === undefined) return true;
    const denied = () => {
      if (release || releasing) host.cancelCharge();
      return true;
    };
    if (host.closed || host.fatalCode !== null || host.transition?.playable === false) return denied();
    const {presentation,fieldState,skillPlan,activePlan}=host;
    const command = skillPlan.forms && resolveSkillCommand(skillPlan,presentation.activeBody,event.button,presentation.combo ?? presentation.enchant ?? presentation.energy ?? presentation.summon);
    if (repeating && (command?.kind !== "attack" || command.repeatable===false)) return true;
    if (command && !canUseFormCommand(command,{ready:host.sceneGate.ready,
      travelPending:fieldState.portalTravel?.phase === 'preparing',combat:host.combat,attack:host.attackOwner})) return denied();
    let attacking = command ? command.kind === 'attack' : SKILL_BY_BUTTON[event.button] !== '5121003';
    if (!command && (host.combat?.stun || host.combat?.seal) && (attacking || presentation.activeBody.kind !== 'morph')) return true;
    if (!command && attacking && (!host.sceneGate.ready || fieldState.portalTravel?.phase === 'preparing' || host.attackOwner?.state.error || host.attackOwner?.dispelledCast)) return true;
    const context = avatarBodyContext(fieldState);
    if (command?.skillId===GRENADE && (host.attackOwner?.state.grenades?.length ?? 0) +
      (host.attackOwner?.feedback.bursts?.length ?? 0) >= GRENADE_LIMIT) return true;
    if ((skillPlan.hero || skillPlan.combo || skillPlan.enchant || skillPlan.energy || skillPlan.forms?.super || skillPlan.attacks?.[command?.skillId]?.throwing || skillPlan.forms?.armed) && host.intent?.facing) context.facing = host.intent.facing;
    const admission=admitSkill(presentation, {
      button:event.button,...((release || releasing) && {action:'up'}),repeat:false,...(grenadeRelease && {chargeMs}),movement:host.movement,drops:host.drops,...context,plan:skillPlan,
      selectReveal:attack=>host.attackOwner && canUseFormCommand(attack,{ready:host.sceneGate.ready,
        travelPending:fieldState.portalTravel?.phase==='preparing',combat:host.combat,attack:host.attackOwner})
        ? planMapAttack(host.runtime,host.attackOwner.state,attack,fieldState.player) : null,
      fieldLimit:activePlan.mapEnvironment?.fieldLimit ?? 0,
    });
    if (!admission.accepted) return command ? denied() : false;
    if (command) attacking = admission.kind === 'attack' || admission.kind === 'releaseMagnet';
    if (command?.kind === 'teleport') {
      const landing = teleport(host.movement, host.intent, command.range, activePlan,
        presentation.teleportReadyAt, presentation.elapsedMs);
      if (landing) {
        host.land(landing, command.skillId);
        host.skillAccepted?.(command.skillId, presentation.effectSerial);
      }
      return true;
    }
    const selection = command && attacking && host.attackOwner
      ? admission.revealSelection ?? planMapAttack(host.runtime,host.attackOwner.state,admission,fieldState.player) : undefined;
    if (selection === null) return denied();
    const range = skillPlan.attacks?.[admission.skillId]?.assaultRange;
    const landing = range && selection?.targets?.length && assaultLanding(host.movement,activePlan,range);
    if (range && !landing) return true;
    host.withWrites(writes => {
      const previousBodyKey=presentation.activeBody.key;
      writes.write('applyAdmission',releasing && !selection?.targets.length ? {...admission,empty:true}
        : selection?.volley ? {...admission,volley:selection.volley} : selection?.waveSteps ? {...admission,wave:selection} : admission);
      if (attacking && host.attackOwner) writes.write('admitAttack',selection);
      if (previousBodyKey !== presentation.activeBody.key) writes.write('bodyChanged');
      writes.write('publish');
    }, landing, admission.bomb?.field);
    if ((admission.kind === 'energy' && presentation.energy) || admission.toggle?.skill || admission.kind==='enchant' || admission.kind==='combo' || admission.kind === 'darkSight' || admission.kind === 'pickpocket' || admission.kind === 'shadowPartner') host.skillAccepted?.(admission.skillId,host.presentation.castSerial);
    if (admission.kind === 'summon' && admission.skillId === PHOENIX)
      host.skillAccepted?.('summon'+PHOENIX,host.presentation.activeCast.serial);
    else if ((attacking && !selection?.volley?.melee) || admission.kind === 'summon' || admission.kind === 'enter' ||
        (!command && presentation.activeBody.kind === 'morph'))
      host.skillAccepted?.(admission.skillId === PALADIN.blast ? admission.skillId+'_'+admission.paladin.branch : admission.skillId, attacking || admission.kind === 'summon' ? host.presentation.activeCast.serial : presentation.bodySerial);
    return true;
  };
}
