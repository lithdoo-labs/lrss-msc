// Only the 3 recovered WT events. Decode offline without playing any sounds.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {launchChromium} from '../../../../src/presentation/components/cms-actor/test/harness.mjs';
import {soundBytes} from '../../../../src/presentation/components/ms-audio/src/ms-audio-mixer.mjs';
import {prepareAudio} from '../../../../projects/world-travel/systems/adventure-map/presentation/audio/scene-audio.mjs';
import {collectSounds} from '../../../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs';

const {content}=await readInstalledBundle(process.argv[2]);
const get=(ns,key)=>content.find(e=>e.namespace===ns&&e.key===key);
const plan=JSON.parse(Buffer.from(get('struct.AdventureAudioPlan','default').body,'base64'));
assert.equal(plan.mobs['6130200'].CharDam1,plan.mobs['6230300'].CharDam1);
assert.equal(content.filter(e=>e.mime==='audio/wav').length,2);
// r8 additionally admits the five reviewed shark aliases.
const shark = plan.mobs['9410051'];
if (shark && Object.keys(shark).length) {
  assert.deepEqual(Object.keys(shark).sort(),['Attack1','CharDam1','Damage','Die','Skill1']);
  assert.deepEqual(shark,plan.mobs['8150100']);
}
const sources=new Map([
  ['6130200',[24476,'812170c4cb375d6952b61411fbab35342f5fded93b6f92ce0a7fcf9dd6652ff8']],
  ['8141300',[47482,'326338ea090fdaf3948096cdcd8d97806e110e71414058114413f64fb9c9d30a']],
]);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const browser=await launchChromium();
try {
  const page=await browser.newPage();
  for (const tid of ['6130200','6230300','8141300']) {
    const death=tid==='8141300',clip=death?'Die':'CharDam1';
    const field=decodeEntry(get('struct.AdventureFieldPlan',death?'map230040200':'map220060000'));
    assert.ok(field.mobPlan.placements.some(p=>p.templateId===tid));
    const scene=prepareAudio(plan,field,7), p={worldX:0,worldY:0};
    const mob={instanceId:'a',placementId:'a',templateId:tid,motion:{kind:'free',...p}};
    const runtime={mobs:[mob],plan:{placements:[mob]}};
    const hit={kind:'damage',amount:1,eventId:'7:1',targetInstanceId:'a',castSerial:1};
    const incoming={...hit,sourceInstanceId:'a',sourceKind:'ordinary',action:'attack1'};
    const batch=[];
    collectSounds(batch,scene,runtime,p,death?
      {outgoing:{outcomes:[hit],settlements:[{...hit,lethal:true}]}}:{incoming});
    collectSounds(batch,scene,runtime,p,{incoming:{...incoming,kind:'miss',amount:0}});
    assert.deepEqual(batch.map(c=>c.data.clip),[clip]);
    const ref=plan.resources[plan.mobs[tid][clip]];
    assert.ok(scene.mixer.children.some(c=>c.key===batch[0].targetKey&&c.data.clips[clip].key===ref.key));
    const e=get(ref.namespace,ref.key);
    assert.equal(e.mime,'audio/wav');
    const bytes=await soundBytes({async resource(){return {...e,bytes:Buffer.from(e.body,'base64'),contentVersion:'sha256:'+sha(Buffer.from(e.body,'base64'))};}},ref,true);
    const [frames,sourceHash]=sources.get(tid==='6230300'?'6130200':tid);
    assert.equal(sha(bytes.subarray(44)),sourceHash);
    const decoded=await page.evaluate(async b64=>{
      const context=new OfflineAudioContext(2,1,44100);
      const data=await context.decodeAudioData(Uint8Array.from(atob(b64),ch=>ch.charCodeAt(0)).buffer);
      return [data.sampleRate,data.numberOfChannels,data.length];
    },e.body);
    assert.deepEqual(decoded,[44100,2,frames]);
    console.log(tid,clip,decoded);
  }
} finally {await browser.close();}
