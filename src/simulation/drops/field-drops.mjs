import {footholdYAtX} from '../movement/foothold-collision-plan.mjs';

// D1–D5 in docs/architecture/msc-drops-research.md. An appearance is not an amount.
export const DROP_ART = Object.freeze({
  '09000000': Object.freeze([80, 80, 80, 80]),
  '09000001': Object.freeze([80, 80, 80, 80]),
  '09000002': Object.freeze([200, 200, 200, 200]),
  '09000003': Object.freeze([4000, 120, 120, 120]),
});
const STEP = 30;
const sample = ms => Math.floor(ms / STEP) * STEP;
const pixel = value => Math.trunc(value + (value < 0 ? -0.499999999 : 0.5));
const point = ({x,y}) => {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError('invalid drop point');
  return {x: Math.trunc(x), y: Math.trunc(y)};
};

export function dropLanding(segments, source, index = 0) {
  const x = source.x + (index % 2 ? 1 : -1) * Math.ceil(index / 2) * 25;
  let best;
  for (const segment of segments) {
    if (segment.x2 <= segment.x1) continue;
    const y = footholdYAtX(segment, x);
    if (y !== null && y >= source.y - 85 && (!best || y < best.y)) {
      best = {x, y, layer:segment.layer, platform:segment.platform, footholdId:segment.id};
    }
  }
  return best;
}

export function createDropField() {
  return {timeMs:0, serial:0, items:[], lastSoundMs:null};
}

// One call is one batch. Separate calls at the same point do not inherit a fan-out index.
// A supplied ground is authoritative, including the drawing layer and platform.
export function spawnDrops(field, segments, {source, items, intervalMs = 0}) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 0) throw new TypeError('invalid drop interval');
  const from = point(source);
  let first, serial = field.serial;
  const added = [];
  for (const [index, spec] of items.entries()) {
    const {art, owner = 'local', delayMs = 0, ownershipType = 0, mode = 1} = spec;
    if (!Object.hasOwn(DROP_ART, art) || !Number.isSafeInteger(delayMs) || delayMs < 0 ||
        ![1,2,3].includes(mode)) throw new TypeError('invalid drop description');
    const ground = spec.ground ?? dropLanding(segments, from, index) ?? first;
    if (!ground) return field;
    first ??= ground;
    const {layer, platform, footholdId} = ground;
    if (![layer, platform].every(Number.isSafeInteger)) throw new TypeError('invalid drop support');
    const {x, y} = point(ground);
    const h = art === '09000000' || art === '09000001' ? 12 : 15;
    const scale = ownershipType === 3 ? 1.8 : 1;
    const rise = from.y - y;
    if (mode !== 2 && rise > 100 * scale) throw new RangeError('unreachable drop support');
    const duration = mode === 2 ? 0 : rise <= 0 ? 1000 * scale :
      Math.min(1000 * scale, 500 * scale + STEP * (1 + Math.trunc(Math.sqrt(2.5 * (100 * scale - rise)))));
    // Align the first launch to the motion clock, then keep the batch's exact spacing.
    const appear = mode === 2 ? field.timeMs : sample(field.timeMs + delayMs) + STEP + index * intervalMs;
    const end = appear + Math.ceil(duration / STEP) * STEP;
    const speed = 400 * scale;
    const land = end + (mode !== 2 && rise < 0 ? STEP * Math.ceil((-rise - 0.5) * 1000 / (speed * STEP)) : 0);
    added.push({id:++serial, art, owner, mode, from, ground:{x,y,layer,platform,footholdId},
      center:{x,y:y-h}, h, speed, duration, appear, end, land, expires:field.timeMs+180000,
      picked:null, state:mode === 2 ? 'grounded' : 'waiting'});
  }
  return added.length ? {...field,serial,items:field.items.concat(added)} : field;
}

// Only scene authors or a gameplay producer supply batches. Ordinary deaths do not.
export function enterDropField(plan, mapId, segments) {
  let field = createDropField();
  for (const batch of plan?.batches ?? []) {
    if (String(batch.mapId) === String(mapId)) field = spawnDrops(field, segments, batch);
  }
  return field;
}

export function pickupCandidate(field, player, owner = 'local') {
  return field.items.find(item => {
    if (item.owner !== owner || item.state !== 'grounded' || item.mode === 3) return false;
    const dx = item.center.x - player.worldX, dy = item.center.y - player.worldY;
    return dx >= -25 && dx < 25 && dy >= -50 && dy < 10;
  });
}

