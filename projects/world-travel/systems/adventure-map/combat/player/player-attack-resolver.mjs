import {HERO,heroControl,heroHit} from '../../../../../../src/simulation/skills/hero.mjs';
import {PALADIN, paladinControl, paladinHit, magnetTargets, MAGNET_CHANCE}
  from '../../../../../../src/simulation/skills/paladin.mjs';
import {DAWN,dawnDamage,dawnDelay,dawnHit,groupArea} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
import {contactRectFromPoints} from '../contact/contact-plan.mjs';
/** Original DR-02 business resolver: selection, random amounts, hit reactions and
 * positive-summary settlement. It returns facts; it never writes a live Map.
 * All original rules stay in World Travel, separate from execution scheduling.
 */
import {canHitWithSpell} from '../../../../../../src/simulation/skills/heal.mjs';
import {partnerDamage} from '../../../../../../src/simulation/skills/shadow-partner.mjs';
import {PULSE,pulsePush} from '../../../../../../src/simulation/skills/bow.mjs';
import {ICE_ARROW,PHOENIX,PIERCE} from '../../../../../../src/simulation/skills/crossbow.mjs';
import {canFreeze} from '../../../../../../src/simulation/skills/freeze.mjs';
import {throwHit, throwAnchor} from '../../../../../../src/simulation/skills/throwing.mjs';
import {SAVAGE_BLOW, THROW_LINE_PX, warriorImpactDelay} from '../../../../../../src/simulation/skills/skill-timing.mjs';
import {MESO_BOMB,bombTargets,bombDamage,bombRows} from '../../../../../../src/simulation/skills/meso-skills.mjs';
import {lockBlade,lockProjectile} from '../../../../../../src/simulation/skills/projectile.mjs';
import {dragonNode} from '../../../../../../src/simulation/skills/brawler-combat.mjs';
import {punchVariant} from '../../../../../../src/simulation/skills/brawler.mjs';
import {rayDistance} from '../../../../../../src/simulation/skills/ray.mjs';
import { FORM_ATTACKS, waveDeadlines } from '../../avatar/form-skills.mjs';
import { waveReach } from '../../../../../../src/simulation/skills/wave-reach.mjs';
export { waveReach };
import { hasOrdinaryCombat } from '../mob/mob-skill-content.mjs';
import { combatTargetSlots } from '../mob/mob-placement.mjs';
import { freezeDeep, list, number, oneOf, record, requireMob } from '../mob/mob-contract.mjs';
import { contactWorldRect, contactRectsIntersect, validateContactPoint } from '../contact/contact-geometry.mjs';
import { drawAttackChance, drawOutcome201, attackNumberJitter } from './player-attack-random.mjs';
/** Visible-frame facts are taken after motion, before this tick's incoming contact. */
export function targetViews(context, map, rows, slots = combatTargetSlots(map)) {
  list(rows, 128);
  const views = new Map();
  for (const row of rows) {
    record(row, ["instanceId", "worldX", "worldY", "facing", "action", "frameIndex"]);
    const mob = map.mobs[slots.get(row.instanceId)];
    requireMob(mob && !views.has(row.instanceId), "foreign or duplicate attack target view");
    validateContactPoint({ worldX: row.worldX, worldY: row.worldY }); oneOf(row.facing, ["left", "right"]);
    const placement = mob.summonPlacement ?? context.placements.get(mob.placementId), template = context.templates.get(mob.templateId);
    if (mob.life !== "alive") { views.set(row.instanceId, { mob }); continue; }
    oneOf(row.action, [...(placement.kind === "free" ? ["fly", "hit1"] : placement.kind === "ground" ? ["stand", "move", "hit1"] : ["stand", "hit1"]),
      ...(["chase", "jump", "regen"].includes(row.action) && template.actions[row.action] ? [row.action] : []),
      ...(hasOrdinaryCombat(context.mapPlan) ? template.ordinaryAttacks.map(a => a.action) : []), ...(template.skillBindings ?? []).map(b=>b.action)]);
    const frames = template.contact.actions[row.action]; number(row.frameIndex, 0, frames.length - 1, true);
    const facing = template.mirroring === "fixed" ? "left" : row.facing;
    const bounds = contactWorldRect(frames[row.frameIndex].mainRect, facing, row);
    const frameOriginX = template.actions[row.action].frames[row.frameIndex].origin?.[0];
    views.set(row.instanceId, { mob, placement, frameOriginX, worldX: row.worldX, worldY: row.worldY, bounds, eligible: template.attack.eligible && row.action !== 'regen' });
  }
  requireMob(map.mobs.every(m => m.life !== "alive" || views.has(m.instanceId)), "missing alive target view; no viewport filtering");
  return views;
}

