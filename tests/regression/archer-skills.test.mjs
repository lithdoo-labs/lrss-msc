import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {RAIN, STRAFE, PULSE, HURRICANE, bowSpec, bowSupported, pulsePush} from '../../src/simulation/skills/bow.mjs';
import {canRepeatCommand} from '../../src/simulation/skills/cast-admission.mjs';
import {lineInterval} from '../../src/simulation/skills/skill-timing.mjs';
import {planThrow,enqueueThrow,stepThrows} from '../../src/simulation/skills/throwing.mjs';
import {projectileTrack} from '../../projects/world-travel/systems/adventure-map/presentation/combat/attack-feedback-projection.mjs';
import {skillLimit} from '../../projects/boss-battle/systems/boss-map/deck.mjs';
import {isMagicSource} from '../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';
import {admitSkill,initialSkills,stepSkills} from '../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';
import {resolveTargets} from '../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';
import {hitEffects} from '../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs';

const data = JSON.parse(readFileSync(new URL('../../docs/acceptance/evidence/archer/cms079.json',import.meta.url)));
const origin = {worldX:0,worldY:0,grounded:true,facing:'right',simulationTimeMs:0};
const melee = ['swingT1','swingT3','proneStab'].map(action=>({action,...data.afterimage[0][action],durationMs:800,atMs:450}));
const skill = id => {
  const {last,specialParams} = data.skills[id];
  return {id,throwing:bowSpec(id,last,420,melee,specialParams),action:'shoot1',nodes:[{atMs:450}],
    level:last,body:{durationMs:800},effectEndMs:800};
};
const mob = (x,y=-28,key='m')=>({key,worldX:x,worldY:y+28,active:true,alive:true,spawnedAt:1,
  body:{left:x,right:x+1,top:y,bottom:y+1}});
const plan = (id,targets=[],facing='right',prone=false)=>planThrow(id,skill(id).throwing,origin,facing,targets,prone);
const queue = (id,targets)=>enqueueThrow(null,plan(id,targets),1,450);

test('Bow starts require support, share physical classification and obey field limits only for Dragon Pulse',()=>{
  assert.ok(bowSupported(origin));
  assert.ok(bowSupported({medium:'water'}));
  assert.ok(!bowSupported({grounded:true,mode:'climb'}));
  const deck={mapId:'200090010',mapEnvironment:{fieldLimit:258}};
  assert.equal(skillLimit(deck,PULSE),256);
  assert.equal(skillLimit({...deck,mapId:'another'},PULSE),258);
  for (const id of [RAIN,STRAFE,PULSE,HURRICANE]) {
    assert.equal(isMagicSource(id),false);
    assert.equal(canRepeatCommand({kind:'attack',skillId:id}),id!==HURRICANE);
    const state=initialSkills();
    assert.equal(admitSkill(state,skill(id),{...origin,grounded:false},0,[]),state);
    assert.equal(admitSkill(state,skill(id),origin,2,[])===state,id===PULSE);
  }
});

test('Arrow Rain locks up to six on either side, independent of the six cosmetic waves and the body end',()=>{
  const targets=[-211,-210,-20,0,20,105,209,210].map((x,i)=>mob(x,0,i));
  for (const facing of ['left','right']) {
    const row=plan(RAIN,targets,facing);
    assert.equal(row.range,210);
    assert.equal(row.melee,undefined);
    assert.deepEqual(row.locks.map(l=>l.key),[1,2,3,4,5,6]);
    assert.ok(row.locks.every(l=>l.dueMs===400));
  }
  assert.equal(plan(RAIN,[mob(0,-101),mob(0,100)]).locks.length,0);
  assert.equal(stepThrows(queue(RAIN,[]),460,[]).next.shots.length,0);
  let q=queue(RAIN,targets), hit=0, peak=0;
  for (let time=20;time<=1120;time+=20) {
    const {next,impacts}=stepThrows(q,20,targets);
    if (impacts.length) {
      assert.equal(time,860);
      hit+=impacts[0].locks.length;
    }
    peak=Math.max(peak,next?.shots.length??0);
    if (!next) break;
    for (const shot of next.shots) assert.ok(Number.isFinite(shot.worldX) && Number.isFinite(shot.worldY));
    assert.equal(new Set(next.shots.map(s=>s.index)).size,next.shots.length);
    q=next;
  }
  assert.deepEqual([hit,peak],[6,16]);
});

