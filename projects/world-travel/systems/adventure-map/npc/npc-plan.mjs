/** Browser-safe NPC display contract. Source/hash verification belongs to the offline compiler. */
import { record, number, stamp, list, uniqueBy, freezeDeep, requireMob as need } from '../combat/mob/mob-contract.mjs';
import { canonicalJson } from '../../../../../src/content/identity/canonical-json.mjs';
export { npcWorldOrderKey } from '../../../../../src/content/map/world-order.mjs';

export const NPC_POLICY = 'm87-npc-display-v1';
export const NPC_SEMANTICS = Object.freeze(['none', 'available', 'in-progress', 'ready']);
export const NPC_PRIORITY = Object.freeze(['ready', 'available', 'in-progress']);
export const npcResourceId = r => `${r.namespace}/${r.key}`;
const checked = new WeakSet();
const same = (a,b) => need(canonicalJson(a) === canonicalJson(b), 'NPC contract mismatch');

export async function prepareNpcMapPlan(input) {
  const copy=structuredClone(input),{compatibilityStamp,...payload}=copy;stamp(compatibilityStamp);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalJson(payload)));
  const hex=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  need(compatibilityStamp==='sha256:'+hex,'NPC payload stamp mismatch');
  return validateNpcMapPlan(copy);
}

