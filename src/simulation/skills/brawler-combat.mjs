// CMS079 supplies the range and target count. The shark uses the existing
// horizontal sweep, while the ball chooses a fresh leg at each actual impact.
const shark = Object.freeze({mode:'piercing', range:600, speed:800, top:-60, bottom:0, limit:6});
const orb = Object.freeze({mode:'chain', range:200, speed:1500, top:-90, bottom:30, limit:6,
  hop:150, extension:400});

export function brawlerProjectile(id) {
  if (id === '15111007') return shark;
  if (id === '5121002') return orb;
}

// Three impact tracks, each covering one third of Dragon Strike's 400 px.
// Assign once at selection time so moving through a boundary cannot hit twice.
export function dragonNode(distance) {
  return Math.min(2, Math.floor(distance * 3 / 400));
}

// A selected receiver triggers the advance even when the damage roll misses.
// Both clocks start at the beginning of the action (release for Screw Punch).
export function punchMotion(id, facing, elapsedMs) {
  const reverse = id === '5101002';
  if (!reverse && id !== '5101004' && id !== '15101003') return null;
  const direction = (facing === 'left' ? -1 : 1) * (reverse ? -1 : 1);
  const steps = reverse ? [120,6,2,1] : [109,9,6,4,2];
  const rush = {steps:steps.map(dx=>direction*dx), carryMs:elapsedMs-(reverse ? 480 : 0)};
  const deadline = reverse ? 1960 : 1450;
  const skills = id === '5101004' ? [id] : ['5101002','15101003'];
  return {rush, deadline, skills};
}

function eligible(receiver, id) {
  return receiver.active !== false && receiver.alive !== false && !receiver.invincible && !receiver.fault &&
    (!receiver.allowedSkills?.length || receiver.allowedSkills.includes(id));
}

// Pick the nearest eligible rectangle centre, clipped to the actual search
// area. A large boss can be hit near its edge, but cannot extend the route.
function nextLeg(shot, receivers) {
  const {worldX:x, worldY:y, hits, spec} = shot;
  const sign = shot.facing === 'left' ? -1 : 1;
  const reach = hits.length ? Math.min(spec.hop, spec.extension-sign*(x-shot.firstX)) : spec.range;
  const height = hits.length ? spec.hop : (spec.bottom-spec.top)/2;
  let nearest;
  for (const receiver of receivers) {
    const {key,spawnedAt} = receiver;
    if (!eligible(receiver,shot.id) || hits.some(hit=>hit.key===key)) continue;
    for (const box of receiver.hitBoxes ?? [receiver.body]) {
      const a = sign*(box.left-x), b = sign*(box.right-x);
      if (Math.max(a,b) < 0 || Math.min(a,b) > reach || box.top > y+height || box.bottom < y-height) continue;
      const dx = sign*Math.max(0,Math.min(reach,(a+b)/2));
      const dy = Math.max(-height,Math.min(height,(box.top+box.bottom)/2-y));
      const length = Math.hypot(dx,dy);
      if (!nearest || length < nearest.length) nearest = {x,y,dx,dy,length,lock:{key,spawnedAt}};
    }
  }
  // An empty first shot still travels visibly. A chain with no next target ends.
  return nearest ?? (hits.length ? null : {x,y,dx:sign*spec.range,dy:0,length:spec.range});
}

export function launchOrb(shot, receivers) {
  return {...shot,leg:nextLeg(shot,receivers)};
}

// Carry unused travel distance across legs, including coincident targets. The
// six distinct identities bound the loop even if every rectangle overlaps.
export function advanceOrb(shot, deltaMs, receivers) {
  const impacts = [];
  const elapsedMs = shot.elapsedMs + deltaMs;
  let distance = shot.distance + shot.spec.speed*deltaMs/1000;
  while (shot.leg) {
    const {x,y,dx,dy,length,lock} = shot.leg;
    if (lock && !receivers.some(r=>r.key===lock.key && r.spawnedAt===lock.spawnedAt && eligible(r,shot.id))) break;
    if (distance < length) {
      const t = distance/length;
      return {impacts,next:{...shot,elapsedMs,distance,worldX:x+dx*t,worldY:y+dy*t}};
    }
    if (!lock) break;
    const impact = {...lock,distance:length,lane:shot.hits.length};
    impacts.push(impact);
    if (shot.hits.length+1 >= shot.spec.limit) break;
    distance -= length;
    shot = {...shot, hits:[...shot.hits,impact], worldX:x+dx, worldY:y+dy, firstX:shot.firstX ?? x+dx};
    shot.leg = nextLeg(shot,receivers);
  }
  return {impacts,next:null};
}
