import {quantizeImpactDelay} from './skill-timing.mjs';

// Only the active session owns consumable orbs. Zero is a valid active count.
// Source and product choices: docs/architecture/dawn-warrior-research.md.
export const DAWN = Object.freeze({
  strong:'11001002', group:'11001003', shout:'1111008', combo:'11111001', advanced:'11110005',
  panic:'11111002', blade:'11101004', brandish:'11111004', driver:'11111006',
});
export const dawnOff = Object.freeze({leftBumper:DAWN.group,rightBumper:DAWN.strong,east:DAWN.shout,north:DAWN.combo});
export const dawnOn = Object.freeze({leftBumper:DAWN.blade,rightBumper:DAWN.brandish,east:DAWN.driver,north:DAWN.panic});
export const dawnLimits = Object.freeze({[DAWN.strong]:1,[DAWN.group]:6,[DAWN.shout]:6,[DAWN.panic]:1,
  [DAWN.blade]:5,[DAWN.brandish]:3,[DAWN.driver]:8});
// Eight four-line hits can still be visible at the next Brandish.
export const DAWN_NUMBERS = 42;
export const DAWN_STUN_MS = 10000;
export const DAWN_MARKERS = dawnLimits[DAWN.shout] * Math.ceil(DAWN_STUN_MS / 1500);
// World Travel's base roll is in [0,200]. Preserve strict per-skill label limits.
export const dawnMaxDamage = Object.freeze({[DAWN.strong]:520,[DAWN.group]:260,[DAWN.shout]:60,
  [DAWN.panic]:2944,[DAWN.blade]:648,[DAWN.brandish]:828,[DAWN.driver]:270});
const boosted = [DAWN.blade,DAWN.brandish,DAWN.driver];
export const dawnLines = id => id===DAWN.driver ? 4 : id===DAWN.brandish ? 2 : 1;

// Full-rank estimates from the 062 dispatch and 079's own damage fields.
// Keep both progressions independent, especially above five orbs.
const normal = [100,140,145,150,155,160,164,168,172,176,180];
const finisher = [0,140,170,220,290,370,390,410,430,445,460];
export function dawnDamage(base,cast) {
  if (!base || !cast) return base;
  const factor = (cast.id === DAWN.panic ? finisher : normal)[cast.orbs];
  return Math.min(999999,Math.max(1,Math.floor(base * cast.damage * factor / 10000)));
}

// Indexed draws keep the two products and speculative retries in sync. Cosmetic
// variants do not consume another draw from the map's damage/control stream.
function sample(serial, salt, limit) {
  let x = Math.imul(serial ^ salt, 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return Math.floor(((x ^ (x >>> 16)) >>> 0) * limit / 4294967296);
}
export function dawnCast(skill, combo, serial) {
  const {id,variants,damage,atMs,action,area} = skill;
  if (Boolean(combo)!==(boosted.includes(id)||id===DAWN.panic) || (id===DAWN.panic && !combo.orbs)) return null;
  const variant = variants?.[sample(serial,0x5344,variants.length)];
  return {id,serial,comboSerial:combo?.serial ?? 0,orbs:combo?.orbs ?? 0,damage,atMs,action,area,...variant};
}
export function dawnHit(id, serial, target) {
  return sample(serial,target+0x4893,id===DAWN.group ? 3 : id===DAWN.strong || id===DAWN.panic ? 2 : 1);
}
export function dawnOffset(id,target,line) {
  if (id===DAWN.blade) return 0;
  return Math.min(280,70*target) + (id===DAWN.brandish ? 80+360*line : 120*line);
}
export function dawnDelay(id,target,line,timing) {
  return quantizeImpactDelay(dawnOffset(id,target,line),timing);
}
export function dawnHitAge(id,delay) {
  return (id===DAWN.driver ? 270 : 0)-delay;
}
export function dawnTrack(track,cast) {
  return (!track.finish || track.finish===cast?.orbs) && (!track.pose || track.pose===cast?.action);
}
export function openCombo(serial, spec) {
  return {serial,orbs:0,limit:spec.advanced.level.x,chance:spec.advanced.level.prop,last:serial};
}
export function releaseCombo(combo,cast,count) {
  if (!combo || cast.comboSerial!==combo.serial || cast.serial<=combo.last) return combo;
  if (cast.id===DAWN.panic) return null;
  if (!boosted.includes(cast.id) || !count) return combo;
  const add = sample(cast.serial,0x434f,100)<combo.chance ? 2 : 1;
  return {...combo,last:cast.serial,orbs:Math.min(combo.limit,combo.orbs+add)};
}

// The first target must be in the weapon sweep. Only then extend its far edge.
export function groupArea(area,range) {
  return {...area,lt:[-range,area.lt[1]]};
}

// Visual state alone owns entry and exit animation. No timer on Combo itself.
export function advanceOrbit(previous, combo, delta) {
  const count = combo?.orbs ?? 0;
  if (!count && !previous) return;
  const slots = [];
  for (let i=0;i<=10;i++) {
    const old = previous?.slots[i];
    const visible = i===0 ? count>0 : i<=count && count<i+5;
    const exit = 200+60*(i%6);
    if (!visible && (!old || old.fade+delta>=exit)) continue;
    // A slot keeps its identity until it leaves the orbit, including its fade.
    // The next gain can reuse the position, even within the same Hero Combo.
    slots[i] = {birthSerial:old?.birthSerial ?? combo?.last,
      age:visible && (!old || old.fade) ? 0 : Math.min(300,old.age+delta),
      fade:visible ? 0 : old.fade+delta, book:i===0 ? (count ? Number(count>5) : old.book) : Number(i>5)};
  }
  if (slots.length) return {phase:((previous?.phase ?? 0)+delta)%2000,slots};
}
export function orbitFrame(orbit,index,player) {
  const slot = orbit?.slots[index];
  if (!slot) return;
  const initial=(index-1)*Math.PI*2/5, angle=-orbit.phase*Math.PI/1000;
  const dx=index ? Math.trunc(40*Math.cos(initial)) : 0;
  const dy=index ? Math.trunc(40*Math.sin(initial)) : 0;
  const age = index ? slot.age/300 : 1;
  return {book:slot.book,frame:index ? Math.floor((index+1)/2) : 0,
    x:Math.round(player.worldX+dx*Math.cos(angle)-dy*Math.sin(angle)),
    y:Math.round(player.worldY-40+dx*Math.sin(angle)+dy*Math.cos(angle)),
    scale:3-2*age, opacity:Math.round((64+191*age)*(1-slot.fade/(200+60*(index%6))))};
}