test('Strafe selects one strip, close or prone attacks swing once, four arrows use separate 60 ms offsets',()=>{
  for (const id of [PULSE,STRAFE,HURRICANE]) {
    assert.equal(plan(id,[mob(29)]).melee.action,'swingT1');
    assert.equal(plan(id,[mob(29)]).count,1);
    assert.equal(plan(id,[mob(45,-4)],'right',true).action,'proneStab');
    assert.equal(plan(id,[mob(30)]).action,'shoot1');
    assert.equal(plan(id,[mob(-31)],'left').locks.length,1);
  }
  assert.ok(!plan(HURRICANE,[mob(29)]).channel);
  assert.equal(plan(STRAFE,[mob(420)]).locks.length,0);
  assert.equal(plan(STRAFE,[mob(419)]).locks.length,1);
  const targets=[mob(380,-28,'far'),mob(300,-28,'near')];
  let q=queue(STRAFE,targets);
  for (const ms of [460,60,60,60]) {
    const {next}=stepThrows(q,ms,targets);
    assert.equal(next.shots.length,(next.pending[0].ageMs-10)/60+1);
    assert.equal(next.pending[0].locks[0].key,'near');
    q=next;
  }
  assert.deepEqual(q.shots.map(s=>s.elapsedMs),[190,130,70,10]);
  assert.equal(lineInterval(STRAFE),60);
  assert.equal(lineInterval('4121007'),120);
});

test('Pulse penetrates a fixed rectangle, deduplicates multipart targets, and pushes mobile non-boss hits only',()=>{
  const targets=[mob(78,-48,1),mob(190,-7,2),mob(410,-49,3),mob(439,-8,4),mob(440,-27,5)];
  targets[0].hitBoxes=[targets[0].body,targets[0].body];
  const shot=plan(PULSE,targets);
  assert.deepEqual(shot.locks.map(l=>[l.key,l.dueMs]),[[1,72],[4,613]]);
  const near=stepThrows(enqueueThrow(null,shot,1,450),540,targets);
  assert.deepEqual(near.impacts[0].locks.map(l=>l.key),[1]);
  assert.equal(near.next.shots.length,1);
  const far=stepThrows(near.next,540,targets);
  assert.deepEqual(far.impacts[0].locks.map(l=>l.key),[4]);
  const request={id:PULSE,serial:17,lines:1,facing:'right',originX:0};
  const make = (changes,amount=1)=>resolveTargets(request,[{...targets[0],...changes}],()=>amount,shot.locks)[0];
  assert.equal(make({}).pushX,pulsePush(0,'right',78,17,0));
  assert.ok(make({}).pushX>250);
  assert.ok(pulsePush(0,'left',-78,17,0)<-250);
  for (const flags of [{boss:true},{stationary:true},{templateId:6300004},{templateId:'6400004'}])
    assert.deepEqual([make(flags).hit,make(flags).pushX],[true,0]);
  assert.equal(make({},0).pushX,0);
  assert.equal(make({spawnedAt:2}),undefined);
});

