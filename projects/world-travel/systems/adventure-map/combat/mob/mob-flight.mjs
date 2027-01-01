import {list, number, oneOf, requireMob} from './mob-contract.mjs';
import {DEFAULT_SIMULATION_TIMING,resolveSimulationTiming} from '../../../../../../src/simulation/timing/simulation-timing.mjs';

// Block version is part of the derived field stamp. Older installations keep
// their rectangular goals and their own snapshot layout.
export function withMobPursuit(plan, field) {
  if (field.mobPursuit === undefined) return plan;
  requireMob([1,2].includes(field.mobPursuit) && plan.placements.length, 'unsupported pursuit controller');
  const v2 = field.mobPursuit === 2;
  const brake = v2 && plan.templates.some(t=>t.motionKind==='free');
  if (brake) requireMob(field.movementConfig?.floatDrag1===100000,'unreviewed flight drag');
  return {...plan, mobPursuit:field.mobPursuit,
    ...(v2 && {controlStreamPolicy:'gms062-controller'}),
    ...(brake && {flightBrake:field.movementConfig.floatDrag1/plan.motionConfig.referenceMass}),
    ordinaryPolicy:{...plan.ordinaryPolicy,
    aggroLeaseMs:240000,disengageDistancePx:null,
    returnPolicy:'expire target or pursuit visits, then resume legal patrol',
    blockedPredicate:v2 ? 'ground only; fixed targets recheck attack reach or local bounds'
      : 'ground and fixed targets only, while unable to approach or attack'}};
}

// The second level of Map.wz foothold/layer/platform/id is the native group.
// Include vertical and reversed segments. Walking routes are a filtered subset.
const geometry = new WeakMap();
function geometryFor(plan) {
  const cached = geometry.get(plan);
  if (cached) return cached;
  const byPlatform = new Map();
  // Keep the existing numeric indices for active groups in saved flights.
  const segments = [...plan.footholdCollisionPlan.segments].sort((a,b) =>
    a.layer-b.layer || a.platform-b.platform || a.id-b.id);
  for (const {platform,x1,x2,y1,y2} of segments) {
    const length = Math.hypot(x2-x1,y2-y1);
    requireMob(length >= 1, 'invalid flight segment');
    let group = byPlatform.get(platform);
    if (!group) {
      group = {index:byPlatform.size,left:Infinity,right:-Infinity,segments:[]};
      byPlatform.set(platform,group);
    }
    group.left = Math.min(group.left,x1,x2);
    group.right = Math.max(group.right,x1,x2);
    group.segments.push({x1,y1,tx:(x2-x1)/length,ty:(y2-y1)/length,length:Math.trunc(length)});
  }
  const groups = [...byPlatform.values()];
  requireMob(groups.length > 0, 'missing flight geometry');
  // 0086074d appends a platform on its first encounter in the nested
  // directory. In the reviewed 079 maps both layers and their platforms
  // first appear in order of their earliest support ID (see 103000104).
  // Within each platform segment order already matches the saved layout.
  const layers=new Map();
  for (const {layer,platform} of segments.sort((a,b)=>a.id-b.id)) {
    if (!layers.has(layer)) layers.set(layer,new Set());
    layers.get(layer).add(byPlatform.get(platform).index);
  }
  const order=[...new Set([...layers.values()].flatMap(ids=>[...ids]))];
  const result={groups,byPlatform,order};
  if (Object.isFrozen(plan)) geometry.set(plan,result);
  return result;
}

export function aboveOtherGroup(plan,source,sourceGroup,target,targetGroup) {
  if (sourceGroup===targetGroup || target.worldY>=source.worldY) return false;
  const group=geometryFor(plan).byPlatform.get(targetGroup);
  return !!group && source.worldX>group.left && source.worldX<group.right;
}

