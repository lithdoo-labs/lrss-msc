import assert from 'node:assert/strict';
import test,{before} from 'node:test';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { verifyNpcContent,deriveNpcContent,materializeNpcContent,identity,decode,splitNpcStaticBatch } from '../scripts/m87/derive-content.mjs';
import { prepareNpcFieldPlan } from '../systems/adventure-map/npc/npc-field-plan.mjs';
import { prepareNpcMapPlan } from '../systems/adventure-map/npc/npc-plan.mjs';
import { projectionHash,sha256Hex,canonicalJson } from '../../../src/content/identity/hash.mjs';
import { sourceBaseline,sourceCliArguments,sourceCliPermissions,sourceFixturePaths,sourceRoute } from '../scripts/source-build/test-support.mjs';

const path=process.env.M87_DR02_CANDIDATE;
let candidate,derived,content,index,baselineOptions;
// Historical route by default: the embedded M86 package must be the frozen reviewed package.
// With the from-source fixtures (M85_SOURCE_BASE) the package is proved against its composition instead.
before(async()=>{if(path){baselineOptions=await sourceBaseline();candidate=JSON.parse(await readFile(path,'utf8'));derived=await verifyNpcContent(candidate,baselineOptions);
  content=materializeNpcContent(candidate,derived);index=new Map(content.map(e=>[identity(e),e]));}});
const run=(name,fn)=>test(name,{skip:!path&&'set M87_DR02_CANDIDATE to the isolated candidate'},fn);

run('122 Field/NPC/depth records form one stamped capability, including 76 empty maps and exact 175/1 placement scope',async()=>{
  assert.equal(derived.plans.length,122);assert.equal(derived.entries.length,894);
  // The source route adds the NPC and controls settings scripts plus 12 fish PNGs.
  const expectedBase=sourceRoute()?5325:5311;
  assert.equal(derived.baseline.content.length,expectedBase);
  assert.equal(content.length,expectedBase+772);
  if(sourceRoute()){
    assert.ok(index.has('resource.Presentation/ms-npc/ms-npc.browser.js'));
    assert.ok(index.has('resource.Presentation/controls/controls-settings.browser.js'));
    const fish=derived.baseline.content.filter(e=>e.namespace==='resource.Map'&&/^obj\/acc5\/aquaRoad\/fish\/[03]\/[0-5]$/u.test(e.key));
    assert.equal(fish.length,12);
  }
  assert.equal(derived.plans.reduce((s,p)=>s+p.placements.length,0),176);
  assert.equal(derived.plans.reduce((s,p)=>s+p.placements.filter(x=>!x.hidden).length,0),175);
  assert.equal(derived.plans.filter(p=>!p.placements.length).length,76);
  const templates=new Map(derived.plans.flatMap(p=>p.templates.map(t=>[t.templateId,t])));assert.equal(templates.size,132);
  const overrides=[...templates.values()].flatMap(t=>t.bodyClip.frames).filter(f=>f.sourceDelay===null);
  assert.equal(overrides.length,90);assert.ok(overrides.every(f=>f.delayMs===180));
  const fields=new Map(derived.entries.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));
  for(const p of derived.plans) {
    assert.equal((await prepareNpcMapPlan(p)).compatibilityStamp,p.compatibilityStamp);
    const f=fields.get(p.mapId);
    const prepared=await prepareNpcFieldPlan(f,p);
    assert.equal(prepared.npcCapability,'m87-npc-display-v1');assert.equal(prepared.worldDepthPlan.formatVersion,2);
    assert.equal(canonicalJson(prepared.npcPlan),canonicalJson(p));
    assert.equal(prepared.worldDepthPlan.npcCompatibilityStamp,p.compatibilityStamp);
    for(const placement of p.placements)assert.equal(Object.hasOwn(prepared.worldDepthPlan.npcOrderKeys,placement.placementId),!placement.hidden);
    const fieldHash=projectionHash({mapProjectionHash:f.mapProjectionHash,fieldState:f.fieldState,
      camera:{cameraX:Number(f.root.attrs['camera-x']),cameraY:Number(f.root.attrs['camera-y'])},paintUnitCap:null,
      childKeys:f.root.children.map(n=>n.key),stackRanks:f.root.children.map(n=>n.attrs['stack-rank'])});
    assert.equal(f.hash,projectionHash({fieldHash,mobPlan:f.mobPlan,worldDepthPlan:f.worldDepthPlan,npcPlan:p,npcCapability:f.npcCapability}));
  }
});

