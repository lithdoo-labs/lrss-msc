/** Offline deterministic compiler. All source bytes are passed in; no filesystem fallback. */
import { canonicalJson, projectionHash as hash, sha256Hex as sha } from '../../../../src/content/identity/hash.mjs';
import { validateNpcMapPlan, npcClipBounds, npcWorldOrderKey, npcResourceId } from '../../systems/adventure-map/npc/npc-plan.mjs';
import { validateFieldPlan } from '../../systems/adventure-map/map/field-plan-model.mjs';
import { compareWorldOrder, staticWorldOrderKey, playerWorldOrderKey } from '../../../../src/content/map/world-order.mjs';
import { planWorldRanks } from '../../systems/adventure-map/presentation/field/world-rank-plan.mjs';
import { validateNpcFieldPlan } from '../../systems/adventure-map/npc/npc-field-plan.mjs';
import { prepareSkillMap } from '../../systems/adventure-map/combat/mob/mob-skill-content.mjs';

export const PINS=Object.freeze({baseline:'2eb372957727aea5b4cc03cc61c2d14cafb5d772bea157ca472dbe8b7e374567',
  stage:'9db0946506a43b91d0ce41fe84381a8a652295989b9e5720fb3059e980aeb055',
  adoption:'fe913472ca96e5df4939d57fe44b579b50893bb32274432fcae4c3fb850beade'});
