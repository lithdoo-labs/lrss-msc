import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildCanonicalAdventureFieldPlanContent} from '../pwa/read-adventure-field-plan.mjs';
import {buildNpc, normalizeBackdropOrigins} from '../m9/build-corridor.mjs';
import {upgradeNpcField} from '../m87/derive-content.mjs';
import {prepareSkillMap} from '../../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {readReactorTemplate} from '../../../../src/content/map/reactor.mjs';
import {validateFieldTree} from '../../../../src/presentation/components/ms-field/src/validate.mjs';
import {catalogSource} from '../../../../src/presentation/components/ms-npc/scripts/catalog-source.mjs';
import {avatarSortKey} from '../../../../src/content/map/depth.mjs';
import {reactorDrawable} from '../../../../src/presentation/projection/map-adapter/reactor.mjs';
import {compileVictoria, generated} from './compile-region.mjs';
import {fieldIds} from './scope.mjs';

// Hanging objects can be far above their foothold. Only infer draw order from
// the closest platform. Preserve the source X/Y and keep the state graph inert.
function scenery(record, segments, sourceOrder) {
  const template = readReactorTemplate(record);
  assert.equal(template.instances.length,1);
  assert.deepEqual(template.graph[0].transitions,[]);
  const [p] = template.instances;
  const distance = s => {
    const x = Math.max(s.x1, Math.min(s.x2,p.x));
    const y = s.y1 + (x-s.x1)*(s.y2-s.y1)/(s.x2-s.x1);
    return (x-p.x)**2 + (y-p.y)**2;
  };
  const floor = segments.filter(s=>s.x2>s.x1).sort((a,b)=>distance(a)-distance(b) || a.id-b.id)[0];
  assert.ok(floor,p.key);
  return reactorDrawable(template,p,{state:0,sourceOrder,sortKey:avatarSortKey(floor.layer,floor.platform)-1});
}

export async function buildVictoria(gameRoot, base, stage) {
  const actors = JSON.parse(await readFile(join(gameRoot,'npc.json')));
  const {maps, regions, reactors} = await compileVictoria(gameRoot, base, stage);
  const reference = base.find(f=>f.mapId==='222000000').npcPlan;
  const templates = new Map(base.flatMap(f=>f.npcPlan.templates.map(t=>[t.templateId,t])));
  const fields = [], publishedMapIds = fieldIds(stage);
  for (const [mapId, mob] of maps) {
    try {
      const mobPlan = await prepareSkillMap(mob);
      const {plan} = await buildCanonicalAdventureFieldPlanContent({
        gameRoot, repoRoot:gameRoot, mapId, viewport:{width:1000,height:700}, mobPlan, publishedMapIds,
        staticReactors:reactors[mapId]?.map((r,i)=>scenery(r,mobPlan.footholdCollisionPlan.segments,i)),
      });
      const npc = buildNpc(plan, {mapId,...actors[mapId]}, reference, templates, 'm11-victoria-v1');
      const field = normalizeBackdropOrigins(upgradeNpcField(plan,npc).field);
      const checked = validateFieldTree(field.root);
      assert.ok(checked.ok, JSON.stringify(checked));
      fields.push(field);
    } catch (cause) {
      throw new Error('Failed to compile Victoria field '+mapId, {cause});
    }
  }
  return {fields, regions};
}

export function npcCatalog(fields, existing) {
  const plans = {}, templates = {};
  for (const {mapId,npcPlan:p} of fields) {
    for (const {templateId,bodyClip,namePlan,screenPlan} of p.templates) {
      const value = {bodyClip,namePlan,screenPlan};
      const prior = existing[templateId] ?? templates[templateId];
      if (prior) assert.deepEqual(value,prior,templateId);
      else templates[templateId] = value;
    }
    plans[p.compatibilityStamp] = {mapId, policyStamp:p.policyStamp, templates:p.templates.map(t=>t.templateId),
      demo:p.demo, resources:p.resourceManifest, placements:p.placements.filter(x=>!x.hidden).length};
  }
  return {plans, templates};
}

async function existingNpcTemplates() {
  const existing = {};
  for (const file of ['permissions','east-permissions','town-permissions','prairie-permissions','factory-permissions','deep-permissions','boss-permissions']) {
    const {NPC_RENDER_CATALOG} = await import('../../../../src/presentation/components/ms-npc/src/'+file+'.mjs');
    Object.assign(existing,NPC_RENDER_CATALOG.templates);
  }
  return existing;
}

export async function verifyVictoriaPermissions(fields) {
  const {NPC_RENDER_CATALOG: catalog} = await import('../../../../src/presentation/components/ms-npc/src/victoria-permissions.mjs');
  // Compare the JSON delivered to the browser. Source geometry can contain -0.
  const actual = JSON.parse(JSON.stringify(npcCatalog(fields,await existingNpcTemplates())));
  for (const group of ['plans','templates']) {
    for (const [key,value] of Object.entries(actual[group])) {
      assert.deepEqual(value,catalog[group][key], 'Stale Victoria NPC '+group+' '+key);
    }
  }
  assert.equal(Object.keys(actual.plans).length, fields.length);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const root = resolve(process.argv[2]), stage = Number(process.argv[3]);
  const base = JSON.parse(await readFile(resolve(process.argv[4])));
  const reference = base.content.filter(e=>e.namespace==='struct.AdventureFieldPlan')
    .map(e=>JSON.parse(Buffer.from(e.body,'base64')));
  const {fields} = await buildVictoria(root, reference, stage);
  console.log({maps:fields.length, npc:fields.reduce((n,f)=>n+f.npcPlan.placements.length,0)});
  if (process.argv.includes('--write')) {
    const existing = await existingNpcTemplates();
    const source = catalogSource(npcCatalog(fields,existing),{compact:true}).replace(/^.*?\n/u,generated);
    await writeFile(new URL('../../../../src/presentation/components/ms-npc/src/victoria-permissions.mjs',import.meta.url),source);
  }
}
