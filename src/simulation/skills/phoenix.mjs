import {projectileAim} from './ray.mjs';

const boxes = t => t.hitBoxes ?? [t.body];
const eligible = (t,id) => t.active!==false && t.alive!==false && !t.invincible && !t.fault &&
  (!t.allowedSkills?.length || t.allowedSkills.includes(id)) && boxes(t).some(Boolean);
const touches = (t,x,y,lt,rb) => boxes(t).some(b=>b && b.right>x+lt[0] && b.left<x+rb[0] &&
  b.bottom>y+lt[1] && b.top<y+rb[1]);
const lock = (t,lane) => ({key:t.key, ...(t.spawnedAt!==undefined && {spawnedAt:t.spawnedAt}),lane});

// 062 005D5C94 takes at most ten candidates around the owner, then tests
// just the nearest one from the bird. An occluded primary gets no substitute.
export function phoenixAttack(entity,spec,player,receivers) {
  const {worldX:x,worldY:y} = player;
  let nearest, best=Infinity;
  const seen = new Set();
  for (const target of receivers) {
    if (!eligible(target,entity.id) || seen.has(target.key) ||
        !touches(target,x,y,[-300,-100],[300,100])) continue;
    seen.add(target.key);
    const b = boxes(target)[0];
    const dx = (target.worldX ?? (b.left+b.right)/2)-x;
    const dy = (target.worldY ?? b.bottom)-y;
    const d = dx*dx + dy*dy;
    if (d<best) { best=d; nearest=target; }
    if (seen.size===10) break;
  }
  if (!nearest) return null;
  // Keep the aim relative to the flight path's footline. The full hover
  // height is already applied to the visual origin in player-summon.
  const {sp,r,lt,rb} = spec.range;
  const sight = {start:Math.abs(sp[1]),top:sp[1]+spec.flight.height,range:r};
  for (const facing of ['left','right']) {
    const aim = projectileAim(sight,entity,facing,boxes(nearest));
    if (!aim) continue;
    const {point,box} = aim;
    const targets = [lock(nearest,0)];
    for (const target of receivers) {
      if (targets.length>=spec.mobCount) break;
      if (eligible(target,entity.id) && !targets.some(t=>t.key===target.key) &&
          touches(target,point.x,point.y,lt,rb)) targets.push(lock(target,targets.length));
    }
    return {facing,targets,focus:{x:point.x,y:box.bottom}};
  }
  return null;
}

export function phoenixImpact(entity,spec,receivers) {
  const live = t => receivers.some(r=>t.key===r.key && t.spawnedAt===r.spawnedAt && eligible(r,entity.id));
  if (!live(entity.targets[0])) return {entity:{...entity,targets:[]}};
  const targets = entity.targets.filter(live);
  const {id,serial,round,facing,worldX,worldY,focus} = entity;
  return {entity:{...entity,iceTile:{...focus,start:spec.attackAfter+200}},
    strike:{id,serial,round,facing,origin:{worldX,worldY},targets}};
}