run('all non-Field M86 entries and all v5 Mob plans/physics/player/skill bytes are inherited unchanged',()=>{
  let unchanged=0;
  const newFields=new Map(derived.entries.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));
  for(const e of derived.baseline.content) {
    if(e.namespace!=='struct.AdventureFieldPlan') {assert.deepEqual(index.get(identity(e)),e);unchanged++;}
    else {
      const old=decode(e),next=newFields.get(old.mapId);assert.deepEqual(old.mobPlan,next.mobPlan);
      for(const key of ['fieldState','footholdCollisionPlan','ropeCollisionPlan','movementConfig','mapEnvironment','portalLogicalIndex','sourceBounds','effectiveBounds'])assert.deepEqual(next[key],old[key]);
      assert.equal(next.mobPlan.formatVersion,5);
      const oldKeys=new Set(old.root.children.map(n=>n.key));
      assert.deepEqual(next.root.children.filter(n=>oldKeys.has(n.key)).map(n=>n.key),old.root.children.map(n=>n.key));
      assert.deepEqual(next.worldDepthPlan.reachableOrderKeys,old.worldDepthPlan.reachableOrderKeys);
      assert.deepEqual(next.worldDepthPlan.playerOrderKeys,old.worldDepthPlan.playerOrderKeys);
    }
  }
  assert.equal(unchanged,derived.baseline.content.length-122);
  assert.equal(decode(index.get('struct.AdventureMobSkillPlan/m86.mob-skill.v2')).formatVersion,2);
  assert.equal(decode(index.get('struct.AdventurePlayerAttackPlan/m86.player-attack')).formatVersion,3);
});

run('650 adopted image bytes and versions exactly close every potential body/marker/TV resource, with no SOURCE_ONLY promotion',()=>{
  const images=derived.entries.filter(e=>e.kind==='resource'),used=new Set(derived.plans.flatMap(p=>p.resourceManifest.map(identity)));
  assert.equal(images.length,650);assert.deepEqual(images.map(identity).sort(),[...used].sort());
  for(const p of derived.plans)for(const r of p.resourceManifest)assert.equal(r.contentVersion,'sha256:'+sha256Hex(Buffer.from(index.get(identity(r)).body,'base64')));
  assert.ok(images.every(e=>!e.key.includes('/info/')&&!e.key.includes('/say/')&&!e.key.startsWith('npc/2012023/')));
  assert.ok(images.filter(e=>e.namespace==='resource.NpcUi').every(e=>/^npc-ui\/(quest-marker\/[012]\/|mapletv\/media\/0\/|mapletv\/off\/10$)/u.test(e.key)));
  const tvs=new Map(derived.plans.flatMap(p=>p.templates.filter(t=>t.screenPlan).map(t=>[t.templateId,t])));assert.equal(tvs.size,4);
  assert.ok([...tvs.values()].every(t=>t.namePlan.sourceName===null&&t.screenPlan.media.frames.length===135&&t.screenPlan.media.durationMs===19980));
  const demo=derived.plans.find(p=>p.demo);assert.equal(demo.demo.placementId,'npc:222000000:life:12');
});

run('capability/depth/independent plan and payload drift reject before accepting any mixed legacy plan',async()=>{
  const f=decode(derived.entries.find(e=>e.namespace==='struct.AdventureFieldPlan'&&decode(e).mapId==='222000000')),p=f.npcPlan;
  for(const mutate of [x=>delete x.npcCapability,x=>delete x.npcPlan,x=>x.worldDepthPlan.formatVersion=1,
    x=>x.worldDepthPlan.npcCompatibilityStamp='sha256:'+'0'.repeat(64),x=>x.npcPlan.placements[0].worldX++,
    x=>x.worldDepthPlan.npcOrderKeys[p.placements[0].placementId].primary++]) {
    const broken=structuredClone(f);mutate(broken);await assert.rejects(prepareNpcFieldPlan(broken,p));
  }
  await assert.rejects(prepareNpcFieldPlan(f,{...p,formatVersion:2}));
});