export const KIND='M87-DR02-ISOLATED-CONTENT';
const FROZEN_M86_COUNT=5311;
// The source build adds two browser scripts and the 12 Aqua Road flow sprites
// to the reviewed M8.6 package. Keep the historical package pin unchanged.
const SOURCE_M86_ADDITIONS=[
  'resource.Presentation/ms-npc/ms-npc.browser.js',
  'resource.Presentation/controls/controls-settings.browser.js',
  ...[0,3].flatMap(group=>Array.from({length:6},(_,i)=>`resource.Map/obj/acc5/aquaRoad/fish/${group}/${i}`)),
];
export const need=(ok,why)=>{if(!ok)throw new TypeError('NPC_CONTENT_UNREVIEWED: '+why);};
export const same=(a,b,why)=>need(canonicalJson(a)===canonicalJson(b),why);
export const identity=e=>`${e.namespace}/${e.key}`;
export const decode=e=>JSON.parse(Buffer.from(e.body,'base64'));
const compare=(a,b)=>a<b?-1:a>b?1:0;
export function recordEntry(namespace,key,value) {
  const bytes=Buffer.from(JSON.stringify(value));
  return {databasePath:'adventure',kind:'record',namespace,key,mime:'application/json; charset=utf-8',encoding:'base64',body:bytes.toString('base64')};
}
function rawFiles(inputs) {
  need(Array.isArray(inputs.stageFiles)&&inputs.stageFiles.length===2140,'complete source file set');
  const files=new Map(),digests=Object.create(null);
  for(const file of inputs.stageFiles) {
    same(Object.keys(file).sort(),['body','path'],'closed source file');
    need(typeof file.path==='string'&&!files.has(file.path),'duplicate source file');
    const bytes=Buffer.from(file.body,'base64');need(bytes.toString('base64')===file.body,'noncanonical source bytes');
    files.set(file.path,bytes);digests[file.path]=sha(bytes);
  }
  // Match Python's ensure_ascii=True tree digest while keeping actual source paths unchanged.
  const tree=JSON.stringify(Object.fromEntries(Object.entries(digests).sort(([a],[b])=>compare(a,b))))
    .replace(/[\u007f-\uffff]/gu,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  need(sha(Buffer.from(tree))===PINS.stage,'staging tree identity');
  return files;
}
const json=(files,path)=>{need(files.has(path),'missing raw '+path);return JSON.parse(files.get(path));};
const rows=(files,path)=>{need(files.has(path),'missing group '+path);return files.get(path).toString('utf8').split('\n').filter(Boolean).map(JSON.parse);};
function resourceFor(source,decision,files) {
  const archive=source.sourcePath.split('.wz:')[0];
  const original=source.resource;
  need(decision.resolvedPath===source.resolvedPath&&decision.width===source.width&&decision.height===source.height
    &&decision.rgbaSha256===source.pixels.rgbaSha256,'frame origin/source changed');
  same(decision.origin,source.fields.origin,'source origin');
  const key=archive==='Npc' ? 'npc/'+source.resolvedPath.replace('.img/','/')
    : source.sourcePath.startsWith('UI.wz:UIWindow.img/QuestIcon/')
      ? source.sourcePath.replace('UI.wz:UIWindow.img/QuestIcon/','npc-ui/quest-marker/')
      : source.sourcePath.includes('/TVmedia/0/') ? source.sourcePath.replace('UI.wz:MapleTV.img/TVmedia/0/','npc-ui/mapletv/media/0/')
        : 'npc-ui/mapletv/off/10';
  const namespace=archive==='Npc'?'resource.Npc':'resource.NpcUi';
  const bytes=files.get(`[resource]${archive==='Npc'?'Npc':'NpcUi'}/${original.key}.png`);
  need(bytes&&sha(bytes)===original.contentVersion,'source PNG bytes');
  need(bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&bytes.readUInt32BE(16)===source.width&&bytes.readUInt32BE(20)===source.height,'PNG dimensions');
  const resource={namespace,key,contentVersion:'sha256:'+sha(bytes)};
  return {resource,entry:{databasePath:'adventure',kind:'resource',namespace,key,mime:'image/png',encoding:'base64',body:bytes.toString('base64')}};
}
function numericFrame(a,b) {return Number(a.sourcePath.split('/').at(-1))-Number(b.sourcePath.split('/').at(-1));}
function adoptFrame(source,decisions,files,pngs) {
  const d=decisions.get(source.sourcePath);need(d&&d.decision!=='SOURCE_ONLY','unadopted frame');
  const {resource,entry}=resourceFor(source,d,files);const old=pngs.get(identity(entry));if(old)same(old,entry,'resource collision');pngs.set(identity(entry),entry);
  const sourceDelay=Object.hasOwn(source.fields,'delay')?source.fields.delay:null;
  let delayMs=null,provenance;
  if(d.decision==='ADOPT_BANNER') {need(sourceDelay===null,'static source delay');provenance='STATIC_NO_DURATION';}
  else if(sourceDelay===null) {need(d.decision==='ADOPT_BODY','unreviewed missing delay');delayMs=180;provenance='PRODUCT-DECISION:180';}
  else {need((Number.isSafeInteger(sourceDelay)||typeof sourceDelay==='string'&&/^[0-9]+$/u.test(sourceDelay)),'invalid delay type');
    delayMs=Number(sourceDelay);need(Number.isSafeInteger(delayMs)&&delayMs>0&&delayMs<=60000,'invalid delay');provenance=typeof sourceDelay==='string'?'SOURCE_DECIMAL_STRING':'SOURCE_INTEGER';}
  need(d.timing.delayMs===delayMs,'reviewed timing mismatch');
  return {resource,width:source.width,height:source.height,origin:source.fields.origin,sourcePath:source.sourcePath,resolvedPath:source.resolvedPath,
    sourceDelay,delayProvenance:provenance,...(delayMs===null?{}:{delayMs})};
}
function makeClip(frames) {return {frames,durationMs:frames.reduce((sum,f)=>sum+f.delayMs,0),bounds:npcClipBounds(frames)};}
function batchOrder(p) {return staticWorldOrderKey({sortKey:p.order.depth,sourceOrder:p.provenance.sourceOrder,tieKey:p.order.tieOrder,stableId:p.placementId});}
function subsetBatch(node,placements,key) {
  const items={},pages={},rects=[];
  for(const p of placements) {
    const item=node.data.sprites.items[p.sprite],page=node.data.sprites.pages[item.page];items[p.sprite]=item;pages[item.page]=page;
    const x=p.x-(p.flip?item.source.w-item.origin[0]:item.origin[0]),y=p.y-item.origin[1];
    rects.push({left:x,top:y,right:x+item.source.w,bottom:y+item.source.h});
  }
  const left=Math.min(...rects.map(r=>r.left)),top=Math.min(...rects.map(r=>r.top));
  return {...node,key,data:{...node.data,batchId:key,placements,sprites:{items,pages},
    bounds:{x:left,y:top,w:Math.ceil(Math.max(...rects.map(r=>r.right))-left),h:Math.ceil(Math.max(...rects.map(r=>r.bottom))-top)},
    depthInterval:{min:placements[0].order.depth,max:placements.at(-1).order.depth}}};
}
export function splitNpcStaticBatch(node,npcKeys) {
  const groups=[];let group=[];
  for(const p of node.data.placements) {
    if(group.length&&npcKeys.some(k=>compareWorldOrder(batchOrder(group.at(-1)),k)<0&&compareWorldOrder(k,batchOrder(p))<0)) {groups.push(group);group=[];}
    group.push(p);
  }
  if(group.length)groups.push(group);
  return groups.map((g,i)=>groups.length===1?node:subsetBatch(node,g,i?`${node.key}:npc:${i}`:node.key));
}
export function upgradeNpcField(field,npcPlan) {
  validateFieldPlan(field);need(field.mobPlan.formatVersion===5&&field.worldDepthPlan.formatVersion===1,'M86 v5 base required');
  const npcKeys=npcPlan.placements.filter(p=>!p.hidden).map(npcWorldOrderKey);
  const byKey=new Map(field.worldDepthPlan.staticUnits.map(u=>[u.planKey,u]));
  const children=[],added=[],units=[];let splitCount=0;
  for(const node of field.root.children) {
    if(node.tag!=='ms-map-batch') {children.push(node);if(byKey.has(node.key))units.push(byKey.get(node.key));continue;}
    const batches=splitNpcStaticBatch(node,npcKeys);
    batches.forEach((n,i)=>{
      const g=n.data.placements;
      if(i)added.push(n);else children.push(n);
      units.push({planKey:n.key,firstOrderKey:batchOrder(g[0]),lastOrderKey:batchOrder(g.at(-1))});
    });splitCount+=batches.length-1;
  }
  units.sort((a,b)=>compareWorldOrder(a.firstOrderKey,b.firstOrderKey));
  const ranks=planWorldRanks({staticUnits:units.map(u=>({key:u.planKey,firstOrderKey:u.firstOrderKey,lastOrderKey:u.lastOrderKey})),
    dynamics:[{key:'player:adventure',orderKey:playerWorldOrderKey(field.fieldState.player)},
      ...npcKeys.map(k=>({key:k.stableOwnerId,orderKey:k}))]});
  const root={...field.root,children:[...children,...added].map(n=>({...n,attrs:{...n.attrs,'stack-rank':ranks.ranks[n.key]}}))};
  const mapProjectionHash=hash({sourceMapProjectionHash:field.mapProjectionHash,root});
  const worldDepthPlan={...field.worldDepthPlan,formatVersion:2,staticProjectionHash:mapProjectionHash,staticUnits:units,
    npcCompatibilityStamp:npcPlan.compatibilityStamp,npcOrderKeys:Object.fromEntries(npcKeys.map(k=>[k.stableOwnerId,k]))};
  const fieldHash=hash({mapProjectionHash,fieldState:field.fieldState,camera:{cameraX:Number(root.attrs['camera-x']),cameraY:Number(root.attrs['camera-y'])},
    paintUnitCap:null,childKeys:root.children.map(n=>n.key),stackRanks:root.children.map(n=>n.attrs['stack-rank'])});
  const upgraded={...field,root,mapProjectionHash,worldDepthPlan,npcPlan,npcCapability:npcPlan.policyId,
    hash:hash({fieldHash,mobPlan:field.mobPlan,worldDepthPlan,npcPlan,npcCapability:npcPlan.policyId})};
  validateNpcFieldPlan(upgraded,npcPlan);return {field:upgraded,splitCount};
}

/**
 * Compile the NPC delta from closed source bytes.
 *
 * The M8.6 package in `inputs.baselineText` is accepted by exactly one of two
 * routes, never by both at once:
 *
 *   - historical (default): its bytes are the frozen reviewed package `PINS.baseline`;
 *   - source (`options.sourceBaseline` given): it was assembled in the same run
 *     and is proved against the M8.5 base and the verified complete-skill
 *     candidate (scripts/source-build/m86-baseline.mjs, loaded only here so the
 *     historical route keeps its narrow, filesystem-restricted import graph).
 */
export async function deriveNpcContent(inputs,{sourceBaseline}={}) {
  same(Object.keys(inputs).sort(),['adoptionText','baselineText','stageFiles'],'closed source archive');
  need(sha(Buffer.from(inputs.adoptionText))===PINS.adoption,'reviewed adoption bytes');
  if(sourceBaseline===undefined)need(sha(Buffer.from(inputs.baselineText))===PINS.baseline,'accepted M86 package bytes');
  else {
    const {verifySourceM86Baseline}=await import('../source-build/m86-baseline.mjs');
    await verifySourceM86Baseline(inputs.baselineText,sourceBaseline);
  }
  const baseline=JSON.parse(inputs.baselineText),registry=JSON.parse(inputs.adoptionText),files=rawFiles(inputs);
  const original=new Map(baseline.content.map(e=>[identity(e),e]));
  const additions=sourceBaseline===undefined?[]:SOURCE_M86_ADDITIONS;
  need(original.size===baseline.content.length&&original.size===FROZEN_M86_COUNT+additions.length
    &&additions.every(key=>original.has(key)),'M86 content closure');
  const manifest=json(files,'npc-import-manifest.json');
  need(manifest.publishable===false&&manifest.runtimeIntegrated===false,'source staging only');
  const decisions=new Map(registry.frameDecisions.map(d=>[d.sourcePath,d]));
  const placementDecisions=new Map(registry.placementDecisions.map(d=>[d.placementId,d]));
  const pngs=new Map(),templates=new Map(),adoptionStamp='sha256:'+PINS.adoption;
  const markerClips=Object.fromEntries(Object.entries(registry.markers.mapping).map(([semantic,key])=>[semantic,makeClip(rows(files,`[group]npc.UiFrame/quest-icon.${key}.jsonl`).sort(numericFrame).map(f=>adoptFrame(f,decisions,files,pngs)))]));
  const policyStamp=hash({policy:registry.policy,fonts:registry.fonts,markers:registry.markers,limits:registry.limits});
  const displayConfigStamp=hash({markers:registry.markers,fonts:registry.fonts});
  for(const d of registry.templateDecisions.filter(d=>d.decision==='ADOPT_STAND')) {
    const raw=json(files,`[struct]npc.Npc/npc.${d.templateId}.json`),name=json(files,`[struct]npc.Name/npc.${d.templateId}.json`);
    need(raw.linkChain.length===1&&!raw.properties.info?.link,'unreviewed NPC link');
    const frames=rows(files,`[group]npc.VisualFrame/npc.${d.templateId}.jsonl`).filter(f=>f.sourcePath.startsWith(`Npc.wz:${d.templateId}.img/stand/`)).sort(numericFrame);
    const bodyClip=makeClip(frames.map(f=>adoptFrame(f,decisions,files,pngs)));need(bodyClip.durationMs===d.adoptedStandDurationMs,'stand duration');
    same([name.fields?.name??null,name.fields?.func||null],[d.name,d.function||null],'name adoption');
    let screenPlan=null;
    if(d.mapleTvPolicy) {
      const media=makeClip(rows(files,'[group]npc.UiFrame/maple-tv.TVmedia.jsonl').filter(f=>f.sourcePath.startsWith('UI.wz:MapleTV.img/TVmedia/0/')).sort(numericFrame).map(f=>adoptFrame(f,decisions,files,pngs)));
      const banner=adoptFrame(rows(files,'[group]npc.UiFrame/maple-tv.TVoff.jsonl').find(f=>f.sourcePath==='UI.wz:MapleTV.img/TVoff/10'),decisions,files,pngs);
      const coords=raw.properties.info;const val=k=>{const v=coords[k];need(Number.isSafeInteger(v)||typeof v==='string'&&/^-?[0-9]+$/u.test(v),'TV coordinate');return Number(v);};
      screenPlan={media,banner,mediaOffset:[val('MapleTVadX'),val('MapleTVadY')+180],bannerOffset:[val('MapleTVmsgX'),val('MapleTVmsgY')+90]};
    }
    templates.set(d.templateId,{templateId:d.templateId,sourceStamp:hash({raw,name,frames}),bodyClip,
      namePlan:{sourceName:d.name,sourceFunc:d.function||null,hideName:d.hideName,fontPolicy:'m87-local-cjk-v1',sizePx:12,color:'#ffff00',backgroundAlpha:160,maxCanvas:{width:512,height:64}},
      screenPlan,floatPolicy:raw.properties.info?.float?'NO_PROCEDURAL_FLOAT':'GIVEN_FLOOR'});
  }
  const fields=baseline.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>({entry:e,field:decode(e)})).sort((a,b)=>compare(a.field.mapId,b.field.mapId));
  need(fields.length===122,'M86 fields');const entries=[],plans=[],qualifications=[];
  for(const {entry,field:rawField} of fields) {
    const field={...rawField,mobPlan:await prepareSkillMap(rawField.mobPlan)};
    const rawPlacements=rows(files,`[group]npc.Placement/map.${field.mapId}.jsonl`);
    const placements=rawPlacements.map(p=>{
      const placementId=`npc:${field.mapId}:life:${p.sourceIndex}`,d=placementDecisions.get(placementId),f=p.fields;
      need(d&&d.templateId===f.id&&d.sourceOrder===p.sourceOrder,'placement adoption');
      const fh=field.footholdCollisionPlan.segments.find(s=>s.id===f.fh);
      need(fh&&fh.x2>fh.x1&&Number.isFinite(f.x)&&[0,1].includes(f.f),'NPC finite foothold/f');
      const x=Math.max(fh.x1,Math.min(fh.x2,f.x)),y=fh.y1+(x-fh.x1)*(fh.y2-fh.y1)/(fh.x2-fh.x1);
      const worldX=Math.trunc(x)||0,worldY=Math.trunc(y)||0,hidden=f.hide===1;
      need(f.hide===undefined||f.hide===0||f.hide===1,'NPC hide');
      same([worldX,worldY,fh.layer,fh.platform,f.f===1,hidden],[d.worldX,d.worldY,d.layer,d.platform,d.flipX,d.decision!=='ADOPT_VISIBLE'],'derived placement');
      return {placementId,templateId:f.id,sourceIndex:p.sourceIndex,sourceOrder:p.sourceOrder,hidden,hiddenReason:hidden?'SOURCE_HIDE_1':null,
        worldX,worldY,layer:fh.layer,platform:fh.platform,flipX:f.f===1,sourcePath:p.sourcePath};
    });
    const selected=[...new Set(placements.filter(p=>!p.hidden).map(p=>p.templateId))].sort().map(id=>templates.get(id));
    const usedFrames=selected.flatMap(t=>[...t.bodyClip.frames,...Object.values(markerClips).flatMap(c=>c.frames),...(t.screenPlan?[...t.screenPlan.media.frames,t.screenPlan.banner]:[])]);
    const resourceManifest=[...new Map(usedFrames.map(f=>[npcResourceId(f.resource),{...f.resource,width:f.width,height:f.height}])).values()].sort((a,b)=>compare(npcResourceId(a),npcResourceId(b)));
    const plan={formatVersion:1,mapId:field.mapId,policyId:registry.policy,policyStamp,adoptionStamp,displayConfigStamp,
      sourceStamp:hash({rawPlacements,templateStamps:selected.map(t=>t.sourceStamp),sourceAudit:manifest.sourceAuditSha256,map:field.mapEnvironment.source.contentVersion,footholdHash:field.footholdCollisionPlan.hash}),
      source:{mapVersion:field.mapEnvironment.source.contentVersion,footholdHash:field.footholdCollisionPlan.hash,placementVersion:'sha256:'+sha(files.get(`[group]npc.Placement/map.${field.mapId}.jsonl`))},
      placements,templates:selected,markerClips:selected.length?markerClips:null,resourceManifest,
      demo:field.mapId==='222000000'?{id:registry.markers.demo.id,placementId:registry.markers.demo.placementId,nameSuffix:registry.markers.demo.nameSuffix,periodMs:24000}:null};
    plan.compatibilityStamp=hash(plan);validateNpcMapPlan(plan);plans.push(plan);
    const upgraded=upgradeNpcField(field,plan);
    entries.push(recordEntry('struct.AdventureNpcMapPlan','map'+plan.mapId,plan),recordEntry(entry.namespace,entry.key,upgraded.field));
    qualifications.push({mapId:plan.mapId,placements:placements.length,visible:placements.filter(p=>!p.hidden).length,images:resourceManifest.length,
      rgbaBytes:resourceManifest.reduce((s,r)=>s+4*r.width*r.height,0),splitBatches:upgraded.splitCount});
  }
  need(plans.reduce((s,p)=>s+p.placements.length,0)===176&&templates.size===132&&pngs.size===650,'adopted closure counts');
  entries.push(...pngs.values());entries.sort((a,b)=>compare(identity(a),identity(b)));
  const contentStamp=hash(entries.map(e=>({id:identity(e),sha256:sha(Buffer.from(e.body,'base64'))})));
  return {entries,plans,qualifications,contentStamp,baseline};
}
export function serializeNpcContent(inputs,derived) {
  return {kind:KIND,formatVersion:1,policy:'m87-npc-display-v1',publishable:false,runtimeIntegrated:false,promotionPerformed:false,
    inputs,entries:derived.entries,contentStamp:derived.contentStamp,qualifications:derived.qualifications};
}
export async function verifyNpcContent(candidate,options={}) {
  same(Object.keys(candidate).sort(),['contentStamp','entries','formatVersion','inputs','kind','policy','promotionPerformed','publishable','qualifications','runtimeIntegrated'],'closed candidate');
  need(candidate.kind===KIND&&candidate.formatVersion===1&&candidate.policy==='m87-npc-display-v1'&&candidate.publishable===false&&candidate.runtimeIntegrated===false&&candidate.promotionPerformed===false,'isolated candidate format');
  const derived=await deriveNpcContent(candidate.inputs,options);
  same(candidate.entries,derived.entries,'rederived runtime bytes');same(candidate.qualifications,derived.qualifications,'qualifications');
  need(candidate.contentStamp===derived.contentStamp,'candidate stamp');return derived;
}
/** Full inherited content view; no inherited M86 body is rewritten except Field records. */
export function materializeNpcContent(candidate,derived) {
  const content=new Map(derived.baseline.content.map(e=>[identity(e),e]));
  for(const e of candidate.entries)content.set(identity(e),e);
  return [...content.values()].sort((a,b)=>compare(identity(a),identity(b)));
}