// Pure tick. The host commits the next field and emits its events only after publication.
export function stepDrops(field, ms, {player, pickup = false, owner = 'local'} = {}) {
  if (!Number.isSafeInteger(ms) || ms < 0) throw new TypeError('invalid drop time');
  const timeMs = field.timeMs + ms;
  const events = [], items = [];
  let lastSoundMs = field.lastSoundMs;
  let lastBlastMs = field.lastBlastMs;
  const arrivals = [];
  for (const item of field.items) {
    if (item.state === 'reserved' || item.state === 'exploding') {
      if (timeMs <= item.explodeAt) items.push(item);
      else if (item.state === 'reserved') {
        if (lastBlastMs === undefined || timeMs-lastBlastMs >= 90) {
          lastBlastMs = timeMs;
          events.push({clip:'hit4211006',id:item.id,atMs:timeMs});
        }
        items.push({...item,state:'exploding',started:timeMs});
      } else if (timeMs-item.started < 510) items.push(item);
      continue;
    }
    if (item.picked !== null) {
      if (player && timeMs - item.picked < 700) items.push(item);
      continue;
    }
    if (item.state === 'waiting' && item.appear <= timeMs && item.mode === 1 && item.appear < item.expires)
      arrivals.push(item);
    if (timeMs >= item.expires || (item.mode === 3 && (timeMs >= item.land || timeMs - item.appear >= 3000))) continue;
    const state = timeMs < item.appear ? 'waiting' : timeMs < item.end ? 'launching' :
      timeMs < item.land ? 'falling' : 'grounded';
    items.push(state === item.state ? item : {...item,state});
  }
  for (const item of arrivals.sort((a,b) => a.appear - b.appear)) {
    if (lastSoundMs !== null && item.appear - lastSoundMs <= 300) continue;
    lastSoundMs = item.appear;
    events.push({clip:'DropItem',id:item.id,atMs:lastSoundMs,worldX:item.from.x,worldY:item.from.y});
  }
  const next = {...field,timeMs,items,lastSoundMs,...(lastBlastMs !== undefined && {lastBlastMs})};
  const target = pickup && player && pickupCandidate(next, player, owner);
  if (target) {
    items[items.indexOf(target)] = {...target, state:'collecting', picked:timeMs};
    events.push({clip:'PickUpItem',id:target.id,atMs:timeMs,art:target.art});
  }
  return {field:next, events};
}

// Keep the sampled motion, looping art and 700 ms homing clocks independent.
export function dropPose(item, timeMs, player) {
  if (item.state === 'waiting') return null;
  const {from,ground,center,h} = item;
  const age = timeMs - item.appear, u = sample(age);
  let x = center.x, y = center.y, alpha = 255;
  if (item.state === 'collecting') {
    const t = timeMs - item.picked;
    if (!player || t >= 700) return null;
    const lerp = (a,b) => Math.trunc(((700-t)*a + t*b)/700);
    x = lerp(x, Math.trunc(player.worldX));
    y = lerp(y, Math.trunc(player.worldY) - Math.trunc(player.height/2)) -
      40 + Math.trunc((t-350)**2 * 160/490000);
    if (t > 420) alpha += Math.trunc((420-t)*192/280);
  } else if (item.state === 'exploding') {
    const ms = timeMs-item.started;
    const frame = ms < 150 ? 0 : Math.floor((ms-150)/120)+1;
    const elapsed = frame ? (ms-150)%120 : ms;
    return {x,y,frame,elapsed,alpha:frame===3 ? Math.trunc(255*(120-elapsed)/120) : 255};
  } else if (item.state === 'grounded' || item.state === 'reserved') {
    y = Math.trunc(y + 3 * Math.sin(Math.floor((timeMs-item.land)/STEP) * 0.0942477));
  } else {
    const t = Math.min(u, item.end-item.appear) / 1000;
    if (item.state === 'launching') {
      const late = u <= 500 ? 0 : Math.min(1,(u-500)/(item.duration-500));
      x = pixel(from.x + (ground.x-from.x) * (Math.min(1,u/500)+late)/2);
    }
    const fall = sample(timeMs-item.end);
    y = pixel(fall > 0 ? from.y + item.speed*fall/1000 : from.y - item.speed*t + 400*t*t) - h;
    if (item.mode === 3) alpha = Math.max(0, Math.trunc(255*(1000-u)/1000));
  }
  const delays = DROP_ART[item.art];
  let elapsed = age % delays.reduce((a,b) => a+b), frame = 0;
  while (elapsed >= delays[frame]) elapsed -= delays[frame++];
  return {x,y,alpha,frame,elapsed};
}
