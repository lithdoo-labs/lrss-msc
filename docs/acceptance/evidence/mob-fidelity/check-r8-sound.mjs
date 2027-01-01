// Verify references and actual routing of all five inferred clips. No playback.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAudio} from '../../../../projects/world-travel/systems/adventure-map/presentation/audio/scene-audio.mjs';
import {collectSounds} from '../../../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs';
const {content}=await readInstalledBundle(process.argv[2]);
const read=(ns,key)=>decodeEntry(content.find(e=>e.namespace===ns&&e.key===key));
const plan=read('struct.AdventureAudioPlan','default'),field=read('struct.AdventureFieldPlan','map230030200');
const tid='9410051',epoch=11;
const clips=['Attack1','CharDam1','Damage','Die','Skill1'];
assert.deepEqual(Object.keys(plan.mobs[tid]).sort(),clips);
assert.deepEqual(plan.mobs[tid],plan.mobs['8150100']);
assert.ok(field.mobPlan.placements.some(p=>p.templateId===tid));
const scene=prepareAudio(plan,field,epoch),p={worldX:0,worldY:0};
const mob={instanceId:'shark',templateId:tid,placementId:'shark',motion:{kind:'free',...p},
  skill:{cast:{ageMs:0,serial:2}},action:'skill1'};
const runtime={mobs:[mob],plan:{placements:[mob]}};
const hit={kind:'damage',amount:1,eventId:'11:1',targetInstanceId:'shark',castSerial:1,melee:true};
const incoming={...hit,sourceInstanceId:'shark',sourceKind:'ordinary',action:'attack1'};
const events=[];
for(const input of [{starts:[incoming]}, {incoming},{outgoing:{outcomes:[hit]}},
  {outgoing:{outcomes:[hit],settlements:[{...hit,lethal:true}]}},{skills:true}])
  collectSounds(events,scene,runtime,p,input);
mob.skill.cast.ageMs=20;
collectSounds(events,scene,runtime,p,{incoming:{...incoming,kind:'miss',amount:0},skills:true});
assert.deepEqual(events.map(e=>e.data.clip),clips);
for(const {data:{clip},targetKey} of events) {
  const group=clip==='CharDam1'?'character':'mob';
  assert.equal(targetKey,['audio',group,tid,epoch].join(':'));
  const ref=scene.mixer.children.find(c=>c.key===targetKey).data.clips[clip];
  assert.equal(ref.key,plan.resources[plan.mobs['8150100'][clip]].key);
  assert.equal(content.filter(e=>e.namespace===ref.namespace&&e.key===ref.key&&e.body).length,1);
}
console.log(field.mapId,tid,clips,'5 routed once, miss and second skill frame silent');
