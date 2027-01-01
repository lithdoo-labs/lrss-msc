/** Retained skill manifests on the fifteen maps adopting visual slots only. */
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {contentVersionOf} from '../../../../src/content/identity/hash.mjs';
import {skillResourceKey, SKILL_PRELOAD_LIMITS} from '../../../../src/presentation/components/ms-skill-visual/src/skill-resource-cache.mjs';
import {HANDOFF_IMAGES} from '../../../../src/presentation/components/ms-skill-visual/src/handoff-cache.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {loadSkillPlayer} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {withFormAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-content-plan.mjs';
import {loadFormPlan,loadTravelLoadouts} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs';
import {withAttackResources} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/attack-feedback-projection.mjs';
import {loadSkillPresentationPlan,skillResourcesRenderNode} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs';

const input = await readInstalledBundle(process.argv[2]);
const entries = new Map(input.content.map(e=>[e.namespace+'/'+e.key,e]));
const bytes = (ns,key) => Buffer.from(entries.get(ns+'/'+key).body,'base64');
const content = {
  async record(_,ns,key) {return {value:JSON.parse(bytes(ns,key))};},
  async group(_,ns,key) {return {rows:bytes(ns,key).toString().trim().split(/\r?\n/).map(JSON.parse)};},
  async resource(_,ns,key) {return {contentVersion:contentVersionOf(bytes(ns,key))};},
};
const maps = ['200020000','200030000','200040000','200050000','200060000','200070000','200080000',
  '222010201','222010300','222010310','211040100','211040101','211040200','230040400','230030200'];
const fields = [];
for (const id of maps) {
  const field = decodeEntry(entries.get('struct.AdventureFieldPlan/map'+id));
  assert.ok(field.mobVisualSlots?.length);
  fields.push(await prepareAdventureField(field,content));
}
const stamp = JSON.parse(bytes('struct.AdventureFieldPlan','bootstrap')).skillStamp;
const avatar = fields[0].root.children.find(c=>c.key==='player:adventure').children[0];
const legacy = await loadSkillPresentationPlan(content,null,{includeDamageGlyphs:true});
const base = await loadSkillPlayer(content,null,fields[0].mobPlan);
const plan = await loadFormPlan(content,null,stamp,avatar,legacy);
const roles = await loadTravelLoadouts(content,null,avatar,plan);
const attacks = withFormAttacks(base,roles.brawler.plan);
let single = 0, singleBytes = 0, pair = 0, pairBytes = 0;
const size = frames => frames.reduce((n,f)=>n+f.width*f.height*4,0);
for (const {plan:role} of Object.values(roles)) {
  const scenes = fields.map(({mobPlan})=>{
    const images = mobPlan.preparedImages.filter(r=>r.namespace==='resource.MobSkill');
    const {data} = withAttackResources(skillResourcesRenderNode(role),attacks,images,role);
    single = Math.max(single,data.resources.length);
    singleBytes = Math.max(singleBytes,size(data.resources));
    return data.resources;
  });
  for (let i=0;i<scenes.length;i++) for (let j=0;j<i;j++) {
    const joint = new Map([...scenes[i],...scenes[j]].map(f=>[skillResourceKey(f),f]));
    pair = Math.max(pair,joint.size);
    pairBytes = Math.max(pairBytes,size([...joint.values()]));
  }
}
assert.ok(single>0 && single<=SKILL_PRELOAD_LIMITS.maxResources && pair<=HANDOFF_IMAGES);
assert.ok(singleBytes<=SKILL_PRELOAD_LIMITS.maxBytes && pairBytes<=SKILL_PRELOAD_LIMITS.maxBytes);
console.log({maps:fields.length,loadouts:Object.keys(roles).length,single,singleBytes,pair,pairBytes});
