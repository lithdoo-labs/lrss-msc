import assert from 'node:assert/strict';
import {admitRoster} from './admit-roster.mjs';
import {mobWorldOrderKey} from '../../../src/content/map/world-order.mjs';
import {footholdYAtX} from '../../../src/simulation/movement/foothold-collision-plan.mjs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {sourceRoot, sha256} from './content.mjs';
import {validateMobData} from '../../../src/presentation/components/ms-mob/src/validate.mjs';
import {validateEffectData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {resourceEntry} from './skill-content.mjs';
import {BALROG_COUNTS} from '../systems/game-settings/encounters.mjs';
import {layoutDamageGlyphs} from '../../../src/presentation/components/ms-skill-visual/src/damage-number-layout.mjs';
import {buildDamageGlyphPlan} from '../../world-travel/systems/adventure-map/presentation/combat/damage-glyph-plan.mjs';

function image(frame) {
  const {width, height, key, sha256: hash} = frame;
  return {width, height, resource: {namespace: 'resource.Mob', key, contentVersion: 'sha256:' + hash}};
}

export function effect(key, frames, loop = false) {
  return {key, tag: 'ms-effect', children: [], attrs: {
    'world-x': '0', 'world-y': '0', 'frame-index': '0', 'elapsed-ms': '0', facing: 'left', opacity: '255', visible: 'false'
  }, data: {clip: {sourceFacing: 'left', playback: {mode: loop ? 'loop' : 'hold'}, frames}}};
}

// The ship's two three-frame clips use the 0042ea8d canvas default.
// Retain the raw delay (including absence) in the attack metadata.
export function ordinaryEffectFrames(templateId, action, kind, frames) {
  const ship=templateId==='8150000' && action==='attack1' && (kind==='ball' || kind==='hit');
  return frames.map(({delay,...frame})=>({...frame,durationMs:delay ?? (ship ? 120 : 100)}));
}

export async function addShipBoss(field, placement, source, ship, root, damage) {
  const {mapId, templateId, x, y, count, spawnMs} = placement;
  assert.equal(mapId, '200090010');
  assert.equal(field.mapId, mapId);
  assert.equal(templateId, source.templateId);
  assert.ok(BALROG_COUNTS.includes(count), 'unsupported default Balrog count');
  assert.ok(spawnMs > ship.tMove * 1000);
  // Boats.js uses spawnMonsterOnGroundBelow. Resolve the authored point on the actual 079 deck.
  const [floor] = field.footholdCollisionPlan.segments.filter(s => s.x1 < s.x2)
    .map(segment => ({segment, y: footholdYAtX(segment, x)}))
    .filter(f => f.y !== null && f.y >= y - 1).sort((a, b) => a.y - b.y);
  assert.ok(floor, 'no deck below invasion point');
  const resources = [];
  const include = resourceLoader(resources);
  const sprite = await include('resource.Effect', 'ship/ossyria/97', resolve(root, 'enemy.png'));
  const backdropKey = 'invasion:enemy';
  const enemy = effect(backdropKey, [{width: ship.width, height: ship.height, origin: ship.origin,
    durationMs: ship.tMove * 1000, resource: sprite}]);
  enemy.attrs.opacity = '0';
  field.root.children.push(enemy);
  const capacity = Math.max(...BALROG_COUNTS);
  const spawns = Array.from({length: capacity}, () => ({
    templateId, x, y: Math.round(floor.y), depthAnchor: floor.segment,
  }));
  await addEncounter(field, {kind: 'ship-invasion', count, spawnMs, ship, backdropKey},
    [{source, root, idle: 'fly'}], spawns, damage, resources);
  field.sourceSha256 = sha256(JSON.stringify([field.sourceSha256, placement, capacity, source.archives, ship, sprite, damage]));
  return {resources};
}

function resourceLoader(resources) {
  return async function include(namespace, key, path, mime = 'image/png') {
    const bytes = await readFile(path);
    resources.push(resourceEntry(namespace, key, mime, bytes));
    return {namespace, key, contentVersion: 'sha256:' + sha256(bytes)};
  };
}

async function compileTemplate({source, root, idle}, include, soundBank) {
  const {templateId} = source;
  assert.ok(['stand', 'fly'].includes(idle) && source.actions[idle], 'missing idle action');
  assert.ok(source.actions.die1, 'missing death action');
  const sounds = {};
  for (const [name, metadata] of Object.entries(source.audio)) {
    const identity = name + ':' + metadata.sha256;
    const ref = soundBank.get(identity) ?? await include('resource.Sound',
      'mob/' + templateId + '/' + name, resolve(root, name + '.mp3'), 'audio/mpeg');
    soundBank.set(identity, ref);
    assert.equal(ref.contentVersion, 'sha256:' + metadata.sha256);
    sounds[name] = ref;
  }
  const actions = {}, geometry = {}, auxiliaryResources = [], attacks = {}, warnings = {};
  for (const [name, frames] of Object.entries(source.actions)) {
    const mode = ['move', 'fly', 'stand'].includes(name) ? 'loop' : 'once';
    actions[name] = {sourceFacing: 'left', playback: {mode},
      frames: frames.map(f => ({...image(f), origin: f.origin, durationMs: f.delay}))};
    geometry[name] = frames.map(({lt, rb, rect, head}) => ({lt, rb, rect, head}));
  }
  for (const [name, attack] of Object.entries(source.attacks)) {
    const {areaWarning, ...definition} = attack;
    attacks[name] = definition;
    if (attack.type === 3) {
      assert.ok(areaWarning?.length && attack.ground?.length >= attack.range.attackCount, 'missing area data');
      definition.warningMs = areaWarning.reduce((ms, frame) => ms + frame.delay, 0);
      warnings[name] = areaWarning.map(f => ({
        width: f.width, height: f.height, origin: f.origin, durationMs: f.delay,
        resource: {namespace: 'resource.Effect', key: f.key, contentVersion: 'sha256:' + f.sha256},
      }));
    }
    for (const kind of ['ball', 'effect', 'hit']) {
      if (!attack[kind]) continue;
      attacks[name][kind] = attack[kind].map(f => {
        const {resource, width, height} = image(f);
        if (!auxiliaryResources.some(r => r.key === resource.key)) {
          auxiliaryResources.push({...resource, width, height});
        }
        return {resource, width, height, origin: f.origin, delay: f.delay};
      });
    }
  }
  // Keep graphics on the display node. Simulation looks up the matching template by id.
  for (const [name, attack] of Object.entries(attacks)) {
    assert.ok(actions[name] && [0, 1, 2, 3].includes(attack.type), 'unsupported ordinary attack ' + name);
  }
  const poses = {};
  for (const key of Object.keys(actions)) {
    if (key !== 'regen' && !key.startsWith('skill')) continue;
    const frames = actions[key].frames.map(f => ({...f, resource: {...f.resource, namespace: 'resource.Effect'}}));
    poses[key] = {...actions[key], playback: {mode: 'hold'}, frames};
    delete actions[key];
  }
  const poseTiming = Object.fromEntries(Object.entries(poses).map(([name, pose]) =>
    [name, {playback: pose.playback, frames: pose.frames.map(({durationMs}) => ({durationMs}))}]));
  const end = source.actions.die1.at(-1);
  const fadeDeath = end.a0 === 255 && end.a1 === 0;
  return {definition: {idle, sounds, info: source.info, geometry, attacks, poseTiming, fadeDeath}, poses, actions, auxiliaryResources, warnings};
}

// One compiled template can back many stable slots. Effects belong to each slot. Damage numbers share a scene-wide pool.
export async function addEncounter(field, event, inputs, spawns, damage, resources = [], admission) {
  if (event.kind === 'sequence') {
    assert.ok(admission && event.sequence?.length, 'sequence requires a source catalog and successors');
    assert.ok(Number.isSafeInteger(event.spawnMs) && event.spawnMs >= 0, 'invalid activation time');
    const goals = spawns.filter(s=>s.capabilities?.goal);
    assert.deepEqual(goals.map(s=>s.templateId),event.sequence,'invalid goal roster');
    assert.deepEqual(goals.map(s=>s.capabilities.initial),goals.map((_,i)=>event.parallel || i===0),'invalid initial goal');
  }
  if (admission) inputs = admitRoster(inputs,{...admission,parallel:event.parallel,sequence:event.sequence ?? admission.sequence});
  assert.ok(!field.boss && spawns.length, 'expected a single populated encounter');
  assert.ok(Number.isSafeInteger(damage.min) && Number.isSafeInteger(damage.max) &&
    damage.min > 0 && damage.max >= damage.min && damage.max <= 999999);
  const include = resourceLoader(resources);
  const input = resolve(sourceRoot, 'content/[FSDB]adventure');
  async function damageCatalog(file, family) {
    const rows = (await readFile(resolve(input, '[group]effect.DamageGlyph', file + '.jsonl'), 'utf8'))
      .trim().split(/\r?\n/).map(JSON.parse);
    const versions = new Map();
    for (const row of rows) {
      assert.match(row.resource, /^basic\/No(Red|Violet)[01]\/([0-9]|Miss)$/);
      const ref = await include('resource.Effect', row.resource, resolve(input, '[resource]Effect', row.resource + '.png'));
      versions.set(row.resource, ref.contentVersion);
    }
    return buildDamageGlyphPlan(rows, key => versions.get(key), family);
  }
  const templates = {}, art = new Map(), soundBank = new Map(), onDemand = {};
  for (const entry of inputs) {
    const id = entry.source.templateId;
    assert.ok(/^\d+$/.test(id) && !art.has(id), 'invalid or duplicate monster template');
    const {definition, ...display} = await compileTemplate(entry, include, soundBank);
    if (entry.defaults) definition.defaults = entry.defaults;
    // Compile each template once. Display slots only refer to these immutable groups.
    const core = event.kind==='altar' && spawns.some(s=>s.templateId===id && s.part==='core');
    // Preserve the altar's original serialized order, independently of cast selection.
    const deferred = entry.onDemand ?? (core ? [...Object.keys(display.poses).filter(name=>name!=='regen'),
      ...Object.keys(definition.attacks)] : []);
    const resident = {...display.actions};
    const effects = {};
    const excluded = new Set();
    for (const name of deferred) {
      const pose = display.poses[name];
      const body = pose ?? display.actions[name];
      assert.ok(body && (pose || definition.attacks[name]),id+' missing deferred '+name);
      const group = {body};
      if (!pose) {
        delete resident[name];
        const {effect:frames,...rest} = definition.attacks[name];
        if (frames) {
          effects[name] = frames;
          for (const frame of frames) excluded.add(frame.resource.key);
          group.effect = effect('',ordinaryEffectFrames(id,name,'effect',frames)).data.clip;
          validateEffectData({clip:group.effect});
          definition.attacks[name] = rest;
        }
      }
      (onDemand[id] ??= {})[name] = group;
    }
    templates[id] = definition;
    art.set(id,{...display,actions:resident,effects,
      auxiliaryResources:core ? [] : display.auxiliaryResources.filter(r=>!excluded.has(r.key))});
  }
  const slots = [];
  for (const [index, {templateId, x, y, depthAnchor, part}] of spawns.entries()) {
    assert.ok(art.has(templateId), 'unknown monster template ' + templateId);
    const {idle, attacks, info} = templates[templateId];
    const directional = spawns[index].capabilities ? !info.noFlip :
      event.kind === 'altar' ? !info.noFlip : idle === 'fly';
    const {actions, auxiliaryResources, warnings, poses, effects:deferredEffects} = art.get(templateId);
    const deferred = onDemand[templateId];
    const key = spawns[index].orderKey?.stableOwnerId ?? 'boss:' + templateId + ':' + index;
    const bodyKey = key + ':body';
    const orderKey = spawns[index].orderKey ?? mobWorldOrderKey({placementId: key, sourceOrder: index, depthAnchor});
    const presentation = {sceneEpoch: field.sceneEpoch, bodyKey};
    const effects = {};
    for (const [name,group] of Object.entries(deferred ?? {})) {
      if (!poses[name]) validateMobData({presentation,mirroring:directional?'directional':'fixed',
        actions:{[name]:group.body},auxiliaryResources:[]});
    }
    // A skill pose replaces the ordinary actor at its own depth. Keep large core poses
    // on the same single-cast lease as the attack clips, outside the resident Mob atlas.
    for (const [name, pose] of Object.entries(poses)) {
      const id = name + ':pose';
      effects[id] = key + ':' + id;
      validateEffectData({clip: pose});
      // All nine opening poses start on the same tick. Prepare them with the scene.
      const deferPose = !!deferred?.[name];
      field.root.children.push(effect(effects[id], deferPose ? pose.frames.slice(0, 1) : pose.frames));
    }
    for (const [name, attack] of Object.entries(attacks)) {
      if (warnings[name]) {
        // The six tracks use the same immutable frames, with one position per selected zone.
        for (let i = 0; i < attack.range.attackCount; i++) {
          const id = name + ':warning:' + i;
          effects[id] = key + ':' + id;
          field.root.children.push(effect(effects[id], warnings[name]));
        }
      }
      for (const kind of ['ball', 'effect', 'hit']) {
        const frames = attack[kind] ?? (kind === 'effect' && deferredEffects[name]);
        if (!frames) continue;
        const id = name + ':' + kind;
        effects[id] = key + ':' + id;
        const node = effect(effects[id],ordinaryEffectFrames(templateId,name,kind,frames),kind === 'ball');
        if (deferred?.[name] && kind === 'effect') {
          node.data.clip = {...node.data.clip,frames:node.data.clip.frames.slice(0,1)};
        }
        field.root.children.push(node);
      }
    }
    const {capabilities,pool} = spawns[index];
    if (capabilities) {
      assert.ok(['fixed','ground','fly'].includes(capabilities.motion),templateId+' invalid motion');
      if (capabilities.explosion) {
        const {delayMs,range,threshold,proximity,hitSound} = capabilities.explosion;
        if (hitSound !== undefined) assert.match(hitSound,/^CharDam[1-9]\d*$/,templateId+' invalid area cue');
        assert.ok(!capabilities.control && Number.isSafeInteger(delayMs) && delayMs>0 &&
          Number.isSafeInteger(threshold) && threshold>0 && range.lt.length===2 && range.rb.length===2 &&
          range.lt.every((v,i)=>Number.isFinite(v) && Number.isFinite(range.rb[i]) && v<range.rb[i]) &&
          (!proximity || [proximity.x,proximity.y].every(v=>Number.isFinite(v) && v>=0)),
          templateId+' invalid explosion');
      }
      if (capabilities.hpDivisor !== undefined) assert.ok(Number.isSafeInteger(capabilities.hpDivisor) &&
        capabilities.hpDivisor > 0,templateId+' invalid HP divisor');
      const scale = capabilities.recoveryScale;
      if (scale !== undefined) assert.ok(Array.isArray(scale) && scale.length === 2 &&
        scale.every(Number.isSafeInteger) && scale[0] > 0 && scale[0] <= scale[1],templateId+' invalid recovery scale');
      if (capabilities.motion === 'ground') assert.ok(Number.isFinite(capabilities.speed) && capabilities.speed > 0,
        templateId+' invalid ground speed');
      for (const flag of ['goal','initial','damage','contact','cast','control']) {
        assert.equal(typeof capabilities[flag],'boolean',templateId+' capability '+flag);
      }
    }
    slots.push({key, bodyKey, orderKey, effects, templateId, x, y, ...(part && {part}),
      ...(capabilities && {capabilities,depthAnchor:{layer:depthAnchor.layer,platform:depthAnchor.platform},pool})});
    field.root.children.push({key, tag: 'ms-world-item',
      attrs: {'world-x': String(x), 'world-y': String(y), visible: 'false'},
      data: {actorVisualId: key, anchor: 'origin', presentation},
      children: [{key: bodyKey, tag: 'ms-mob', children: [],
        attrs: {action: idle, facing: 'left', 'frame-index': '0', 'elapsed-ms': '0'},
        data: {presentation, mirroring: directional ? 'directional' : 'fixed', actions, auxiliaryResources}}]});
  }
  const glyphs = await damageCatalog('outgoing.red', 'NoRed');
  const incomingGlyphs = await damageCatalog('incoming.violet', 'NoViolet');
  const {flySpeed, flyForce} = JSON.parse(await readFile(resolve(input, '[struct]physics.Default/physics.default.json')));
  function addNumber(key, catalog) {
    field.root.children.push({key, tag: 'ms-damage-number', children: [],
      attrs: {'world-x': '0', 'world-y': '0', 'elapsed-ms': '0', visible: 'false'},
      data: layoutDamageGlyphs({kind: 'miss', amount: 0, jitter: [], sceneEpoch: field.sceneEpoch, eventId: key}, catalog)});
    return key;
  }
  const linesPerSlot = 3;
  // Default pool. The encounter adapter expands only the Chief Bandit pool.
  const numbers = Array.from({length: Math.min(7, slots.length * linesPerSlot)}, (_, i) => addNumber('damage:' + i, glyphs));
  // Protection outlasts the number, so one independent incoming slot is sufficient.
  const incomingKey = addNumber('damage:player', incomingGlyphs);
  field.boss = {event, flySpeed, flyForce, templates, slots, damage, glyphs, numbers, linesPerSlot, incomingGlyphs, incomingKey};
  if (Object.keys(onDemand).length) field.boss.onDemand = onDemand;
  function addTrack(tag,frames,loop=false) {
    assert.ok(frames?.length,tag+' missing visual');
    for (const [index,frame] of frames.entries()) {
      const recorded=admission.catalog.get(frame.key);
      assert.ok(recorded && frame.width===recorded.width && frame.height===recorded.height &&
        frame.sha256===recorded.sha256 && /^[a-f0-9]{64}$/.test(frame.sha256),
        tag+'/'+index+' unknown or mismatched image '+frame.key);
      assert.ok(Number.isSafeInteger(frame.delay) && frame.delay>0,tag+'/'+index+' invalid delay');
    }
    const key = 'encounter:visual:'+tag;
    const node = effect(key,frames.map(f=>({...image(f),origin:f.origin,durationMs:f.delay,
      resource:{...image(f).resource,namespace:'resource.Effect'}})),loop);
    validateEffectData(node.data);
    (field.boss.tracks ??= {})[tag]=key;
    field.root.children.push(node);
  }
  for (const [i,slot] of slots.entries()) {
    const marker = slot.capabilities?.explosion?.marker;
    if (marker) addTrack('area:'+i,marker,true);
    const entry = inputs.find(input=>input.source.templateId===slot.templateId);
    for (const [name,extra] of Object.entries(entry?.additional ?? {})) {
      const lanes = extra.columns?.capacity ?? extra.points.length;
      assert.ok(templates[slot.templateId].attacks[name] && extra.tracks.length && lanes);
      // Aliased WZ tracks share the clip, never a placement lane or a random draw.
      const signatures = extra.tracks.map(frames=>JSON.stringify(frames));
      const variants = signatures.map(key=>signatures.indexOf(key));
      const durations=extra.tracks.map((frames,variant)=>{
        if (variants[variant]!==variant) return frames.reduce((sum,f)=>sum+f.delay,0);
        for (let lane=0;lane<lanes;lane++) addTrack([i,name,variant,lane].join(':'),frames);
        return frames.reduce((sum,f)=>sum+f.delay,0);
      });
      (templates[slot.templateId].additional ??= {})[name]={durations,after:extra.after,
        ...(variants.some((n,i)=>n!==i) && {variants}),
        ...(extra.columns ? {columns:extra.columns} : {points:extra.points})};
    }
  }
  if (admission?.lines) {
    for (const id of event.sequence) {
      const attack=templates[id].attacks.attack2;
      const widths=new Set(attack.ground.filter(Boolean).map(a=>a.rect.right-a.rect.left));
      for (const width of widths) {
        const line=admission.lines.find(f=>f.width===width);
        assert.ok(line,'missing clipped warning '+width);
        for (let i=0;i<attack.range.attackCount;i++) {
          const prefix=event.parallel ? id+':' : '';
          addTrack(prefix+'line:'+i+':'+width,[{...line,delay:attack.attackAfter}]);
        }
      }
    }
  }
  if (admission?.levels) {
    field.boss.spells = Object.fromEntries(Object.entries(admission.levels).map(([key,rule]) => {
      const [id,level] = key.split('/').map(Number);
      const {visuals,affectedPos,...metadata} = rule;
      const spell = {...metadata,id,level,tracks:{}};
      for (const [kind,frames] of Object.entries(visuals ?? {})) {
        const tag = key+':'+kind;
        const duration = frames.reduce((sum,f)=>sum+f.delay,0);
        spell.tracks[kind] = {tag,duration,...(kind==='affected' && {pos:affectedPos})};
        const add = suffix=>addTrack(tag+suffix,frames,kind==='mob' || (kind==='affected' && id!==127));
        if (kind==='mob' && id===100) slots.forEach((slot,i)=>add(':'+i));
        else if (event.parallel && (id===140 || id===141)) {
          spell.tracks[kind].perCaster=true;
          for (const target of event.sequence) add(':'+target);
        } else add('');
      }
      if (rule.pool) {
        spell.points = rule.points.flatMap(({x,y})=>{
          const support = field.footholdCollisionPlan.segments.find(s=>s.x1<s.x2 &&
            s.x1<=x && s.x2>=x && Math.abs(footholdYAtX(s,x)-y)<=1);
          if (!support) return [];
          const worldY = footholdYAtX(support,x);
          return [{key:[rule.pool,x,worldY].join(':'),worldX:x,worldY,
            layer:support.layer,platform:support.platform}];
        });
      }
      return [key,spell];
    }));
  }
  return {resources};
}
