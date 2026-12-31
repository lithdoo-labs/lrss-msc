// CMS079 ranks and animation metadata, with the product choices documented in
// docs/architecture/crossbow-research.md. No combat RNG or damage rolls here.
export const ERUPTION = '3211004', ICE_ARROW = '3211003', PIERCE = '3221001', PHOENIX = '3221005';
export const isCrossbowAttack = id => id === ERUPTION || id === ICE_ARROW || id === PIERCE;
export const MAX_CHARGE_MS = 2000;
export const chargeLimit = ms => Math.min(6, 1 + Math.floor(Math.max(0, ms) / 400));

export function crossbowSpec(id, level, reach, melee, special) {
  const start = Math.min(65, -melee[0].lt[0]);
  const common = {weapon:'crossBow', start, y:-28, actions:['shoot2'], melee, range:reach,
    limit:level.mobCount, count:1, intervalMs:0, slots:1};
  if (id === PIERCE) return {...common,mode:'pierce',top:-48,bottom:-7};
  const {start:offset,interval,count,duration,fall,x,y} = special;
  const spray = {offset,interval,count,duration,fall,x,y};
  if (id === ERUPTION) return {...common,mode:'eruption',start:level.lt[0],range:level.rb[0],
    top:level.lt[1],bottom:level.rb[1],melee:[],spray,slots:count*Math.ceil(fall/interval)*level.mobCount};
  if (id === ICE_ARROW) return {...common,mode:'ice',top:-28,bottom:-28,spray,
    splash:{lt:level.lt,rb:level.rb}};
  throw new RangeError('Unknown crossbow attack '+id);
}

// The hold reserves a skill slot. Locomotion advances separately until release.
// The loop keeps moving after the piercing capacity has reached its cap.
export function advanceCharge(cast,delta) {
  if (cast?.chargeMs === undefined) return false;
  cast.chargeAgeMs = (cast.chargeAgeMs ?? cast.chargeMs) + delta;
  cast.chargeMs = Math.min(MAX_CHARGE_MS,cast.chargeAgeMs);
  cast.elapsedMs = Math.min(cast.chargeMs,cast.body.durationMs-1);
  return true;
}

export function chargeFrames(cast,player) {
  if (cast?.chargeMs === undefined) return [];
  const age = cast.chargeAgeMs ?? cast.chargeMs;
  const preparing = age < 1200;
  return [{id:PIERCE,serial:cast.serial,index:0,facing:player.facing ?? cast.facing,phase:preparing?'prepare':'keydown',
    elapsedMs:preparing ? age : (age-1200)%480,worldX:player.worldX,worldY:player.worldY}];
}

// Only cosmetic particles use this spread. E owns one patch at its primary
// impact. Each Q lock owns an independent patch at the bottom of its body.
export function crossbowSpray(shots,row,ageMs) {
  const {offset,interval,count,duration,fall,x,y} = row.spray;
  const rising = row.id === ERUPTION;
  const columns = count*Math.ceil(fall/interval);
  for (const lock of row.locks) {
    if (!rising && lock.lane) break;
    const age = ageMs-lock.dueMs;
    if (age < offset || age >= duration+fall) continue;
    for (let at=offset,wave=0;at<=duration;at+=interval,wave++) {
      const t = age-at;
      if (t<0 || t>=fall) continue;
      for (let i=0;i<count;i++) {
        const n = wave*count+i;
        const jitter = ((n*37 + row.serial*13 + lock.lane*7)%101-50)/100;
        const dx = ((i+0.5+jitter)/count-0.5)*lock.span;
        const progress = t/fall;
        // E emits 4 waves of 5. At 820 ms between casts at most 6 waves
        // coexist, distributed over the three variants with ten slots each.
        const slot = ((row.sprayBase ?? 0) + n) % 30;
        const phase = rising ? 'ball' : 'special'+slot%3;
        const index = rising ? lock.lane*columns + n%columns : Math.floor(slot/3);
        shots.push({id:row.id,serial:row.serial,phase,index,emission:n,facing:row.facing,elapsedMs:t,
          worldX:Math.round(lock.x+dx+(row.facing==='left'?1:-1)*x*(1-progress)),
          worldY:Math.round(lock.baseY + (rising ? y*progress : -y*(1-progress)))});
      }
    }
  }
}

// Placed once per successful attack. Its world anchor remains fixed while
// the bird resumes following the player.
export function phoenixTiles(entity) {
  const tile = entity?.iceTile;
  if (!tile || entity.action==='die') return [];
  const elapsedMs = entity.attackAgeMs-tile.start;
  if (elapsedMs<0 || elapsedMs>=1440) return [];
  const frames = [];
  for (let index=0;index<=10;index++) {
    const part = index===0 ? 0 : index===10 ? 2 : 1;
    if (part!==1 && elapsedMs>=1080) continue;
    frames.push({id:PHOENIX,phase:'tile'+PHOENIX+'/'+part,index,serial:entity.serial,emission:entity.round,
      facing:'left',elapsedMs,
      worldX:Math.round(tile.x+20*(index-5)),worldY:Math.round(tile.y)});
  }
  return frames;
}
