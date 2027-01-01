import {HERO} from '../../../../../src/simulation/skills/hero.mjs';
import {DAWN,dawnDelay} from '../../../../../src/simulation/skills/dawn-warrior.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';
import {mobileSummon} from '../skill/magnet.mjs';
import {footholdYAtX} from '../../../../../src/simulation/movement/foothold-collision-plan.mjs';
import {isMagicSource} from './damage-source.mjs';
import {evadesArmStrike} from './altar-quake.mjs';
import {applyFreeze,advanceFreeze} from '../../../../../src/simulation/skills/freeze.mjs';
import {ICE_ARROW,PHOENIX} from '../../../../../src/simulation/skills/crossbow.mjs';
import {isBossSummon} from '../skill/attack-targets.mjs';
import {drawGroundAreas, groundAreaCooldownMs, groundAreaStep, intersectsGroundAreas} from '../../../../../src/simulation/contact/ground-areas.mjs';
import {mobFootholdOrder} from '../../../../../src/simulation/contact/mob-foothold-order.mjs';
import {ASSASSINATE,assassinateLineDelay} from '../../../../../src/simulation/skills/assassinate.mjs';
import {bishopImpactDelay,impactOffset,SAVAGE_BLOW,THROW_LINE_PX,lineIntervalMs,
  quantizeImpactDelay,warriorImpactDelay} from '../../../../../src/simulation/skills/skill-timing.mjs';
import {MESO_BOMB,bombRows} from '../../../../../src/simulation/skills/meso-skills.mjs';
import {availableSpells, queueSpell, spawnBatch, walkSummon} from './spells.mjs';
import {scheduleAttackEffect} from './monster-effects.mjs';
import {ailmentPolicy, missesInDarkness} from '../../../../../src/simulation/actor/ailments.mjs';
import {ordinaryPlayerWorldRect, ordinaryPointInside, ordinaryRelativeSegmentIntersection} from '../../../../../src/simulation/contact/contact-geometry.mjs';
import {mobAttackReaches,mobAttackOrigin,lockMobProjectile,mobProjectileVector,mobProjectilePosition} from '../../../../../src/simulation/contact/mob-aim.mjs';
import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
import {layoutDamageGlyphs} from '../../../../../src/presentation/components/ms-skill-visual/src/damage-number-layout.mjs';
import {cancelPlan,planAction} from './core-action.mjs';
import {armArea} from './detonation.mjs';
import {encounterFor} from './encounter.mjs';
import {advanceSummonPush, fly, pursueGround, roll} from './motion.mjs';

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const duration = clip => clip.frames.reduce((sum, frame) => sum + frame.durationMs, 0);

import {box,hittable,living} from './roster.mjs';
export {createMonster} from './roster.mjs';

function impact(m, action, attack, intersection, castSerial = m.castSerial) {
  m.impact = {action, sourceType: attack.type, castSerial, intersection,
    sourcePoint: {worldX: m.worldX, worldY: m.worldY}};
}

function setAction(mob, action) {
  delete mob.launch;
  delete mob.castRect;
  if (action === 'die1') { delete mob.zone; delete mob.pendingSpell; delete mob.planned; cancelPlan(mob,'death'); }
  mob.action = action;
  mob.elapsedMs = 0;
  mob.frameIndex = 0;
  mob.vx = mob.vy = 0;
}

function showHit(m, skillId) {
  if (m.part && /^(attack|skill)/.test(m.action)) return;
  if (m.action !== 'hit1' || skillId === '5121007') setAction(m,'hit1');
}

// Draw once per cast. Keep this stream independent from damage and digit jitter.
function selectAreas(state, attack) {
  const rng = {seed: state.areaSeed ?? state.seed};
  const areas = drawGroundAreas(attack.ground, attack.range.attackCount, n => roll(rng, n));
  state.areaSeed = rng.seed;
  return areas;
}

