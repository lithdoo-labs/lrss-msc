import assert from 'node:assert/strict';

function requireAt(ok, path) {
  assert.ok(ok, 'Invalid monster input at '+path);
}
const uint = n => Number.isSafeInteger(n) && n >= 0;
const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const rect = r => point(r.lt) && point(r.rb) && r.lt.every((n,i) => n < r.rb[i]);

// Compatibility decisions belong to a specific template and frame. Keep the extract intact.
function admitTemplate(entry, catalog, levels, ids) {
  const {source, idle, allow={}} = entry;
  const {templateId:id, info, actions, attacks} = source;
  const check = (ok, path) => requireAt(ok, id+'/'+path);
  check(uint(info.maxHP) && info.maxHP > 0,'maxHP');
  for (const name of ['maxMP','hpRecovery','mpRecovery','pushed']) {
    if (name==='maxMP' || name in info) check(uint(info[name]),name);
  }
  if ('flySpeed' in info) check(Number.isFinite(info.flySpeed) && info.flySpeed > -100,'flySpeed');
  if ('speed' in info) check(Number.isFinite(info.speed),'speed');
  if ('noFlip' in info) check([0,1,false,true].includes(info.noFlip),'noFlip');
  check(['stand','fly'].includes(idle) && actions[idle]?.length,idle);
  check(actions.die1?.length,'die1');
  const admitted = structuredClone(source);
  const defaults = {};
  if (info.hpRecovery === undefined) defaults.hpRecovery = 0;
  if (idle === 'fly' && info.flySpeed === undefined) defaults.flySpeed = 0;
  admitted.info = {...defaults,...info,skills:info.skills ?? []};
  const checkFrames = (frames, name, body=false) => {
    check(Array.isArray(frames) && frames.length,name);
    for (const [i,f] of frames.entries()) {
      const path = name+'/'+i;
      if (f.delay == null && Object.hasOwn(allow.delays ?? {},path)) {
        defaults[path] = f.delay = allow.delays[path];
      }
      check(uint(f.delay) && f.delay > 0,path+'/delay');
      check(point(f.origin),path+'/origin');
      const image = catalog.get(f.key);
      check(image && image.width===f.width && image.height===f.height && uint(f.width) && f.width &&
        uint(f.height) && f.height,path+'/image');
      check(/^[a-f0-9]{64}$/.test(f.sha256) && f.sha256===image.sha256,path+'/sha256');
      if (!body) continue;
      check(rect(f) || (f.lt == null && f.rb == null && allow.empty?.includes(path)),path+'/rect');
      if (f.rect) check(f.rect.every(rect),path+'/rect');
      if (f.lt) check(point(f.head),path+'/head');
    }
  };
  const bindings = new Set();
  for (const binding of admitted.info.skills) {
    const key = binding.skill+'/'+binding.level, pose = 'skill'+binding.action;
    check(!bindings.has(key) && Object.hasOwn(levels,key),key);
    check(actions[pose]?.length && uint(binding.effectAfter),pose+'/'+key);
    bindings.add(key);
    const rule = levels[key];
    check(uint(rule.interval) && uint(rule.mpCon ?? 0),key+'/cost');
    for (const field of ['time','hp','prop','x','y']) {
      if (field in rule) check(uint(rule[field]),key+'/'+field);
    }
    if (rule.lt || rule.rb) check(rect(rule),key+'/range');
    check((rule.hp ?? 0)<=100 && (rule.prop ?? 0)<=100,key+'/percentage');
    if (binding.skill===126) check(rule.x>0 && rule.x<=100,key+'/x');
    if (binding.skill === 200) {
      const children = Object.keys(rule).filter(k=>/^\d+$/.test(k)).map(k=>String(rule[k]));
      check(children.length && children.every(child=>ids.has(child)),key+'/children');
    }
  }
  for (const [name,frames] of Object.entries(admitted.actions)) {
    check(/^(stand|fly|move|hit1|die1|regen|attack[1-9]\d*|skill[1-9]\d*)$/.test(name),name);
    if (name.startsWith('attack')) check(Object.hasOwn(attacks,name),name+'/attack');
    if (name.startsWith('skill')) check(admitted.info.skills.some(b=>'skill'+b.action===name),name+'/binding');
    checkFrames(frames,name,true);
  }
  for (const [name,a] of Object.entries(admitted.attacks)) {
    check(/^attack[1-9]\d*$/.test(name) && actions[name]?.length,name);
    check([0,1,2,3].includes(a.type) && uint(a.attackAfter),name+'/attackAfter');
    check(uint(a.conMP ?? 0) && uint(a.effectAfter ?? 0),name+'/cost');
    check(a.range && ([0,3].includes(a.type) ? rect(a.range) : Number.isFinite(a.range.r)),name+'/range');
    for (const kind of ['hit','effect','ball','areaWarning']) {
      if (kind in a) checkFrames(a[kind],name+'/'+kind);
    }
  }
  for (const [name,extra] of Object.entries(entry.additional ?? {})) {
    check(Object.hasOwn(attacks,name) && uint(extra.after),name+'/additional');
    if (extra.columns) {
      const {step,jitter,capacity} = extra.columns;
      check(rect(extra.columns) && uint(step) && step && uint(jitter) && jitter && jitter<=step &&
        uint(capacity) && capacity,name+'/columns');
    } else check(extra.points?.length && extra.points.every(p=>point([p.x,p.y])),name+'/points');
    check(extra.tracks?.length,name+'/tracks');
  }
  return {...entry,source:admitted,defaults};
}

export function admitRoster(entries,{catalog,levels={},first,reactor,sequence=[],parallel=false}) {
  const ids = new Set();
  for (const {source:{templateId:id}} of entries) {
    requireAt(/^\d+$/.test(id) && !ids.has(id),id+'/duplicate');
    ids.add(id);
  }
  if (sequence.length) {
    requireAt(sequence[0]===first && (!reactor || reactor.first===first),first+'/reactor');
    const visited = new Set();
    for (const [i,id] of sequence.entries()) {
      const source = entries.find(e=>e.source.templateId===id)?.source;
      requireAt(source && !visited.has(id) && source.info.revive === (parallel ? undefined : sequence[i+1]),id+'/revive');
      visited.add(id);
    }
  }
  return entries.map(entry=>admitTemplate(entry,catalog,levels,ids));
}
