import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareAudio, emitSounds} from '../presentation/audio/scene-audio.mjs';
import {collectSounds} from '../presentation/audio/combat-audio.mjs';
import {compressFields, decodeEntry} from '../../../scripts/test-hub/field-codec.mjs';
import {unpackField} from '../map/field-record.mjs';

const plan = {maps:{1:'a',2:'a',3:'b'},resources:{a:{key:'one'},b:{key:'two'}},skills:{5121003:'a'},
  mobs:{100:{Attack1:'a',Damage:'a',Die:'b',CharDam1:'a',Skill1:'b'}}};
const field = mapId => ({mapId,mobPlan:{templates:[{templateId:'100'}]}});
const scene = prepareAudio(plan,field(1),7);

test('music survives same-track transitions, while player and monster sounds change identity', () => {
  const next = prepareAudio(plan,field(2),8);
  const changed = prepareAudio(plan,field(3),9);
  assert.equal(scene.mixer.key, next.mixer.key);
  assert.equal(scene.mixer.children[0].data.followScene,true);
  assert.ok(scene.mixer.children.slice(1).every(child => !child.data.followScene));
  assert.deepEqual(scene.mixer.children[0],next.mixer.children[0]);
  assert.notDeepEqual(next.mixer.children[0].data,changed.mixer.children[0].data);
  assert.equal(scene.mixer.children.length,4);
  assert.notEqual(scene.cue('skill','player','5121003',1).targetKey,next.cue('skill','player','5121003',1).targetKey);
  assert.equal(scene.cue('mob','100','missing',1),null);
  assert.equal(prepareAudio(null,field(3),1),null);
});

test('combat filters misses and contact, replaces simultaneous damage with death, and separates mob instances', () => {
  const mobs = ['a','b'].map(instanceId=>({instanceId,templateId:'100',placementId:instanceId,
    motion:{kind:'free',worldX:0,worldY:0}}));
  const runtime={mobs,plan:{placements:mobs}};
  const listener={worldX:0,worldY:0};
  const hit={kind:'damage',amount:12,eventId:'7:1',targetInstanceId:'a'};
  const incoming={...hit,sourceInstanceId:'a',sourceKind:'ordinary',action:'attack1'};
  const batch = [];
  collectSounds(batch,scene,runtime,listener,{outgoing:{outcomes:[hit,{...hit,kind:'miss',amount:0,eventId:'7:2'},
    {...hit,targetInstanceId:'b',eventId:'7:3'}],settlements:[{...hit,lethal:true,castSerial:1}]},
    starts:mobs.map(m=>({sourceInstanceId:m.instanceId,castSerial:2,action:'attack1'})),incoming});
  collectSounds(batch,scene,runtime,listener,{incoming:{...incoming,sourceKind:'contact'}});
  assert.deepEqual(batch.map(c=>c.data.clip),['Damage','Die','Attack1','Attack1','CharDam1']);
  assert.equal(new Set(batch.map(c=>c.data.eventId)).size,5);
  const sent=[];
  emitSounds({emit:cue=>sent.push(cue)},batch);
  assert.deepEqual(sent,batch);
});

test('Travel plays each phoenix attack once, independently of simultaneous crossbow sounds', () => {
  const sounds=prepareAudio({...plan,skills:{3221005:'a',cBowAttack:'a',hit3211004:'b',hit3221005:'b'}},field(1),7);
  const companion={id:'3221005',serial:8,action:'attack1',round:1,elapsedMs:0};
  const runtime={mobs:[]},batch=[];
  collectSounds(batch,sounds,runtime,{}, {companion,volleys:{cues:[{clip:'cBowAttack',serial:9}]}});
  collectSounds(batch,sounds,runtime,{}, {companion:{...companion,elapsedMs:20}});
  const outcomes=['3211004','3211004','3221005','3221005'].map((skillId,i)=>({
    castSerial:i<2 ? 9 : 8,nodeIndex:0,eventId:'7:'+i,skillId,kind:'damage',amount:42,targetInstanceId:String(i%2),
  }));
  collectSounds(batch,sounds,runtime,{}, {outgoing:{outcomes}});
  collectSounds(batch,sounds,runtime,{}, {companion:{...companion,round:2}});
  assert.deepEqual(batch.map(c=>c.data.clip),['3221005','cBowAttack','hit3211004','hit3221005','3221005']);
  assert.equal(new Set(batch.map(c=>c.data.eventId)).size,5);
});

test('Savage Blow sounds on each positive line at age zero, with no extra mob Damage', () => {
  const sound = prepareAudio({...plan,skills:{4201005:'a',hit4201005:'b'}},field(1),7);
  const listener = {worldX:0,worldY:0};
  const mob = {instanceId:'a',placementId:'a',templateId:'100',motion:{kind:'free',...listener}};
  const runtime = {mobs:[mob],plan:{placements:[mob]}};
  const player = sound.mixer.children.find(n=>n.data.clips?.hit4201005);
  assert.ok(player.data.maxVoices >= 6);
  assert.notEqual(player.key,sound.cue('skill','player','4201005',1).targetKey);
  const ids = new Set();
  function strike(castSerial,amounts,lethal=false) {
    const outcomes = amounts.map((amount,i)=>({skillId:'4201005',castSerial,nodeIndex:0,targetInstanceId:'a',
      kind:amount ? 'damage' : 'miss',amount,eventId:'7:' + (6*castSerial+i)}));
    const settlements = lethal ? [{...outcomes.at(-1),lethal}] : [];
    const heard = [];
    for (let ms=0;ms<=800;ms+=20) {
      const numbers = outcomes.map((outcome,i)=>({outcome,ageMs:ms-120*i}));
      const cues = [];
      collectSounds(cues,sound,runtime,listener,{numbers,outgoing:ms===0 ? {outcomes,settlements} : undefined});
      for (const {data} of cues) {
        assert.ok(!ids.has(data.eventId));
        ids.add(data.eventId);
        heard.push([ms,data.clip]);
      }
    }
    return heard;
  }
  const hit = 'hit4201005';
  const all = [0,120,240,360,480,600].map(ms=>[ms,hit]);
  assert.deepEqual(strike(1,Array(6).fill(10)),all);
  assert.deepEqual(strike(2,[0,20,0,0,30,40]),[[120,hit],[480,hit],[600,hit]]);
  assert.deepEqual(strike(3,Array(6).fill(0)),[]);
  assert.deepEqual(strike(4,Array(6).fill(10),true),[all[0],[0,'Die'],...all.slice(1)]);
});