function readyFor(attack, m, player) {
  if (!player) return false;
  if (attack.type === 3) {
    if (attack.clipped) return attack.ground.some(area=>area && overlaps(area.rect,player));
    const {lt, rb, start, areaCount} = attack.range;
    const width = rb[0] - lt[0];
    return overlaps({left: m.worldX + start * width, right: m.worldX + (start + areaCount) * width,
      top: m.worldY + lt[1], bottom: m.worldY + rb[1]}, player);
  }
  if (attack.type === 0) return overlaps(box(m, attack.range), player);
  const {sp,r} = attack.range;
  // The ship rotates its two attacks while hovering near the player's feet.
  // Its spawn point is 113 px above them, so the strip alone starves attack1.
  if (attack.type === 2 && !m.part && !m.capabilities) {
    const dx = Math.max(player.left-m.worldX,0,m.worldX-player.right);
    const dy = Math.max(player.top-m.worldY,0,m.worldY-player.bottom);
    return Math.hypot(dx,dy) <= r;
  }
  if (attack.radiusMode === 'absolute') {
    const {worldX:cx,worldY:cy} = mobAttackOrigin(m,m.facing,sp);
    const dx = Math.max(player.left - cx, 0, cx - player.right);
    const dy = Math.max(player.top - cy, 0, cy - player.bottom);
    return Math.hypot(dx, dy) < Math.abs(r);
  }
  return mobAttackReaches(attack.type,m,m.facing,sp,r,player);
}

function release(m, attack, player) {
  if (!player && attack.type !== 2) return;
  if (attack.type === 3) {
    // Even when the player straddles two columns, the cast produces only one candidate.
    if (intersectsGroundAreas(m.zone.areas, attack.range, m.facing, player)) {
      impact(m, m.zone.name, attack, {kind: 'ordinary-rectangle'}, m.zone.serial);
    }
    return;
  }
  if (attack.type === 0 || attack.type === 1) {
    if (attack.type === 1 || overlaps(m.castRect ?? box(m,attack.range),player)) {
      impact(m, m.action, attack, {kind: attack.type === 0 ? 'ordinary-rectangle' : 'ordinary-circle'});
    }
    return;
  }
  const {origin:point,direction} = m.launch;
  delete m.launch;
  if (ordinaryPointInside(point, player)) {
    impact(m, m.action, attack, {kind: 'ordinary-projectile-birth', enter: 0, exit: 0, point});
    return;
  }
  m.ball = {origin:point,x:point.worldX,y:point.worldY,action:m.action,castSerial:m.castSerial,
    dx:direction.x,dy:direction.y,facing:m.castFacing,age:0};
}

function stepBall(m, attack, player, {fixedStepMs}) {
  if (!m.ball) return;
  const ball = {...m.ball, age: m.ball.age + fixedStepMs};
  const speed = attack.bulletSpeed ?? 240;
  const progress = Math.min(1,speed * ball.age / (1000 * attack.range.r));
  const vector = mobProjectileVector({origin:ball.origin,direction:{x:ball.dx,y:ball.dy}},attack.range.r);
  const point = mobProjectilePosition(ball.origin,vector,progress);
  ball.x = point.worldX;
  ball.y = point.worldY;
  const intersection = ordinaryRelativeSegmentIntersection({worldX: m.ball.x, worldY: m.ball.y},
    {worldX: ball.x, worldY: ball.y}, player);
  if (intersection) {
    impact(m, ball.action, attack, intersection, ball.castSerial);
    m.ball = null;
  } else m.ball = progress === 1 ? null : ball;
}