// Type 2 combines the current and initial support groups, not the patrol
// range. 007f8d64 reverses on overflow and 007f9482 caps the remaining lease.
export function limitJumpPursuit(plan,ai,spawnGroup,currentGroup,x,travel,stepMs) {
  if (!travel || !ai.target) return travel;
  const {byPlatform}=geometryFor(plan);
  const spawn=byPlatform.get(spawnGroup), current=byPlatform.get(currentGroup);
  const left=Math.min(spawn.left,current.left), right=Math.max(spawn.right,current.right);
  const margin=right-left>40 ? 20 : 0;
  const edge=travel<0 ? left+margin : right-margin;
  // A WT route can begin beyond the inset. Only an outward crossing may
  // shorten pursuit, never a stationary step or a move back from outside.
  if (travel<0 ? x<edge || x+travel>=edge : x>edge || x+travel<=edge) return travel;
  ai.heading=travel<0 ? 1 : -1;
  const cap=3000+drawControl(ai,3000);
  ai.aggroRemainingMs=Math.min(ai.aggroRemainingMs,stepMs*(Math.floor(cap/stepMs)+1));
  return edge-x;
}

// 062 FUN_004133f0 retains three active 32-bit words. Seven streams keep
// target lifetime, patrol group, two offsets and three terrain draws apart.
// Only the local seed expansion is project-specific. Replace the array on a
// draw so a rejected private tick cannot mutate an earlier sealed frame.
const minimum=[2,8,16];
export function createGoalWords(seed,streams=1) {
  const words = [];
  for (let i=0;i<streams*3;i++) {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    words.push((seed | minimum[i%3]) >>> 0);
  }
  return words;
}

export function validateGoalWords(words,streams=1) {
  const length=streams*3;
  requireMob(list(words,length).length===length,'incomplete pursuit streams');
  for (let i=0;i<length;i++) number(words[i],minimum[i%3],0xffffffff,true);
}

export function createFlight(seed,version) {
  return {goalKind:'none',goalGroup:-1,remainingGoals:0,flightWords:createGoalWords(seed,7),
    ...(version===2 && {controlPhaseMs:0})};
}

function draw(words,stream,range) {
  const i=stream*3, a=words[i], b=words[i+1], c=words[i+2];
  const x=(((a>>>13) ^ (a & 0x7ffc0))>>>6) ^ ((a & ~1)<<12);
  const y=(((b>>>2) ^ (b & 0x3f800000))>>>23) ^ ((b & ~7)<<4);
  const z=(((c>>>3) ^ (c & 0x1fffff00))>>>8) ^ ((c & ~15)<<17);
  words[i]=x>>>0;
  words[i+1]=y>>>0;
  words[i+2]=z>>>0;
  return ((x^y^z)>>>0)%range;
}

// 007f73f2, 007f8054, 007f81ec, 007f8646 and 007f878e use +0x250,
// including the lease roll. Only type 1 roaming uses +0x2ac (007f82e2).
export function drawControl(ai,range) {
  return draw(ai.leaseWords=ai.leaseWords.slice(),0,range);
}

export function drawWalkPatrol(ai,range) {
  return draw(ai.leaseWords=ai.leaseWords.slice(),1,range);
}

// 062 vtable 008f2398, slots 8 and 9. 007f72d9 returns 90 to 007f17b3,
// which passes it into 007f7f02. Keep the remainder across WT motion steps.
export const CONTROL_MS=90;
const phaseUnit=(()=>{
  let unit=CONTROL_MS,step=DEFAULT_SIMULATION_TIMING.fixedStepMs;
  while (step) [unit,step]=[step,unit%step];
  return unit;
})();
export function advanceControl(state,deltaMs) {
  const due=state.controlPhaseMs<deltaMs;
  state.controlPhaseMs=(state.controlPhaseMs+deltaMs)%CONTROL_MS;
  return due;
}

export function validateControlPhase(state) {
  const phase=number(state.controlPhaseMs,0,CONTROL_MS-1,true);
  requireMob(phase%phaseUnit===0,'invalid controller phase');
}