run('closed candidate, reviewed input identity and complete source archive reject new/altered sources and missing resources',async()=>{
  await assert.rejects(verifyNpcContent({...candidate,extra:true},baselineOptions));
  await assert.rejects(verifyNpcContent({...candidate,publishable:true},baselineOptions));
  await assert.rejects(deriveNpcContent({...candidate.inputs,baselineText:'{}'},baselineOptions),/M86 package bytes/);
  await assert.rejects(deriveNpcContent({...candidate.inputs,adoptionText:'{}'},baselineOptions),/adoption bytes/);
  await assert.rejects(deriveNpcContent({...candidate.inputs,extra:true},baselineOptions),/closed source archive/);
  const stageFiles=candidate.inputs.stageFiles.slice(1);
  await assert.rejects(deriveNpcContent({...candidate.inputs,stageFiles},baselineOptions),/complete source file set/);
  const extra=[...candidate.inputs.stageFiles,{path:'__proto__',body:'AA=='}];
  await assert.rejects(deriveNpcContent({...candidate.inputs,stageFiles:extra},baselineOptions),/complete source file set/);
  await assert.rejects(verifyNpcContent({...candidate,entries:candidate.entries.slice(1)},baselineOptions),/rederived runtime bytes/);
});

run('source file order does not affect compiled runtime content or compatibility stamps',async()=>{
  const reordered=await deriveNpcContent({...candidate.inputs,stageFiles:[...candidate.inputs.stageFiles].reverse()},baselineOptions);
  assert.equal(reordered.contentStamp,derived.contentStamp);
  assert.deepEqual(reordered.entries.map(e=>[identity(e),sha256Hex(Buffer.from(e.body,'base64'))]),derived.entries.map(e=>[identity(e),sha256Hex(Buffer.from(e.body,'base64'))]));
});

run('serialized archive verifies with filesystem permission restricted to compiler modules and the candidate',async()=>{
  const run=promisify(execFile),allow=['scripts/m87','systems/adventure-map','../../msc/components/ms-map-adapter/src',
    '../../src/simulation','../../src/content','../../src/presentation/projection/map-adapter',
    ...['ms-field','ms-mob','ms-avatar','ms-npc'].map(name=>'../../src/presentation/components/'+name+'/src'),
    resolve(path),...sourceFixturePaths()];
  const {stdout}=await run(process.execPath,['--max-old-space-size=4096','--permission',...allow.map(p=>'--allow-fs-read='+resolve(p)),...sourceCliPermissions(),
    'scripts/m87/build-content.mjs','--verify',resolve(path),...sourceCliArguments()],{cwd:process.cwd(),timeout:300000,maxBuffer:1024*1024});
  const proof=JSON.parse(stdout);assert.equal(proof.maps,122);assert.equal(proof.entries,894);assert.equal(proof.contentStamp,derived.contentStamp);
});

test('batch split uses the complete comparator even with equal primary, preserving original placements and sprite bounds',()=>{
  const p=(n,x)=>({placementId:'obj:'+n,kind:'obj',sprite:'sprite',x,y:0,flip:false,opacity:255,order:{depth:100,tieOrder:n},provenance:{mapId:'222000000',group:'obj',sourceOrder:n}});
  const placements=[p(0,10),p(2,30)],node={key:'batch:test',tag:'ms-map-batch',attrs:{'stack-rank':'1',visible:'true'},children:[],
    data:{batchId:'batch:test',bounds:{x:8,y:-3,w:30,h:10},depthInterval:{min:100,max:100},placements,
      sprites:{pages:{page:{resource:{namespace:'resource.Map',key:'page',contentVersion:'sha256:'+'0'.repeat(64)},width:10,height:10}},
        items:{sprite:{page:'page',source:{x:0,y:0,w:10,h:10},origin:[2,3]}}}}};
  const key={primary:100,partition:0,lane:0,sourceOrder:1,kindOrder:1,stableOwnerId:'npc:test',attachmentOrder:0,effectOrder:[0,0]};
  const split=splitNpcStaticBatch(node,[key]);assert.equal(split.length,2);assert.equal(split[0].key,node.key);assert.notEqual(split[1].key,node.key);
  assert.deepEqual(split.flatMap(n=>n.data.placements),placements);assert.deepEqual(node.data.placements,placements);
  assert.deepEqual(split.map(n=>n.data.bounds),[{x:8,y:-3,w:10,h:10},{x:28,y:-3,w:10,h:10}]);
  assert.equal(splitNpcStaticBatch(node,[])[0],node);
});
