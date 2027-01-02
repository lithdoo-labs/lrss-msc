import {readProductFields} from '../m10/read-product.mjs';
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import batches from './maps.json' with {type:'json'};
import {compileRegion} from '../m9/derive-western-mobs.mjs';
import {skillFrames} from '../m10/skill-frames.mjs';
import {ordinaryTickCeil} from '../../systems/adventure-map/combat/mob/mob-ordinary-attack-plan.mjs';
import {renderActions} from '../../systems/adventure-map/presentation/mob-images.mjs';

const families = {
  100:'selfBuff', 102:'selfBuff', 111:'areaBuff', 112:'areaBuff', 113:'areaBuff',
  120:'seal', 121:'darkness', 122:'weaken', 124:'curse', 129:'banish', 131:'mist',
};

// Share only byte-identical PNGs. Origins, source indices, durations and
// playback belong to each binding, even when the decoded image is shared.
export function skillImagePool(prepared) {
  const identity = ({contentVersion,width,height}) => [contentVersion,width,height].join('/');
  const images = new Map();
  for (const {namespace,key,contentVersion,width,height} of prepared) {
    assert.equal(namespace,'resource.MobSkill');
    images.set(identity({contentVersion,width,height}), {namespace,key,contentVersion});
  }
  return bindings => {
    for (const {clips} of bindings) for (const [kind,clip] of Object.entries(clips)) {
      if (kind === 'body') continue;
      for (const f of clip.frames) {
        assert.equal(f.resource.namespace,'resource.MobSkill');
        const id = identity({...f.resource,width:f.width,height:f.height});
        if (!images.has(id)) images.set(id,f.resource);
        f.resource = images.get(id);
      }
    }
    return bindings;
  };
}

function bindingFactory(root, data, prepared) {
  const intern = skillImagePool(prepared);
  const read = path => readFile(join(root, 'content/[FSDB]adventure', path));
  const frames = (list, kind, prefix) => skillFrames(read, list, kind, prefix,
    list.map(f=>f.properties.delay ?? null), list.length);
  return Object.fromEntries(Object.entries(data.bindings).map(([id, bindings]) => [id, async rows =>
    intern(await Promise.all(bindings.map(async ({skill:skillId, level, action:slot, effectAfter}, sourceIndex) => {
      const key = skillId + '/level/' + level;
      const {props, clips} = data.skills[key];
      const action = 'skill' + slot;
      if (skillId===129) assert.ok(data.banish[id]?.matchingPortals.length);
      const family = families[skillId];
      assert.ok(family, key);
      const body = await frames(rows.filter(r=>r.action===action), 'Mob', 'Mob.wz/'+id+'.img/'+action+'/');
      const duration = body.reduce((ms,f)=>ms+f.durationMs,0);
      assert.ok(duration > effectAfter, key);
      const visuals = {body:{sourceFacing:'left',playback:{mode:'once'},durationMs:duration,frames:body}};
      for (const [kind,clip] of Object.entries(clips)) {
        const prefix = 'Skill.wz/MobSkill.img/'+key+'/'+kind+'/';
        visuals[kind] = {...clip,frames:await frames(clip.frames, 'MobSkill', prefix)};
      }
      return {skillId, level, family, sourceIndex, action, sourceEffectAfter:effectAfter,
        releaseAgeMs:Math.max(20,ordinaryTickCeil(effectAfter)), bodyExitAgeMs:ordinaryTickCeil(duration),
        bodyDurationMs:duration, cooldownMs:props.interval*1000, durationMs:props.time*1000,
        sourceFields:props, probabilityPercent:props.prop ?? 100, clips:visuals, ...data.banish?.[id]};
    })))]));
}

// Compare the compiled population with the imported WZ rows for this region.
// Maps without mobs have no placement file.
async function sourcePopulation(root, ids) {
  const mobs = new Set();
  let placements = 0;
  for (const id of ids) {
    const file = join(root, 'content/[FSDB]adventure/[group]mob.Placement', 'map.' + id + '.jsonl');
    const rows = await readFile(file, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    for (const row of rows.trim().split(/\r?\n/u)) if (row) {
      mobs.add(JSON.parse(row).id);
      placements++;
    }
  }
  return {placements, templates:mobs.size, dependencies:0};
}

export async function compileVictoria(root, fields) {
  const data = JSON.parse(await readFile(join(root, 'victoria.json')));
  const reference = fields.find(f=>f.mapId==='222020100').mobPlan;
  const bindings = bindingFactory(root, data, reference.skillPreparationResources);
  const maps = new Map(), regions = [];
  for (const [n, ids] of Object.entries(batches)) {
    const region = await compileRegion(root, fields, ids,
      await sourcePopulation(root, ids), {...data, shareBodies:true}, bindings);
    for (const [id, map] of region.maps) maps.set(id, map);
    regions.push({...region, key:'m11.'+n+'-combat'});
  }
  return {maps, regions, reactors:data.reactors};
}

export const generated = '// Generated from CMS079 by World Travel scripts/m11/compile-region.mjs.\n';
export async function writeArtifacts({maps, regions}) {
  const stamps = regions.map(({key, catalog, maps}) => ({key, stamp:catalog.compatibilityStamp,
    maps:Object.fromEntries([...maps].map(([id,m])=>[id,m.compatibilityStamp]))}));
  const write = (path, name, value) => writeFile(new URL(path,import.meta.url),
    generated+'export const '+name+' = '+JSON.stringify(value,null,2)+';\n');
  await write('../../systems/adventure-map/combat/mob/victoria-map-stamps.mjs','victoriaRegions',stamps);
  const bodies = new Map(), effects = new Map();
  const tuple = f => [f.resource.key, f.resource.contentVersion, f.width, f.height];
  const add = (items,k,v) => {
    if (items.has(k)) assert.deepEqual(v,items.get(k),k);
    items.set(k,v);
  };
  for (const {templates} of maps.values()) for (const t of templates) {
    for (const {action,clips} of t.skillBindings) {
      add(bodies,t.templateId+'/'+action,renderActions(t)[action].frames.map(tuple));
      for (const [kind,clip] of Object.entries(clips)) if (kind!=='body')
        for (const frame of clip.frames) add(effects,frame.resource.key,tuple(frame).slice(1));
    }
  }
  await write('../../../../src/presentation/components/ms-mob/src/victoria-skill.mjs','victoriaBodies',[...bodies]);
  await write('../../../../src/presentation/components/ms-skill-visual/src/victoria-skill.mjs','victoriaEffects',[...effects]);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const root = resolve(process.argv[2]);
  const fields = await readProductFields(process.argv[3]);
  const result = await compileVictoria(root, fields);
  if (process.argv.includes('--write')) await writeArtifacts(result);
  console.log({maps:result.maps.size});
}
