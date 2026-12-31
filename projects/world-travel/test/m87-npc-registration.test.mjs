import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,lstat } from 'node:fs/promises';
import { NPC_SCRIPT_KEY,NPC_SCRIPT_PATH,CONTENT_SCRIPT_SOURCE_BINDINGS } from '../scripts/pwa/build-installation-bundle.mjs';
import { NPC_RENDER_CATALOG } from '../../../src/presentation/components/ms-npc/src/permissions.mjs';
test('canonical presentation declares one NPC classic artifact with exact builder binding before Field',async()=>{
  const presentation=JSON.parse(await readFile('presentation.json','utf8')),keys=presentation.scripts.map(r=>r.key);
  const bindings=keys.map(key=>`resource\0resource.Presentation\0${key}`);
  assert.deepEqual(bindings.sort(),Object.keys(CONTENT_SCRIPT_SOURCE_BINDINGS).sort());
  assert.equal(keys.filter(k=>k===NPC_SCRIPT_KEY).length,1);
  assert.ok(keys.indexOf(NPC_SCRIPT_KEY)<keys.indexOf('ms-field/ms-field.browser.js'));
  assert.equal(CONTENT_SCRIPT_SOURCE_BINDINGS[`resource\0resource.Presentation\0${NPC_SCRIPT_KEY}`],NPC_SCRIPT_PATH);
  assert.equal((await lstat(NPC_SCRIPT_PATH)).isFile(),true);
  const bytes=await readFile(NPC_SCRIPT_PATH,'utf8');assert.doesNotMatch(bytes,/(^|\n)\s*(import|export)\s/u);assert.match(bytes,/customElements\.define\("ms-npc"/u);
});
test('render permission catalog exactly covers DR02 and the adopted Free Market plan',async()=>{
  const proof=JSON.parse(await readFile('design/references/M8.7-DR02-ISOLATED-CONTENT-VERIFICATION.json','utf8'));
  const plans=JSON.parse(await readFile(process.env.M87_NPC_PLANS??proof.plans.path,'utf8'));
  plans.push(JSON.parse(await readFile('content/test-hub/free-market-plan.json','utf8')));
  const templates=new Set(plans.flatMap(plan=>plan.templates.map(t=>t.templateId)));
  assert.deepEqual(Object.keys(NPC_RENDER_CATALOG.templates).sort(),[...templates].sort());
  assert.equal(Object.keys(NPC_RENDER_CATALOG.plans).length,123);
  for(const plan of plans){const p=NPC_RENDER_CATALOG.plans[plan.compatibilityStamp];assert.ok(p);assert.equal(p.mapId,plan.mapId);
    assert.deepEqual(p.resources,plan.resourceManifest);assert.deepEqual(p.templates,plan.templates.map(t=>t.templateId));}
});
