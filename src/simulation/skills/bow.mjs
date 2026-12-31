import {lineInterval} from './skill-timing.mjs';

// CMS079 bow skill data plus replaceable timing and targeting decisions.
// See docs/architecture/archer-research.md for the 062 and OpenMS differences.
export const RAIN = '3111004', STRAFE = '3111006', PULSE = '3121003', HURRICANE = '3121004';
// Skill/312.img/3121004/prepare/time. Independent of the 980 ms bitmap
// sequence and the firing interval. Checked against the source during export.
export const HURRICANE_PREPARE_MS = 960;
export const isBowAttack = id => id === RAIN || id === STRAFE || id === PULSE || id === HURRICANE;
export const bowSupported = movement => !!(movement?.grounded || movement?.medium === 'water' || movement?.locomotion === 'swim')
  && movement.mode !== 'climb' && !movement.ropeContact;

export function bowSpec(id, level, reach, melee, special) {
  const start = Math.min(65, -melee[0].lt[0]);
  const common = {weapon:'bow',start,y:-28,actions:['shoot1'],melee,range:level.range ?? reach,
    limit:level.mobCount ?? 1,count:level.bulletCount ?? 1,intervalMs:0};
  if (id === RAIN) {
    const {start:offset,interval,count,duration,fall,x,y} = special;
    return {...common,mode:'rain',start:level.lt[0],range:level.rb[0],top:level.lt[1],bottom:level.rb[1],
      melee:[],slots:count*Math.ceil(fall/interval),rain:{offset,interval,count,duration,fall,x,y,impactMs:400}};
  }
  if (id === PULSE) return {...common,mode:'pierce',top:-48,bottom:-7,slots:1};
  const single = {...common,mode:'single',top:-28,bottom:-28};
  if (id === STRAFE) return {...single,intervalMs:lineInterval(id),slots:8};
  if (id === HURRICANE) return {...single,periodMs:120,slots:8};
  throw new RangeError('Unknown bow attack '+id);
}

// Releasing ends the pose immediately. In-flight arrows remain owned by the queue.
export function advanceBowPose(cast,delta) {
  if (!cast?.channel) return false;
  cast.elapsedMs = Math.min(cast.body.durationMs-1,cast.elapsedMs+delta);
  return true;
}

// An original bow hit pushes towards a point, never by a fixed extra 440 px.
// The small deterministic spread must not consume either product's damage RNG.
export function pulsePush(originX, facing, targetX, serial, lane) {
  const d = facing==='left' ? -1 : 1;
  const jitter = (serial*13 + lane*7)%20 - 10;
  return d*Math.min(450,Math.max(0,440 + d*(originX-targetX+jitter)));
}

// Only the effect falls. Its sprites never acquire targets or generate hits.
export function rainShots(shots,row,age) {
  const {offset,interval,count,duration,fall,x,y} = row.rain;
  if (!Number.isFinite(row.range) || row.range <= 0) throw new RangeError('Invalid Arrow Rain range');
  const columns = count*Math.ceil(fall/interval);
  for (let at=offset,wave=0;at<=duration;at+=interval,wave++) {
    const t = age-at;
    if (t<0 || t>=fall) continue;
    for (let i=0;i<count;i++) {
      const n = wave*count+i;
      const jitter = ((n*37 + row.serial*13)%101-50)/100;
      const dx = (i+0.5+jitter)*2*row.range/count-row.range;
      const progress = t/fall;
      const worldX = Math.round(row.originX+dx + (row.facing==='left'?1:-1)*x*(1-progress));
      const worldY = Math.round(row.originY-250 + y*progress);
      if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) throw new RangeError('Invalid Arrow Rain position');
      shots.push({id:row.id,serial:row.serial,index:n%columns,emission:n,facing:row.facing,elapsedMs:t,worldX,worldY});
    }
  }
}