export function stepMonster(state, m, field, actions, movement, target, canCast = true, preparedName, starts, sessionTiming) {
  if (m.retired || m.hidden) return;
  const timing = resolveSimulationTiming(sessionTiming);
  const {fixedStepMs} = timing;
  const {info, attacks, geometry, idle} = field.boss.templates[m.templateId];
  const clip = () => actions[m.action] ?? field.boss.templates[m.templateId].poseTiming?.[m.action] ??
    field.boss.onDemand[m.templateId][m.action].body;
  const before = m.elapsedMs;
  m.elapsedMs += fixedStepMs;
  if (m.action === 'regen') {
    if (m.elapsedMs < duration(clip())) {
      m.frameIndex = seekClipPresentation(clip(), m.elapsedMs).frameIndex;
      return;
    }
    setAction(m, idle);
    m.body = box(m, geometry[idle][0]);
    // Keep the full opening attack interval available after the arm becomes targetable.
    if (!m.locked) m.readyAt = state.time + field.boss.event.attackIntervalMs;
  }
  if (m.locked) {
    m.frameIndex = seekClipPresentation(actions[idle], m.elapsedMs).frameIndex;
    return;
  }
  if (!m.hp || m.detonating) {
    if (m.elapsedMs >= duration(actions.die1)) {
      m.retired = true;
      if (info.children) spawnBatch(state, field, info.children, m);
      return;
    }
    m.frameIndex = seekClipPresentation(actions.die1, m.elapsedMs).frameIndex;
    return;
  }
  const player = ordinaryPlayerWorldRect(target);
  if ((state.time - m.spawnedAt) % 5000 === 0) {
    m.hp = Math.min(m.maxHP ?? info.maxHP, m.hp + (m.recovery ?? info.hpRecovery ?? 0));
    m.mp = Math.min(info.maxMP, m.mp + (info.mpRecovery ?? 0));
  }
  if (m.ball) stepBall(m, attacks[m.ball.action], target, timing);
  if (m.zone) {
    const age = state.time - m.zone.at;
    const area = attacks[m.zone.name];
    const step = groundAreaStep(age, fixedStepMs, area.attackAfter, area.warningMs);
    if (step.release && player) release(m, area, player);
    if (step.finished) delete m.zone;
  }
  const attack = attacks[m.action];
  if (attack && attack.type !== 3 && (before < attack.attackAfter || before === 0) &&
      m.elapsedMs >= attack.attackAfter && !evadesArmStrike(state,m,attack,movement,target)) release(m, attack, player);
  if (m.action !== idle && m.elapsedMs >= duration(clip()) &&
      (!attack || attack.type === 3 || m.elapsedMs >= attack.attackAfter)) setAction(m, idle);
  if (m.hitTimes?.[0] <= state.time) {
    m.hitTimes = m.hitTimes.slice(1);
    showHit(m);
  }
  const frozen = advanceFreeze(m,fixedStepMs);
  const pushing = m.push && (m.capabilities?.control ?? m.part === 'summon');
  if (pushing) advanceSummonPush(m,field,idle,timing);
  if (!pushing && !frozen && !(m.stunnedUntil > state.time) && (m.action === idle || m.action === 'move')) {
    const motion = m.capabilities?.motion;
    if (motion === 'fly' || (!motion && idle === 'fly')) fly(m, state, field, movement, info, timing);
    if (motion === 'ground') {
      const moving = pursueGround(m,field,movement,timing) && actions.move ? 'move' : idle;
      if (m.action !== moving) setAction(m,moving);
    } else if (!motion && m.part === 'summon' && idle === 'stand') {
      const old = m.worldX;
      walkSummon(m, field, movement);
      const moving = old === m.worldX ? idle : 'move';
      if (m.action !== moving) setAction(m, moving);
    }
    if (canCast && !m.airborne && m.capabilities?.cast !== false && !m.ball && !m.impact && !m.pendingSpell && state.time >= m.readyAt) {
      if (starts && m.capabilities.goal) {
        starts.push({mob:m,reply:preparedName,commit() {
          startAction(state,m,field,player,movement,preparedName);
          refreshBody(m,clip(),geometry);
        }});
        return;
      }
      startAction(state, m, field, player, movement, preparedName);
    }
  }
  refreshBody(m,clip(),geometry);
}

