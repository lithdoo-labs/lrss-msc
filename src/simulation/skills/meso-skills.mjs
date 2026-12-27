import {DROP_ART,dropLanding,spawnDrops} from '../drops/field-drops.mjs';

export const PICKPOCKET = '4211003';
export const MESO_BOMB = '4211006';
const art = Object.keys(DROP_ART);

// Separate replayable streams for chance, appearance, scatter and blast variant. Draw on a
// private copy so neither cosmetic changes nor a publication retry affect combat.
function roll(draft, name, limit, seed) {
  let x = draft[name] ?? (seed || 1);
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  draft[name] = x >>> 0;
  return draft[name] % limit;
}

// One settled target. The original positive lines survive HP clipping and
// lethal hits. Only successful drops advance this target's launch sequence.
export function pickpocket(field,segments,skill,damage,source,prop,seed) {
  if (!prop || (skill !== '4211002' && skill !== '4201005')) return field;
  const next = {...field}, items = [];
  const from = {x:Math.trunc(source.x),y:Math.trunc(source.y)};
  for (const amount of damage) {
    if (amount <= 0 || roll(next,'chanceSeed',100,seed) >= prop) continue;
    const item = art[roll(next,'artSeed',art.length,seed ^ 0x85ebca6b)];
    const offset = roll(next,'scatterSeed',100,Math.imul(seed,0x9e3779b1)) - 50;
    const ground = dropLanding(segments,{x:from.x+offset,y:from.y}) ?? dropLanding(segments,from);
    if (ground) items.push({art:item,ground});
  }
  return items.length ? spawnDrops(next,segments,{source:from,items,intervalMs:100}) : next;
}

// S4–S5. Only the pressed direction and saved centers matter. Items remain
// visible until their removal deadline, but stop being pickup candidates now.
export function armBomb(field,player,facing,startedAt=field.timeMs,owner='local') {
  const left = player.worldX - (facing === 'left' ? 300 : 0);
  const top = player.worldY - 120;
  const next = {...field}, centers = [];
  next.items = field.items.map(item=>{
    if (centers.length===20 || item.state!=='grounded' || item.owner!==owner ||
        item.mode===3 || !Object.hasOwn(DROP_ART,item.art)) return item;
    const {x,y} = item.center;
    if (x<left || x>=left+300 || y<top || y>=top+170) return item;
    centers.push(item.center);
    return {...item,state:'reserved',explodeAt:startedAt+655,
      variant:roll(next,'blastSeed',9,startedAt ^ field.serial ^ 0x91375345)};
  });
  return centers.length ? {field:next,centers} : null;
}

// S6. Contact with position 16–20 can use a target slot even when no earlier
// position contributed. Store the masks at admission, never reselect on impact.
export function bombTargets(centers, receivers) {
  const locks = [];
  for (const target of receivers) {
    if (target.active===false || target.alive===false || target.invincible || target.fault ||
        (target.allowedSkills?.length && !target.allowedSkills.includes(MESO_BOMB))) continue;
    const boxes = target.hitBoxes ?? [target.body];
    let mask = 0, count = 0;
    for (let i=0; i<centers.length && count<15; i++) {
      const {x,y} = centers[i];
      if (!boxes.some(b=>b.left<x+50 && b.right>x-50 && b.top<y+50 && b.bottom>y-50)) continue;
      mask |= 1<<i;
      count++;
    }
    if (mask) locks.push({key:target.key,spawnedAt:target.spawnedAt,mask});
    if (locks.length===6) break;
  }
  return locks;
}

export function bombDamage(mask, evaluate) {
  const damage = [];
  for (let i=0; i<15; i++) if (mask & (1<<i)) damage.push(evaluate(i));
  return damage;
}

export function bombRows(damage) {
  const rows = [];
  damage.forEach((amount,i)=>{ rows[i%5] = (rows[i%5] ?? 0) + amount; });
  return rows;
}