// Instance IDs include the map generation. Keep the actor position separate
// from the mirrored, frame-dependent contact rectangle.
export function projectileReceiver({mob,worldX,worldY,bounds}) {
  return {key:mob.instanceId,worldX,worldY,body:bounds};
}

function magnetEligible(context,view) {
  return view?.eligible && view.mob.life === 'alive' && view.bounds &&
    (view.placement.kind === 'free' || view.placement.kind === 'ground') &&
    !context.templates.get(view.mob.templateId).diagnostics?.includes('boss-behavior-disabled');
}

// Lock the exact release geometry. A dead or replaced receiver cannot be substituted on the next tick.
export function selectMagnet(context,map,admission,player,targets) {
  const candidates=[];
  for (const view of targetViews(context,map,targets).values()) {
    if (magnetEligible(context,view)) candidates.push({key:view.mob.instanceId,boxes:[view.bounds]});
  }
  const hits=magnetTargets(player,admission.facing,admission.magnet.elapsedMs,candidates);
  return freezeDeep({originX:player.worldX,originY:player.worldY,targets:hits.map(target=>target.key)});
}

// A control attempt consumes only the existing chance stream, never a damage or digit sample.
export function resolveMagnet(context,map,cast,targets) {
  const views=targetViews(context,map,targets);
  let random=map.attackRngState;
  const catches=[];
  for (const key of cast.selection.targets) {
    const view=views.get(key);
    if (!magnetEligible(context,view)) continue;
    const draw=drawAttackChance(random,MAGNET_CHANCE);
    random=draw.source;
    catches.push({targetInstanceId:key,castSerial:cast.castSerial,success:draw.success,
      x:cast.selection.originX,y:cast.selection.originY});
  }
  return {catches:freezeDeep(catches),random};
}

export function selectAttack(context,map,skillId,facing,player,targets,centers,melee,originalId) {
  const {worldX,worldY} = player;
  if (skillId === MESO_BOMB) {
    const locks = centers?.length
      ? bombTargets(centers,[...targetViews(context,map,targets).values()].filter(v=>v.eligible).map(projectileReceiver))
      : [];
    return freezeDeep({originX:worldX,originY:worldY,targets:locks.map(l=>l.key),locks});
  }
  const skill = context.content.skills[skillId];
  // The orb picks its first receiver at launch. The shark sweeps live boxes.
  if (skill.projectile?.mode === 'chain' || skillId === '15111007')
    return freezeDeep({originX:worldX,originY:worldY,targets:[]});
  if (skill.projectile?.mode==='blade') {
    const live=[...targetViews(context,map,targets).values()].filter(v=>v.eligible).map(projectileReceiver);
    const locks=lockBlade(skill.projectile,player,facing,live);
    return freezeDeep({originX:worldX,originY:worldY,locks,targets:locks.map(l=>l.key)});
  }
  const area=melee?.area;
  let range=contactWorldRect(area ? contactRectFromPoints(area.lt,area.rb) : skill.range,facing,player);
  if ([DAWN.group,PALADIN.group,PALADIN.blow,HERO.coma].includes(skillId) && area && [...targetViews(context,map,targets).values()].some(v=>
      v.eligible && contactRectsIntersect(range,v.bounds))) {
    const wide=groupArea(area,150);
    range=contactWorldRect(contactRectFromPoints(wide.lt,wide.rb),facing,player);
  }
  if (skill.zone) return freezeDeep({originX:worldX, originY:worldY, targets:[]});
  const wave = skillId === '5111006', direction = facing === 'left' ? -1 : 1;
  let waveSteps;
  if (wave) {
    const reach = waveReach(context.mapPlan.footholdCollisionPlan.segments,worldX,worldY,direction);
    if (!reach) return null;
    waveSteps = (reach-30)/55;
    if (direction > 0) range.right = Math.min(range.right,worldX+reach);
    else range.left = Math.max(range.left,worldX-reach);
  }
  const distance = v => skill.ray ? rayDistance(worldX,range.top,facing,range.right-range.left,[v.bounds]) : wave ? direction * (Math.max(range.left,v.bounds.left) + Math.min(range.right,v.bounds.right))/2
    : Math.abs(v.worldX-worldX);
  const selected = [...targetViews(context,map,targets).values()]
    .filter(v => originalId === undefined || v.mob.instanceId === originalId)
    .filter(v => v.eligible && canHitWithSpell(skillId,v.mob.templateId) && (skill.ray ? Number.isFinite(distance(v)) : contactRectsIntersect(range,v.bounds)))
    .sort((a,b) => distance(a)-distance(b) || a.placement.sourceOrder-b.placement.sourceOrder)
    .slice(0,skill.maxTargets);
  if ((skillId === '5121007' || skillId === '4211002') && !selected.length) return null;
  const ids = selected.map(v=>v.mob.instanceId);
  const projectileLock = skill.projectile?.mode === 'locked' && selected.length &&
    lockProjectile(skill.projectile,player,facing,{key:ids[0]},[projectileReceiver(selected[0])]);
  return freezeDeep({originX:worldX,originY:worldY,...(wave && {waveSteps}),
    ...(skillId==='5121001' && {dragonNodes:selected.map(v=>dragonNode(distance(v)))}),
    ...(projectileLock && {projectileLock}),targets:ids});
}