export function resetControl(ai) {
  if (ai.controlTicks!==undefined) ai.controlTicks=ai.controlPhaseMs=0;
  if (ai.heading!==undefined) ai.heading=0;
}

export function resetFlight(m,keepIntent=false) {
  if (!keepIntent) {
    delete m.steerX; delete m.steerY;
    if (m.controlPhaseMs!==undefined) m.controlPhaseMs=0;
  }
  m.goalKind='none';
  m.goalGroup=-1;
  m.remainingGoals=0;
  m.goalX=m.worldX;
  m.goalY=m.worldY;
}

export function renewPursuit(mob,newTarget,timing) {
  const {fixedStepMs} = resolveSimulationTiming(timing);
  const m=mob.motion,ai=mob.ai;
  if (newTarget) resetControl(ai);
  if (newTarget && m.kind==='free') resetFlight(m);
  ai.releasedSession=null;
  const words = m.kind==='free' ? (m.flightWords=m.flightWords.slice()) : (ai.leaseWords=ai.leaseWords.slice());
  // FUN_007f7f02 releases strictly below zero. Quantize the deadline once.
  return fixedStepMs*(Math.floor((180000+draw(words,0,60000))/fixedStepMs)+1);
}

const inside = (m, point, radius) => {
  const dx=Math.trunc(point.worldX)-m.goalX, dy=Math.trunc(point.worldY)-m.goalY;
  return dx>=-radius && dx<radius && dy>=-radius && dy<radius;
};
const clamp = (value,low,high) => Math.max(low,Math.min(high,value));

function steer(m) {
  const dx=m.goalX-m.worldX,dy=m.goalY-m.worldY;
  m.steerX=m.goalKind==='none' || Math.abs(dx)<10 ? 0 : Math.sign(dx);
  m.steerY=m.goalKind==='none' ? 1 : Math.abs(dy)<10 ? 0 : Math.sign(dy);
}

// FUN_007f8875. Visits count waypoint selections, never simulation ticks.
// False means the final pursuit draw released the target. The caller clears
// attack ownership and selects a patrol goal on this very decision.
export function selectFlightGoal(plan,m,bounds,target=null) {
  const mode=target ? 'chase' : 'roam';
  if (plan.mobPursuit===2) {
    // A held direction is also the marker for an already sampled interval.
    if (m.steerX===undefined) steer(m);
    else if (m.goalKind===mode) return true;
  }
  if (m.goalKind===mode && !inside(m,m,11) && (!target || inside(m,target,150))) return true;
  const words=m.flightWords=m.flightWords.slice();
  let x,y;
  if (target) {
    if (m.goalKind!=='chase') m.remainingGoals=60+draw(words,0,60);
    m.goalGroup=-1;
    x=Math.trunc(target.worldX)+draw(words,2,240)-120;
    y=Math.trunc(target.worldY)+draw(words,3,80)-40;
  } else {
    const {groups,order}=geometryFor(plan);
    if (m.goalKind!=='roam' || !m.remainingGoals) {
      const index=draw(words,1,groups.length);
      m.goalGroup=plan.mobPursuit===2 ? order[index] : index;
      const {left,right}=groups[m.goalGroup];
      m.remainingGoals=Math.floor((right-left+40+draw(words,0,200))/8);
    }
    const {segments}=groups[m.goalGroup];
    const segment=segments[draw(words,4,segments.length)];
    const distance=draw(words,5,segment.length);
    x=Math.trunc(segment.x1+segment.tx*distance);
    y=Math.trunc(segment.y1+segment.ty*distance+draw(words,6,60)-50);
  }
  m.goalKind=mode;
  const inset=plan.mobPursuit===2 ? 1 : 0;
  m.goalX=clamp(x,bounds.left,bounds.right-inset);
  m.goalY=clamp(y,bounds.top,bounds.bottom-inset);
  m.remainingGoals--;
  return !target || m.remainingGoals>0;
}