function refreshBody(m,clip,geometry) {
  m.frameIndex = seekClipPresentation(clip, bodyElapsed(m,clip)).frameIndex;
  const frame = geometry[m.action][m.frameIndex];
  m.previousBody = m.body;
  if (m.capabilities && m.body) {
    m.lastBody = {left:m.body.left-m.worldX,right:m.body.right-m.worldX,
      top:m.body.top-m.worldY,bottom:m.body.bottom-m.worldY};
  }
  m.body = frame.lt ? box(m, frame) : null;
}

function chooseAction(state, m, field, player, movement, preparedName) {
  const plan = field.boss;
  const {attacks, idle} = plan.templates[m.templateId];
  if (idle === 'fly' || m.capabilities?.aim) m.facing = movement.worldX < m.worldX ? 'left' : 'right';
  const names = Object.keys(attacks);
  const unavailable = m.preparing ? {} : null;
  const eligible = names.filter(name => {
    const a = attacks[name];
    const reason = a.type === 3 && (m.zone || state.time < (m.lastZone ?? -Infinity) + groundAreaCooldownMs) ? 'cooldown'
      : m.mp < (a.conMP ?? 0) ? 'mp' : !readyFor(a,m,player) ? 'range' : null;
    if (reason && unavailable) unavailable[name] = reason;
    return !reason;
  });
  let choice;
  if (m.capabilities) {
    const choices = [...eligible.map(name=>({name})),...availableSpells(state,plan,m,movement,unavailable)];
    return planAction(state,plan,m,choices,preparedName,unavailable);
  } else if (!m.part) {
    // Preserve the ship encounter's authored local rotation.
    for (let i = 0; i < names.length; i++) {
      const name = names[(m.nextAttack + i) % names.length];
      if (eligible.includes(name)) { choice = {name}; break; }
    }
  } else {
    const choices = [...eligible.map(name => ({name})), ...availableSpells(state, plan, m, movement)];
    if (m.planned) {
      choice = choices.find(c => c.name === m.planned && c.key === m.plannedKey);
      if (!choice) { delete m.planned; delete m.plannedKey; return; }
    } else if (choices.length) {
      choice = choices[roll(state, choices.length,'choice')];
    }
    if (choice && m.part === 'core' && plan.onDemand?.[m.templateId] && preparedName !== choice.name) {
      m.planned = choice.name;
      m.plannedKey = choice.key;
      return;
    }
  }
  return choice;
}

// Additional effects sample terrain at cast time. They have no collision or damage identity.
export function effectPoints({lt,rb,step,jitter,capacity,bySegment},caster,segments,draw,variants) {
  const points = [];
  const floors = bySegment ? mobFootholdOrder(segments) : segments;
  const x0 = Math.round(caster.worldX), y0 = Math.round(caster.worldY);
  for (let dx=lt[0];dx<rb[0];dx+=step) {
    const x = x0+dx+draw(jitter);
    const levels = new Set();
    for (const s of floors) {
      if (s.x1>=s.x2) continue;
      // 00861498 appends a height for EACH segment, inclusive endpoints,
      // with signed integer division on the height delta before adding y1.
      if (bySegment) {
        if (x<s.x1 || x>s.x2) continue;
        const y=s.y1+Math.trunc((s.y2-s.y1)*(x-s.x1)/(s.x2-s.x1));
        if (y>=y0+lt[1] && y<=y0+rb[1]) {
          // 0042e105..0042e174 chooses the variant before drawing the Y offset.
          const variant=draw(variants);
          points.push({x,y:y+draw(5)-2,variant});
        }
        continue;
      }
      const y = footholdYAtX(s,x);
      if (y!==null && y>=y0+lt[1] && y<=y0+rb[1]) levels.add(y);
    }
    for (const y of levels) points.push({x,y});
  }
  if (points.length>capacity) throw new Error('Effect exceeds compiled terrain capacity');
  return points;
}