export function resolveAttackTermination(state,map,slots) {
  const replacements=new Map(),settlements=[],reactions=[];
  for (const summary of state.cast?.targetSummaries ?? []) {
    const mob = slots ? map.mobs[slots.get(summary.targetInstanceId)] : map.mobs.find(m => m.instanceId === summary.targetInstanceId);
    if (!mob || mob.life !== "alive") continue;
    const countBefore = mob.skillHitCount, countAfter = countBefore + 1, lethal = countAfter === 3;
    settlements.push(freezeDeep({ ...summary, castSerial: state.cast.castSerial, countBefore, countAfter, lethal }));
    replacements.set(mob.instanceId, Object.freeze({ ...mob, skillHitCount: countAfter, life: lethal ? "dying" : "alive" }));
    if (lethal) reactions.push(freezeDeep({ eventId: summary.eventId, targetInstanceId: mob.instanceId,
      action: "die1", restart: true, direction: summary.direction, recoil: summary.amount > 100 ? "preserve" : "clear",
      terminal: true, clearTargetEffects: true }));
  }
  requireMob(!replacements.size || map.revision < Number.MAX_SAFE_INTEGER, "attack map revision exhausted");
  return {replacements,settlements,reactions};
}
export function resolveAttackNode(context,map,input,state,cast,nextCast,nextAtMs,darkness=false,slots) {
  const skill=context.content.skills[cast.skillId];
    validateContactPoint(input.player);
    const views = targetViews(context, map, input.targets, slots);
    const origin = cast.selection ? { worldX: cast.selection.originX, worldY: cast.selection.originY } : input.player;
    const range = contactWorldRect(skill.range, cast.facing, origin);
    const forms = Boolean(context.content.basePolicy);
    const eligible = view => view && view.mob.life === "alive" && view.eligible && view.bounds &&
      canHitWithSpell(cast.skillId,view.mob.templateId) && (forms || contactRectsIntersect(range, view.bounds));
    const wave = cast.skillId === '5111006';
    if (cast.selection === null) {
      const selected = [...views.values()].filter(view => eligible(view) && contactRectsIntersect(range,view.bounds)).sort((a, b) => Math.abs(a.worldX - origin.worldX) - Math.abs(b.worldX - origin.worldX)
        || a.placement.sourceOrder - b.placement.sourceOrder
        || (a.mob.placementId < b.mob.placementId ? -1 : a.mob.placementId > b.mob.placementId ? 1 : 0)).slice(0, skill.maxTargets);
      nextCast.selection = freezeDeep({ originX: origin.worldX, originY: origin.worldY, targets: selected.map(v => v.mob.instanceId),
        ...(cast.skillId==='5121001' && {dragonNodes:selected.map(v=>dragonNode(Math.abs(v.worldX-origin.worldX)))}) });
    }
    const deadline = context.content.policy.skills[cast.skillId].nodeTimesMs[cast.nextNodeIndex];
    const selected = nextCast.selection.targets.filter((_,rank)=>nextCast.selection.dragonNodes
      ? nextCast.selection.dragonNodes[rank] === cast.nextNodeIndex : !wave || waveDeadlines[rank] === deadline)
      .map(id => views.get(id)).filter(eligible);
    if (!forms) requireMob(input.numberSlots >= selected.length, "attack number capacity exceeded");
    const lines = skill.nodeLines?.[cast.nextNodeIndex] ?? cast.selection?.throwLines ?? skill.lines ?? 1;
    const bomb = cast.skillId === MESO_BOMB;
    const lineStep = skill.throwing || cast.dawn ? THROW_LINE_PX : bomb || skill.finisher || cast.skillId === SAVAGE_BLOW.id ? SAVAGE_BLOW.lineStepPx : 15;
    requireMob(input.eventSequence <= Number.MAX_SAFE_INTEGER - selected.length * lines, "attack event sequence exhausted");
    requireMob(selected.length === 0 || map.revision < Number.MAX_SAFE_INTEGER, "attack map revision exhausted");
    let random = map.attackRngState, sequence = input.eventSequence;
    const outcomes = [], reactions = [];
    const {stun,blind,freezeMs} = cast.hero ? heroControl(cast.hero) : cast.paladin ? paladinControl(cast.paladin) : skill;
    const draw = () => {
      const drawn = drawOutcome201(random,darkness); random = drawn.source;
      return drawn.amount;
    };
    for (const view of selected) {
      const variant = punchVariant(cast.skillId,cast.nextNodeIndex,
        nextCast.selection.targets.indexOf(view.mob.instanceId),cast.castSerial);
      const impact = skill.throwing && cast.selection.locks.find(l=>l.key===view.mob.instanceId);
      const raw = bomb && bombDamage(nextCast.selection.locks.find(l=>l.key===view.mob.instanceId).mask,draw);
      const rows = bomb && bombRows(raw);
      const original = impact && [];
      const baseCount = impact && cast.selection.baseCount;
      for (let line = 0; line < (bomb ? rows.length : lines); line++) {
        const partnerLine = impact && line >= baseCount;
        // World Travel's 201-way draw includes the ordinary MISS gate. Only use
        // that gate for the extra line. Its damage comes from this receiver.
        const baseAmount = bomb ? rows[line] : partnerLine
          ? partnerDamage(original[line-baseCount],cast.selection.partnerPercent,draw()>0) : draw();
        const amount=dawnDamage(baseAmount,cast.dawn);
        const lane=cast.dawn || cast.paladin || cast.hero ? nextCast.selection.targets.indexOf(view.mob.instanceId) : 0;
        if (impact && !partnerLine) original.push(amount);
        const point = impact && throwHit(impact,line,baseCount);
        const eventId = `${state.sceneEpoch}:${++sequence}`;
        outcomes.push(freezeDeep({ eventId, sceneEpoch: state.sceneEpoch, mapGeneration: state.mapGeneration,
          castSerial: cast.castSerial, nodeIndex: cast.nextNodeIndex, targetInstanceId: view.mob.instanceId, skillId: cast.skillId,
          kind: amount === 0 ? "miss" : "damage", amount, committedAtMs: nextAtMs,
          numberAnchor: { worldX: (view.bounds.left + view.bounds.right) / 2,
            worldY: view.bounds.top - 15 - lineStep * line - (!forms && context.content.policy.skills[cast.skillId].nodeTimesMs.length > 1 ? 15 * cast.nextNodeIndex : 0) },
          ...(bomb && line===0 && {raw}),
          ...(variant!==undefined && {variant}),
          ...(skill.finisher && {perLineSound:true}),
          ...((cast.dawn || cast.paladin || cast.hero) && {line,
            delay:cast.hero || cast.paladin ? warriorImpactDelay(lane,context.timing) : dawnDelay(cast.skillId,lane,line,context.timing),
            variant:cast.hero ? heroHit(cast.hero,lane) : cast.paladin ? paladinHit(cast.paladin,lane) : dawnHit(cast.skillId,cast.castSerial,lane),
            perLineSound:Boolean(cast.paladin || cast.hero) || cast.skillId===DAWN.brandish || cast.skillId===DAWN.blade,
            ...(amount>0 && {hitAnchor:{worldX:(view.bounds.left+view.bounds.right)/2,worldY:(view.bounds.top+view.bounds.bottom)/2}})}),
          ...(amount && ['2301002','2311004','2321003',PHOENIX].includes(cast.skillId) && {hitAnchor:{
            worldX:(view.bounds.left+view.bounds.right)/2,worldY:(view.bounds.top+view.bounds.bottom)/2}}),
          ...(impact && {throwPoint:point,perLineSound:lines>1,partnerLine,melee:cast.selection.melee}),
          ...(cast.skillId===PIERCE && {variant:impact.lane}),
          ...(cast.skillId===PHOENIX && {variant:cast.selection.locks.find(l=>l.key===view.mob.instanceId).lane ? 1 : 0}),
          ...((baseCount>=3 || skill.throwing?.weapon==='bow' || skill.throwing?.weapon==='crossBow') && amount>0 && {hitAnchor:throwAnchor(point,view.worldX,view.worldY,view.bounds)}),
          ...((cast.skillId==='4211002' || cast.skillId===SAVAGE_BLOW.id) && {dropSource:{x:view.worldX,y:view.worldY}}),
          jitter: attackNumberJitter(eventId, amount, bomb,cast.skillId) }));
        if (amount !== 0) {
          const first = !nextCast.targetSummaries.some(s => s.targetInstanceId === view.mob.instanceId);
          if (bomb && !first) continue;
          const control = {};
          if ((stun || blind) && first && view.mob.skillHitCount < 2 &&
              (cast.skillId!=='5101002' || ['ground','free'].includes(view.placement.kind)) &&
              !context.templates.get(view.mob.templateId).diagnostics?.includes('boss-behavior-disabled')) {
            const roll = drawAttackChance(random,(blind ?? stun).chance);
            random = roll.source;
            if (roll.success && blind) control.blindMs = blind.durationMs;
            else if (roll.success) {
              control.stunMs = stun.durationMs;
              if (cast.skillId===DAWN.shout) control.stunSource=DAWN.shout;
            }
          }
          if (freezeMs) {
            if (cast.skillId === ICE_ARROW || cast.skillId === PHOENIX) {
              const boss = context.templates.get(view.mob.templateId).diagnostics?.includes('boss-behavior-disabled');
              if (!cast.selection.melee && view.mob.skillHitCount < 2 && canFreeze(view.mob.templateId,boss))
                control.freezeMs = freezeMs;
            } else control.freezeMs = freezeMs;
          }
          const pulse = cast.skillId===PULSE && !cast.selection.melee;
          if ((cast.skillId === '1321003' || pulse) && ['ground','free'].includes(view.placement.kind) &&
              !context.templates.get(view.mob.templateId).diagnostics?.includes('boss-behavior-disabled')) {
            const distance = Math.max(0, 250 - Math.abs(view.worldX - origin.worldX));
            control.motion = {kind:'push', dx:pulse ? pulsePush(origin.worldX,cast.facing,view.worldX,cast.castSerial,impact.lane)
              : (cast.facing === 'left' ? -1 : 1) * distance};
          }
          if (forms && first && ['5121004','5121005'].includes(cast.skillId)) control.stunMs = 1000;
          if (forms && cast.skillId === '5121005') {
            const {left,right} = view.bounds;
            const offset = view.frameOriginX ?? Math.round((right-left)/2);
            control.motion = {kind:'pull',x:origin.worldX,y:origin.worldY,stop:45+Math.max(0,offset)};
          }
          if (forms && cast.skillId === '5121007') control.motion = {
            kind:'punch',dx:FORM_ATTACKS[cast.skillId].offsets[cast.nextNodeIndex]*(cast.facing==='left'?-1:1)};
          nextCast.targetSummaries = nextCast.targetSummaries.filter(s => s.targetInstanceId !== view.mob.instanceId);
          nextCast.targetSummaries.push({ targetInstanceId: view.mob.instanceId, hasPositive: true, eventId, amount:baseAmount, direction: cast.facing === "left" ? -1 : 1 });
          reactions.push(freezeDeep({ eventId, targetInstanceId: view.mob.instanceId, action: "hit1",
            ...control, restart: true, direction: cast.facing === "left" ? -1 : 1,
            recoil: control.freezeMs ? 'preserve' : cast.skillId === '1321003' || pulse ? 'clear' : baseAmount > 100 ? "replace" : "preserve", terminal: false, clearTargetEffects: false }));
        }
      }
    }
    nextCast.nextNodeIndex++;
  return {nextCast,selected,random,sequence,outcomes,reactions};
}