test('Hurricane releases before a due pulse, keeps old arrows and acquires a new target only on the next shot',()=>{
  const a=mob(350,-28,'a'),b=mob(260,-28,'b');
  let q=queue(HURRICANE,[a]);
  const tick=(live,held=1)=>{
    const {next,impacts}=stepThrows(q,20,live,{player:origin,held});
    q=next;
    return impacts;
  };
  for (let i=0;i<5;i++) tick([a]);
  assert.ok(!q.shots.some(s=>s.phase==='keydown'));
  tick([a],0);
  assert.deepEqual([q.channel.pulse,q.shots[0].phase],[0,'keydownend']);
  q=enqueueThrow(q,plan(HURRICANE,[a]),2,450);
  for (let i=0;i<6;i++) tick([a],2);
  for (let i=0;i<6;i++) tick([b],2);
  assert.deepEqual(q.pending.map(r=>[r.pulse,r.locks[0].key]),[[1,'a'],[2,'b']]);
  const hits=[];
  while (q) hits.push(...tick([b],0).flatMap(i=>i.locks.map(l=>l.key)));
  assert.deepEqual(hits,['a','b']); // Delivery rechecks each lock against the live incarnation.
  q=queue(HURRICANE,[a]);
  for (let i=1;i<=49;i++) {
    tick([a]);
    assert.equal(q.shots.find(s=>s.phase==='keydown')?.elapsedMs,i<48 ? undefined : i*20-960);
    assert.equal(q.channel.pulse,Math.floor(i/6));
  }
});

test('Hurricane consumes a zero-flight contact once on the exact release step in both directions',()=>{
  for (const facing of ['right','left']) {
    const live=[mob(facing==='right'?30:-31)];
    const shot=plan(HURRICANE,live,facing);
    assert.equal(shot.locks[0].dueMs,0);
    let q=enqueueThrow(null,shot,1,450);
    const times=[];
    for (let ms=20;ms<=460;ms+=20) {
      const {next,impacts}=stepThrows(q,20,live,{player:origin,held:ms<=120?1:undefined});
      for (const impact of impacts) {
        times.push(ms);
        assert.equal(impact.locks.length,1);
      }
      q=next;
      if (!q) break;
    }
    assert.deepEqual(times,[120]);
    assert.equal(q,null);
  }
});

test('Travel never recreates retired Render keys as falling arrows or sustained missiles reuse lanes',()=>{
  const clip={frames:[{durationMs:100}]};
  const track={clip,durationMs:100};
  for (const id of [HURRICANE,RAIN]) {
    const content={skills:{[id]:{effects:{ball:track,keydown:track,keydownend:track}}}};
    const targets=[mob(id===RAIN ? 120 : 418)];
    let q=queue(id,targets),active=new Set();
    const seen=new Set();
    for (let elapsed=20;q && elapsed<4500;elapsed+=20) {
      q=stepThrows(q,20,targets,{player:origin,held:elapsed<=3600 ? 1 : undefined}).next;
      const current=new Set();
      for (const shot of q?.shots??[]) {
        const {key}=projectileTrack(shot,content,1);
        assert.ok(!current.has(key) && (active.has(key) || !seen.has(key)),key);
        seen.add(key);
        current.add(key);
      }
      active=current;
    }
    assert.equal(seen.size,id===HURRICANE ? 32 : 48);
  }
});

test('Boss Battle holds Hurricane for a minute without repeating the cast or overflowing the shot lanes',()=>{
  const target=mob(419);
  let state=admitSkill(initialSkills(),skill(HURRICANE),origin,0,[target]);
  const requests=[], combat={receivers:[target],evaluate:()=>7};
  for (let i=0;i<3000;i++) {
    state=stepSkills(state,origin,1,20,requests,combat);
    const lanes=state.volleys.shots.filter(s=>!s.phase).map(s=>s.index);
    assert.equal(new Set(lanes).size,lanes.length);
    assert.ok(lanes.every(i=>i<8));
  }
  assert.equal(state.volleys.channel.pulse,500);
  assert.equal(state.activeCast.serial,1);
  state={...state,activeCast:null};
  for (let i=0;i<32;i++) state=stepSkills(state,origin,1,20,requests,combat);
  assert.equal(requests.length,500);
  assert.equal(new Set(requests.map(r=>r.nodeIndex)).size,500);
  assert.ok(requests.every(r=>r.magic===false && r.targets[0].damage[0]===7));
  assert.equal(state.volleys,null);
  const set={tracks:[{id:'hit'+HURRICANE,endMs:300}],definitions:{[HURRICANE]:skill(HURRICANE)}};
  const flashes=hitEffects(state,set,requests.at(-1),{mobs:[target]});
  assert.equal(flashes.effects.length,1);
});