function startAction(state,m,field,player,movement,preparedName) {
  const plan = field.boss;
  const {attacks} = plan.templates[m.templateId];
  const names = Object.keys(attacks);
  const priorFacing = m.facing;
  const choice = chooseAction(state,m,field,player,movement,preparedName);
  if (!choice) return;
  const {name} = choice;
  const candidate = attacks[name];
  const areas = candidate?.type === 3 ? selectAreas(state, candidate) : null;
  delete m.planned;
  delete m.plannedKey;
  if (areas && !areas.length) {
    if (candidate.clipped) {
      m.readyAt=state.time+plan.event.attackIntervalMs;
      cancelPlan(m,'empty');
    }
    return;
  }
  m.castFacing = m.facing;
  m.castSerial++;
  setAction(m, name);
  if (candidate?.type === 0) m.castRect = box(m,candidate.range);
  if (candidate?.type === 2) m.launch = lockMobProjectile(m,m.facing,candidate.range.sp,player,priorFacing);
  const ornament=plan.templates[m.templateId].ornaments?.[name];
  if (ornament) scheduleAttackEffect(state,m,ornament,field.footholdCollisionPlan.segments,effectPoints);
  const extra = plan.templates[m.templateId].additional?.[name];
  if (extra) {
    const at = state.time+extra.after;
    const index = state.mobs.indexOf(m);
    const points = extra.columns ? effectPoints(extra.columns,m,field.footholdCollisionPlan.segments,
      n=>roll(state,n,'visual')) : extra.points;
    points.forEach(({x,y},lane)=>{
      const variant = roll(state,extra.durations.length,'visual');
      const tag = [index,name,extra.variants?.[variant] ?? variant,lane].join(':');
      state.visuals.push({tag,x,y,at,until:at+extra.durations[variant],source:m.key,serial:m.castSerial});
    });
  }
  if (areas) {
    m.zone = {name, areas, serial: m.castSerial, at: state.time};
    m.lastZone = state.time;
  }
  if (choice.key) queueSpell(state, plan, m, choice);
  else {
    m.nextAttack = (names.indexOf(name) + 1) % names.length;
    m.mp -= candidate.conMP ?? 0;
  }
  m.readyAt = state.time + (plan.event.attackIntervalMs ?? 2400);
}

export function bodyElapsed(m, clip) {
  return clip.playback.mode === 'once' ? Math.min(m.elapsedMs, duration(clip) - 1) : m.elapsedMs;
}

const crusherTiming = {targetStepMs:70,targetCapMs:280,lineStepMs:120};
export function receivers(state, plan) {
  const {min, max} = plan.damage;
  const policy = ailmentPolicy(state.ailments ?? [], state.time);
  const targets = state.mobs.filter(hittable).map(m => {
    const target = {...m, active: true, alive: true, boss: m.capabilities ? !m.capabilities.control : m.part !== "summon"};
    if (m.capabilities || m.part === 'arm' || m.part === 'core') {
      // Each altar part is stationary. Test its current main and extra rectangles separately.
      const frame = plan.templates[m.templateId].geometry[m.action][m.frameIndex];
      target.hitBoxes = [frame, ...(frame.rect ?? [])].map(rect => box(m, rect));
    }
    return target;
  });
  // A locked shot can follow a living parent. An existing status may transfer its
  // source using the last local footprint. Neither path admits a strike or a refresh.
  const closed = state.mobs.filter(m=>m.capabilities && living(m) && !hittable(m))
    .map(m=>({...m,active:true,alive:true,invincible:true,hitBoxes:[]}));
  const live = closed.length ? targets.concat(closed) : targets;
  const attachments = closed.length ? targets.concat(closed.map(m=>m.lastBody ? {...m,hitBoxes:[{
    left:m.worldX+m.lastBody.left,right:m.worldX+m.lastBody.right,
    top:m.worldY+m.lastBody.top,bottom:m.worldY+m.lastBody.bottom}]} : m)) : targets;
  const damagePolicy = plan.event?.damagePolicy;
  const classify = damagePolicy === 'pianus' || damagePolicy === 'skill-source' ? isMagicSource : null;
  const immune = (target, magic) => target.immunity?.until > state.time &&
    target.immunity.id === (magic ? 141 : 140);
  const canApplyStatus = (target, id) => !immune(target, classify(id));
  const canDamage = (request,target) => {
    const magic = classify ? classify(request.id) : request.magic;
    if (immune(target, magic)) return false;
    return !missesInDarkness(policy,n=>roll(state,n,'damage'),75);
  };
  return {receivers:targets,live,attachments,canDamage,
    ...(classify && {classify, canApplyStatus}),
    // Only Pianus also excludes immune targets from Assassinate selection and movement.
    ...(damagePolicy === 'pianus' && {canAttach:canApplyStatus}),
    evaluate: (request, target) => {
      if (!canDamage(request,target)) return 0;
      return min + roll(state, max - min + 1,'damage');
    }};
}