test('a monster skill sounds only on its first tick and only if the batch is published', () => {
  const mob = {instanceId:'a',templateId:'100',placementId:'a',motion:{kind:'free',worldX:0,worldY:0},
    action:'skill1',skill:{cast:{ageMs:0,serial:42}}};
  const runtime = {mobs:[mob],plan:{placements:[mob]}};
  const listener = {worldX:0,worldY:0};
  const draft = [], retry = [], sent = [];
  collectSounds(draft,scene,runtime,listener,{skills:true});
  assert.equal(draft.length,1);
  assert.equal(draft[0].data.clip,'Skill1');
  // The rejected draft is discarded. Recomputing must retain the same event identity.
  collectSounds(retry,scene,runtime,listener,{skills:true});
  mob.skill.cast.ageMs = 20;
  collectSounds(retry,scene,runtime,listener,{skills:true});
  assert.deepEqual(retry,draft);
  emitSounds({emit:cue=>sent.push(cue)},retry);
  assert.deepEqual(sent,draft);
});

test('old and compressed fields agree across Node and Worker readers, including cancellation and corruption', async () => {
  const value={mapId:'910000000',root:{text:'自由市场'}};
  const entry={namespace:'struct.AdventureFieldPlan',key:'bootstrap',body:Buffer.from(JSON.stringify(value)).toString('base64')};
  assert.deepEqual(await unpackField(value),value);
  const original = {...entry};
  compressFields([entry], true);
  compressFields([original], true);
  assert.equal(entry.body,original.body);
  const record=JSON.parse(Buffer.from(entry.body,'base64'));
  assert.equal(record.audio,true);
  assert.deepEqual(decodeEntry(entry),value);
  assert.deepEqual(await unpackField(record),value);
  await assert.rejects(unpackField(record,AbortSignal.abort()),{name:'AbortError'});
  for (const patch of [{format:'unknown'},{bytes:1},{bytes:99999999},{mapId:'222000000'},{sha256:'0'.repeat(64)}])
    await assert.rejects(unpackField({...record,...patch}));
});

test('Paladin and Hero play monster Damage only on each visible hit, never on a miss, death or expired target', () => {
  const listener={worldX:0,worldY:0};
  for (const skillId of ['1001005','1001004','1211002','1221009','1111004','1111006']) {
    const mobs=['a','b','c','d','e','f'].map(instanceId=>({instanceId,templateId:'100',placementId:instanceId,
      combat:{life:instanceId==='c'?'dying':'alive'},motion:{kind:'free',...listener}}));
    const runtime={mobs,plan:{placements:mobs}};
    const delays=['1001004','1221009','1111004'].includes(skillId)?[0]:[0,80,140,220,280,280];
    const outcomes=delays.map((delay,i)=>({skillId,castSerial:1,nodeIndex:0,targetInstanceId:mobs[i].instanceId,
      perLineSound:true,delay,kind:i===1?'miss':'damage',amount:i===1?0:12,eventId:'7:'+(i+1)}));
    const settlements=outcomes.length===1 ? [] : [{...outcomes[2],lethal:true}];
    const played=[];
    for (let ms=0;ms<=320;ms+=20) {
      if (ms===200) mobs[3].combat.life='retired';
      const numbers=outcomes.map(outcome=>({outcome,ageMs:ms-outcome.delay}));
      const cues=[];
      collectSounds(cues,scene,runtime,listener,{numbers,outgoing:ms===0?{outcomes,settlements}:undefined});
      for (const cue of cues) played.push([ms,cue.data.clip]);
    }
    assert.deepEqual(played,outcomes.length===1 ? [[0,'Damage']] :
      [[0,'Damage'],[0,'Die'],[280,'Damage'],[280,'Damage']]);
  }
});

test('Hero Final Attack plays its own impact only once on a visible positive line',()=>{
  const sound=prepareAudio({...plan,skills:{1100003:'a',hit1100003:'b'}},field(1),7);
  const listener={worldX:0,worldY:0};
  const outcome={skillId:'1100003',kind:'damage',eventId:'7:1',amount:42,perLineSound:true};
  const cues=[];
  for (const ageMs of [-20,0,20]) {
    const numbers=[{outcome,ageMs},{outcome:{...outcome,kind:'miss',amount:0,eventId:'7:2'},ageMs}];
    collectSounds(cues,sound,{mobs:[]},listener,{numbers});
  }
  assert.deepEqual(cues.map(c=>c.data.clip),['hit1100003']);
});