export function npcFrameAt(clip, phase) {
  number(phase,0,clip.durationMs-1,true);
  let boundary=0;
  for(let i=0;i<clip.frames.length;i++) { boundary+=clip.frames[i].delayMs; if(phase<boundary)return i; }
  throw new TypeError('NPC invalid clip phase');
}
export function npcClipBounds(frames) {
  return {left:Math.min(...frames.map(f=>-f.origin[0])),top:Math.min(...frames.map(f=>-f.origin[1])),
    right:Math.max(...frames.map(f=>f.width-f.origin[0])),bottom:Math.max(...frames.map(f=>f.height-f.origin[1]))};
}
function resource(r) {
  record(r,['namespace','key','contentVersion','width','height']);
  need(['resource.Npc','resource.NpcUi'].includes(r.namespace),'NPC resource namespace'); stamp(r.contentVersion);
  need(typeof r.key==='string' && (r.namespace==='resource.Npc' ? /^npc\/[0-9]{7}\/stand\/[0-9]+$/u.test(r.key)
    : /^npc-ui\/(quest-marker\/[012]\/[0-9]+|mapletv\/media\/0\/[0-9]+|mapletv\/off\/10)$/u.test(r.key)), 'NPC unadopted resource key');
  number(r.width,1,2048,true);number(r.height,1,2048,true);
}
function frame(f, timed, resources) {
  record(f,['resource','width','height','origin','sourcePath','resolvedPath','sourceDelay','delayProvenance',...(timed?['delayMs']:[])]);
  const r={...f.resource,width:f.width,height:f.height};resource(r);
  same(resources.get(npcResourceId(r)),r);
  need(Array.isArray(f.origin)&&f.origin.length===2,'NPC origin');f.origin.forEach(v=>number(v,-1000000,1000000,true));
  need(typeof f.sourcePath==='string'&&typeof f.resolvedPath==='string','NPC source reference');
  need(f.sourceDelay===null||typeof f.sourceDelay==='string'||Number.isSafeInteger(f.sourceDelay),'NPC source delay');
  if(timed) {
    number(f.delayMs,1,60000,true);
    need(f.sourceDelay===null ? f.delayMs===180&&f.delayProvenance==='PRODUCT-DECISION:180'
      : ((Number.isSafeInteger(f.sourceDelay)||/^[0-9]+$/u.test(f.sourceDelay))&&Number(f.sourceDelay)===f.delayMs
          &&f.delayProvenance===(typeof f.sourceDelay==='string'?'SOURCE_DECIMAL_STRING':'SOURCE_INTEGER')),'NPC delay adoption');
  } else need(f.sourceDelay===null&&f.delayProvenance==='STATIC_NO_DURATION','NPC static banner timing');
}
function clip(c, resources) {
  record(c,['frames','durationMs','bounds']); list(c.frames,256);need(c.frames.length>0,'NPC empty clip');
  c.frames.forEach(f=>frame(f,true,resources));
  need(c.durationMs===c.frames.reduce((sum,f)=>sum+f.delayMs,0),'NPC duration');same(c.bounds,npcClipBounds(c.frames));
}
export function npcTemplateResources(plan,t) {
  const frames=[...t.bodyClip.frames,...Object.values(plan.markerClips).flatMap(c=>c.frames),
    ...(t.screenPlan?[...t.screenPlan.media.frames,t.screenPlan.banner]:[])];
  return [...new Map(frames.map(f=>[npcResourceId(f.resource),{...f.resource,width:f.width,height:f.height}])).values()];
}
export function validateNpcMapPlan(p) {
  if(checked.has(p))return p;
  record(p,['formatVersion','mapId','policyId','policyStamp','sourceStamp','adoptionStamp','displayConfigStamp',
    'compatibilityStamp','source','placements','templates','markerClips','resourceManifest','demo']);
  need(p.formatVersion===1&&/^[0-9]{9}$/u.test(p.mapId)&&p.policyId===NPC_POLICY,'NPC plan version/policy');
  for(const k of ['policyStamp','sourceStamp','adoptionStamp','displayConfigStamp','compatibilityStamp'])stamp(p[k]);
  record(p.source,['mapVersion','footholdHash','placementVersion']);Object.values(p.source).forEach(stamp);
  list(p.placements,64);list(p.templates,64);uniqueBy(p.placements,'placementId');uniqueBy(p.templates,'templateId');
  list(p.resourceManifest,384);uniqueBy(p.resourceManifest,'key');p.resourceManifest.forEach(resource);
  need(p.resourceManifest.reduce((s,r)=>s+4*r.width*r.height,0)<=48*1024*1024,'NPC map RGBA budget');
  const resources=new Map(p.resourceManifest.map(r=>[npcResourceId(r),r]));
  const visible=p.placements.filter(x=>!x.hidden), templateIds=new Set();
  for(const x of p.placements) {
    record(x,['placementId','templateId','sourceIndex','sourceOrder','hidden','hiddenReason','worldX','worldY','flipX','layer','platform','sourcePath']);
    need(x.placementId===`npc:${p.mapId}:life:${x.sourceIndex}`&&/^[0-9]+$/u.test(x.sourceIndex)
      &&/^[0-9]{7}$/u.test(x.templateId)&&typeof x.sourcePath==='string','NPC placement identity');
    number(x.sourceOrder,0,100000,true);number(x.worldX,-1000000,1000000,true);number(x.worldY,-1000000,1000000,true);
    number(x.layer,0,1000,true);number(x.platform,0,1000000,true);
    need(typeof x.flipX==='boolean'&&typeof x.hidden==='boolean','NPC flags');
    need(x.hidden ? x.hiddenReason==='SOURCE_HIDE_1' : x.hiddenReason===null,'NPC hidden reason');
    if(!x.hidden)templateIds.add(x.templateId);
  }
  same([...templateIds].sort(),p.templates.map(t=>t.templateId).sort());
  if(!visible.length)need(p.templates.length===0&&p.resourceManifest.length===0&&p.markerClips===null&&p.demo===null,'NPC empty map closure');
  else {
    record(p.markerClips,['available','in-progress','ready']);
    for(const c of Object.values(p.markerClips))clip(c,resources);
  }
  const used=new Map();
  for(const t of p.templates) {
    record(t,['templateId','sourceStamp','bodyClip','namePlan','screenPlan','floatPolicy']);stamp(t.sourceStamp);
    clip(t.bodyClip,resources);need(['GIVEN_FLOOR','NO_PROCEDURAL_FLOAT'].includes(t.floatPolicy),'NPC float policy');
    record(t.namePlan,['sourceName','sourceFunc','hideName','fontPolicy','sizePx','color','backgroundAlpha','maxCanvas']);
    need(typeof t.namePlan.hideName==='boolean','NPC hideName');
    for(const k of ['sourceName','sourceFunc'])need(t.namePlan[k]===null||(typeof t.namePlan[k]==='string'&&[...t.namePlan[k]].length<=64),'NPC name bound');
    same({...t.namePlan,sourceName:null,sourceFunc:null,hideName:false}, {sourceName:null,sourceFunc:null,hideName:false,
      fontPolicy:'m87-local-cjk-v1',sizePx:12,color:'#ffff00',backgroundAlpha:160,maxCanvas:{width:512,height:64}});
    if(t.screenPlan!==null) {
      record(t.screenPlan,['media','banner','mediaOffset','bannerOffset']);clip(t.screenPlan.media,resources);frame(t.screenPlan.banner,false,resources);
      for(const k of ['mediaOffset','bannerOffset']) { need(Array.isArray(t.screenPlan[k])&&t.screenPlan[k].length===2,'NPC screen offset');t.screenPlan[k].forEach(v=>number(v,-1000000,1000000,true)); }
      need(t.screenPlan.media.frames.length===135&&t.screenPlan.media.durationMs===19980,'NPC media program');
    }
    const refs=npcTemplateResources(p,t);need(refs.length<=256,'NPC component images');refs.forEach(r=>used.set(npcResourceId(r),r));
  }
  same([...used.keys()].sort(),[...resources.keys()].sort());
  if(p.demo!==null) {
    same(p.demo,{id:'m87-marker-demo-v1',placementId:'npc:222000000:life:12',nameSuffix:' · 状态演示',periodMs:24000});
    need(p.mapId==='222000000'&&visible.some(x=>x.placementId===p.demo.placementId&&x.templateId==='2071000'&&x.sourceOrder===4),'NPC demo placement');
  }
  freezeDeep(p);checked.add(p);return p;
}