export function settle(state, request, field, sessionTiming) {
  const timing = resolveSimulationTiming(sessionTiming);
  const plan = field.boss;
  const stacks = [], accepted = [];
  if (request.epoch != null && request.epoch !== field.sceneEpoch) return {...request,targets:[]};
  const savage = request.id === SAVAGE_BLOW.id, crusher = request.id === '1311001';
  const assassination = request.id === ASSASSINATE;
  const bomb = request.id === MESO_BOMB;
  const staggered = request.dawn || request.paladin || request.hero;
  const lineStep = request.throwing || staggered ? THROW_LINE_PX : savage || bomb || assassination ? SAVAGE_BLOW.lineStepPx : 40;
  for (const result of request.targets) {
    const index = state.mobs.findIndex(m => m.key === result.key);
    const m = state.mobs[index];
    if (!living(m) || !result.damage.length ||
        (result.spawnedAt !== undefined && result.spawnedAt !== m.spawnedAt) ||
        (m.capabilities && !hittable(m))) continue;
    accepted.push(result);
    if (!result.hit && !m.part && !m.capabilities && !savage && !bomb && !assassination && !request.throwing && !staggered) continue;
    const template = plan.templates[m.templateId];
    const head = template.geometry[m.action][m.frameIndex].head;
    const x = m.worldX + (m.facing === 'left' ? head[0] : -head[0]), y = m.worldY + head[1];
    const stack = [];
    const lineSound = assassination || request.hero || request.paladin || (request.throwing && request.lines>1) || request.id===DAWN.brandish || request.id===DAWN.blade;
    const weaponHit = assassination || (lineSound && request.id !== HERO.final && (request.paladin || request.hero || request.melee || request.id === '4111005' || request.id === '3111006'));
    const rows = bomb ? bombRows(result.damage) : result.damage;
    const damage = result.damage.reduce((sum,n)=>sum+n,0);
    m.hp = Math.max(0,m.hp-damage);
    rows.forEach((amount, line) => {
      const jitter = amount ? Array.from(String(amount), () => roll(state, 2,'jitter')) : [];
      const data = layoutDamageGlyphs({kind: amount ? 'damage' : 'miss', amount, jitter, sceneEpoch: field.sceneEpoch,
        eventId: m.key + ':' + request.serial + ':' + (request.id === HERO.final ? 'final' : request.nodeIndex ?? 0) + ':' + line}, plan.glyphs);
      // HP remains atomic. Number and nonlethal hit clocks follow the receiver.
      const delay = request.hero || request.paladin ? warriorImpactDelay(result.targetIndex ?? 0,timing) :
        request.dawn ? dawnDelay(request.id,result.targetIndex??0,line,timing) :
        assassination ? assassinateLineDelay(line) :
        request.throwing ? line * lineIntervalMs(request.id) : savage || bomb ? line * SAVAGE_BLOW.lineStepMs :
        crusher ? impactOffset(result.targetIndex ?? 0,line,crusherTiming) : bishopImpactDelay(request.id,result.targetIndex);
      stack.push({x, y: y - (request.throwing || staggered ? 15 : 0) - lineStep * line, at: state.time + delay, data,
        ...((request.throwing && line > 0 || staggered && delay>0) && {follow:{key:m.key,spawnedAt:m.spawnedAt,x:m.worldX,y:m.worldY}}),
        ...((savage || lineSound) && amount > 0 && (weaponHit
          ? {damageTarget:{key:m.key,spawnedAt:m.spawnedAt}} : {hitSkill:request.id})),
        ...(!request.dawn && !savage && field.skillSet?.forms && {target: m.key + ':' + m.spawnedAt})});
    });
    stacks.push(stack);
    if (m.hp > 0 && result.hit && m.hp <= m.capabilities?.explosion?.threshold) {
      armArea(state,m,index,field,'damage');
      continue;
    }
    // Altar 6300004 only. Resolve the complete request before checking the
    // threshold. Action 1 uses die1, without a second attack or pending area.
    const trigger = template.info.selfDestruction;
    if (plan.event.kind === 'altar' && m.part === 'summon' && trigger?.action === 1 &&
        result.hit && damage > 0 && m.hp > 0 && m.hp <= trigger.hp) {
      Object.assign(m,{hp:0,retirementReason:'self-destruction',body:null});
      delete m.push;
      delete m.hitTimes;
    }
    const controlled = request.hero || request.paladin || request.id === '5101002'
      ? mobileSummon(m,template) : (m.capabilities?.control ?? (m.part === 'summon'));
    if (m.hp && result.hit && request.freezeMs && controlled) {
      const crossbow = request.id === ICE_ARROW || request.id === PHOENIX;
      const duration = crossbow ? Math.max(m.freezeMs ?? 0,request.freezeMs) : request.freezeMs;
      applyFreeze(m,duration,crossbow && isBossSummon(m.templateId),m.templateId);
    }
    // Only mobile summons can be controlled. A multi-hit skill stuns on its first positive hit.
    if (m.hp && result.hit && controlled) {
      if (request.blind && roll(state,100) < request.blind.chance) {
        m.blindUntil = state.time + request.blind.durationMs;
      }
      if (request.stun && roll(state,100) < request.stun.chance) {
        m.stunnedUntil = state.time + request.stun.durationMs;
        m.assaultAt = state.time;
        m.stunSource = request.id;
        m.impact = null;
        if (template.geometry.hit1) setAction(m,'hit1');
      }
      if (request.punch) m.push = {remaining: request.punch, age: 0, duration: timing.fixedStepMs};
      if (['5121004', '5121005'].includes(request.id) && m.stunSerial !== request.serial) {
        m.stunSerial = request.serial;
        m.stunnedUntil = state.time + 1000;
        if (request.id === '5121005') {
          const dx = request.originX - m.worldX;
          const stop = 45 + Math.round((m.body.right - m.body.left) / 2);
          m.push = {remaining: Math.sign(dx) * Math.max(0, Math.abs(dx) - stop), age: 0};
        }
      }
    }
    if (m.hp && result.pushX && controlled) m.push = {remaining:result.pushX,age:0};
    if (!m.hp) {
      delete m.freezeMs;
      setAction(m, 'die1');
      m.ball = null;
      if (m.part || m.capabilities) {
        m.impact = null;
        m.hit = null;
      }
    } else if (template.geometry.hit1) {
      const reacts = n => n > 0 && n >= template.info.pushed;
      const impacts = bomb ? (result.damage.some(reacts) ? [stack[0]] : [])
        : stack.filter((_,line) => reacts(result.damage[line]));
      if (impacts[0]?.at === state.time) showHit(m,request.id);
      if (savage || assassination || crusher || request.throwing || staggered) m.hitTimes = impacts.map(row=>row.at).filter(at=>at>state.time);
    }
  }
  if (accepted.length) encounterFor(plan.event).afterDamage?.(state,plan);
  displayDamage(state, plan, stacks, bomb, staggered, timing);
  // Preserve each target's position, separating only overlapping digit columns.
  if (stacks.length > 2) separateStacks(stacks);
  if (stacks.length === 2) {
    const [left, right] = stacks.sort((a, b) => a[0].x - b[0].x);
    const half = stack => Math.ceil(Math.max(...stack.map(n => n.data.bounds.width)) / 2);
    const overlap = left[0].x + half(left) + 4 - (right[0].x - half(right));
    if (overlap > 0) {
      for (const n of left) n.x -= overlap / 2;
      for (const n of right) n.x += overlap / 2;
    }
  }
  return {...request,targets:accepted};
}