const modes=['none','roam','chase'];
export function validateFlight(plan,m,target) {
  if (plan.mobPursuit===2) {
    validateControlPhase(m);
    if (m.goalKind!=='none' && m.controlPhaseMs>=DEFAULT_SIMULATION_TIMING.fixedStepMs) {
      requireMob(Object.hasOwn(m,'steerX') && m.steerY!==-1,'missing steering or repeated lift');
    }
  }
  if (Object.hasOwn(m,'steerX') || Object.hasOwn(m,'steerY')) {
    requireMob(plan.mobPursuit===2 && m.goalKind!=='none','unbound flight intent');
    oneOf(m.steerX,[-1,0,1]); oneOf(m.steerY,[-1,0,1]);
  }
  oneOf(m.goalKind,modes);
  if (m.goalKind==='roam') {
    const {groups}=geometryFor(plan);
    number(m.goalGroup,0,groups.length-1,true);
    const group=groups[m.goalGroup];
    number(m.remainingGoals,0,Math.floor((group.right-group.left+239)/8)-1,true);
    requireMob(!target,'pursuit retains a patrol group');
  } else {
    requireMob(m.goalGroup===-1,'unexpected flight group');
    if (m.goalKind==='chase') {
      requireMob(!!target,'flight pursuit lost its owner');
      number(m.remainingGoals,1,118,true);
    } else requireMob(m.remainingGoals===0,'unused flight counter');
  }
  validateGoalWords(m.flightWords,7);
}

const approach = (value,target,step) => value+clamp(target-value,-step,step);

// Lift is an impulse before the integration snapshot. Water can therefore
// retain upward overspeed while drag and downward acceleration wear it off.
export function integrateFlight(m,bounds,speed,profile,brake,water,timing) {
  const {fixedStepSeconds:dt,fixedStepMs}=resolveSimulationTiming(timing);
  if (m.steerX===undefined) steer(m);
  const x=m.steerX, y=m.steerY;
  // An upward impulse is issued once. Until the next control sample the
  // vertical input is neutral, even if the old waypoint was above us.
  if (y<0) m.steerY=1;
  advanceControl(m,fixedStepMs);
  if (m.controlPhaseMs<fixedStepMs || m.goalKind==='none') { delete m.steerX; delete m.steerY; }
  const vx=m.velocityX, vy=y<0 ? -speed*(water ? 5 : 1) : m.velocityY;
  const push=profile.maxAccelerationPxPerSec2*dt, slow=brake*dt;
  m.velocityX=approach(vx,x*speed,x ? push : slow);
  const v=approach(vy,clamp(vy,-speed,speed),slow);
  m.velocityY=y===0 ? approach(v,0.3*speed,v<0.3*speed ? push/2 : push) : Math.min(speed,v+push);
  const nextX=m.worldX+(vx+m.velocityX)*dt/2, nextY=m.worldY+(vy+m.velocityY)*dt/2;
  m.worldX=clamp(nextX,bounds.left,bounds.right-1);
  m.worldY=clamp(nextY,bounds.top,bounds.bottom-1);
  // 007f93c9..9461 redirects only the clipped axes. At the upper edge
  // 007f9435 reads the resolved X, unlike the lower edge which reads Y.
  // Keep WT waypoints inside the bounds accepted by replay and pursuit.
  if (m.goalKind!=='none') {
    if (nextX!==m.worldX) {
      const goal=m.worldX===bounds.left ? m.worldX+30 : m.worldX-30;
      m.goalX=clamp(Math.trunc(goal),bounds.left,bounds.right-1);
    }
    if (nextY!==m.worldY) {
      const goal=m.worldY===bounds.top ? m.worldX+30 : m.worldY-30;
      m.goalY=clamp(Math.trunc(goal),bounds.top,bounds.bottom-1);
    }
  }
  if (x) m.facing=x<0 ? 'left' : 'right';
}