// Keep closely spaced part labels near their heads without moving an entire side of the boss.
function separateStacks(stacks) {
  const placed = [];
  for (const stack of stacks) {
    // Match projectBoss's pixel rounding before testing gaps. With fractional
    // centers, roundoff can reject even the two outermost candidates.
    const x = Math.round(stack[0].x);
    const half = Math.ceil(Math.max(...stack.map(n => n.data.bounds.width)) / 2);
    const top = stack.at(-1).y - 40, bottom = stack[0].y + 10;
    const neighbors = placed.filter(p => top < p.bottom && bottom > p.top);
    const choices = [x, ...neighbors.flatMap(p => [p.left - half - 4, p.right + half + 4])];
    const center = choices.sort((a, b) => Math.abs(a - x) - Math.abs(b - x))
      .find(c => neighbors.every(p => c + half + 4 <= p.left || c - half - 4 >= p.right));
    for (const row of stack) row.x = center;
    placed.push({left: center - half, right: center + half, top, bottom});
  }
}

// Only presentation is staggered. All damage lines have already settled in the same tick.
// Allocate lanes per target, then stagger each line inside its wave.
function displayDamage(state, plan, stacks, bomb, staggered, timing) {
  if (staggered) {
    const available=plan.numbers.map((_,i)=>i).filter(i=>!state.numbers[i] || state.numbers[i].at+1000<=state.time);
    const rows=stacks.flat();
    if (rows.length>available.length) throw new RangeError('insufficient staggered damage lanes');
    rows.forEach((row,i)=>{state.numbers[available[i]]=row;});
    return;
  }
  if (!stacks.length) return;
  // Never overwrite a queued wave. Prefer a lane with no pending deadline.
  const deadline = i => state.numbers[i]?.next?.at ?? state.numbers[i]?.at ?? -Infinity;
  const free = plan.numbers.map((_, i) => i).sort((a,b)=>deadline(a)-deadline(b));
  function schedule(lane,row) {
    const current = state.numbers[lane];
    if (!current || (!current.next && current.at < state.time)) {
      state.numbers[lane] = row;
      return;
    }
    // Rebuild the chain without mutating rows in the last published snapshot.
    const queue = [];
    for (let n=current;n;n=n.next) queue.push(n);
    queue.push(row);
    queue.sort((a,b)=>a.at-b.at);
    let prior;
    for (const item of queue) {
      const {next,...copy} = item;
      if (!prior) state.numbers[lane] = copy;
      else {
        copy.at = Math.max(prior.at+timing.fixedStepMs,copy.at);
        prior.next = copy;
      }
      prior = copy;
    }
  }
  if (bomb) {
    // Each mask has its own row count, with no extra delay between targets.
    const rows = stacks.flat();
    if (rows.length > free.length) throw new RangeError('insufficient bomb damage lanes');
    rows.forEach((row,i)=>schedule(free[i],row));
    return;
  }
  const lines = stacks[0].length;
  const capacity = Math.floor(plan.numbers.length / lines);
  if (!capacity) throw new RangeError('skill exceeds available damage lanes');
  const waves = Math.ceil(stacks.length / capacity);
  const interval = quantizeImpactDelay(1000 / waves, timing);
  for (const [i, stack] of stacks.entries()) {
    const wave = Math.floor(i / capacity);
    for (const [line, row] of stack.entries()) {
      const lane = free[(i % capacity) * lines + line];
      // Multiline attacks already have one deadline per lane. Rotate on that deadline.
      if (lines === 1) row.at += wave * interval;
      schedule(lane,row);
    }
  }
}
