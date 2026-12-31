import test from 'node:test';
import assert from 'node:assert/strict';
import {planThrow,enqueueThrow,stepThrows,throwHit,throwAnchor} from '../../src/simulation/skills/throwing.mjs';
import {startPartner, endPartner, transferPartner, stepPartner, partnerFrame, partnerDamage} from '../../src/simulation/skills/shadow-partner.mjs';
import {pickpocketStatus} from '../../src/presentation/settings/pickpocket.mjs';
import {visualAttrs} from '../../src/presentation/projection/visual-delta.mjs';
import {rayContact} from '../../src/simulation/skills/ray.mjs';
import {collectSounds} from '../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs';

const origin={worldX:0,worldY:100};
const triple={mode:'single',actions:['swingO1','swingO2','swingO3'],range:400,start:65,y:-28,count:3,limit:1,melee:[
  {action:'stabO1',lt:[-84,-30],rb:[-20,-15],durationMs:699,atMs:305},
  {action:'stabO2',lt:[-83,-30],rb:[-12,-16],durationMs:699,atMs:305},
  {action:'proneStab',lt:[-74,-11],rb:[-15,1],durationMs:612,atMs:262},
]};
const avenger={...triple,mode:'pierce',actions:['avenger'],top:-64,bottom:9,count:1,limit:6,
  hitStart:0,melee:triple.melee.filter(pose=>pose.action==='proneStab')};
function mob(x,key=String(x)) {
  const body={left:x-10,right:x+10,top:45,bottom:100};
  return {key,spawnedAt:1,worldX:x,worldY:100,body,hitBoxes:[body,body]};
}

for (const [facing,d] of [['left',-1],['right',1]]) {
  test('Triple Throw uses one aim, three launches and a single settlement facing '+facing,()=>{
    const target=mob(265*d);
    const plan=planThrow('4121007',triple,origin,facing,[mob(365*d),target]);
    assert.equal(plan.locks.length,1);
    assert.deepEqual(plan.end,{x:265*d,y:72});
    assert.equal(plan.durationMs,300);
    const start=enqueueThrow(null,plan,1,393);
    for (const [i,y] of [65,72,79].entries()) {
      const shot=stepThrows(start,543+i*120,[target]).next.shots.find(s=>s.index===i);
      assert.deepEqual([shot.worldX,shot.worldY],[165*d,y]);
    }
    const parent={...target,worldX:305*d};
    assert.equal(stepThrows(start,543,[parent]).next.shots[0].worldX,205*d);
    assert.equal(stepThrows(start,543,[{...parent,spawnedAt:2}]).next.shots[0].worldX,165*d);
    const events=[],sounds=[];
    let queue=start;
    for(let time=20;queue;time+=20) {
      const {next,impacts}=stepThrows(queue,20,[target]);
      for (const {clip} of next?.cues ?? []) sounds.push([clip,time]);
      for (const {locks,row} of impacts) events.push([time,locks.length,row.count]);
      queue=next;
    }
    assert.deepEqual(events,[[700,1,3]]);
    assert.deepEqual(sounds,[['clawAttack',400],['clawAttack2',400],['clawAttack2',520],['clawAttack2',640]]);
  });

  test('Triple Throw still checks the short stab first and both attacks stab when prone facing '+facing,()=>{
    const target=mob(d*52);
    assert.equal(rayContact(0,72,facing,400,[target.body]).distance,50);
    assert.equal(rayContact(0,72,facing,400,[target.body],65),null);
    const close=planThrow('4121007',triple,origin,facing,[mob(d*265),target]);
    assert.equal(close.melee.action,'stabO1');
    assert.equal(close.count,1);
    const tick=stepThrows(enqueueThrow(null,close,1,393),320,[target]);
    assert.deepEqual(tick.next.shots,[]);
    assert.equal(tick.impacts[0].locks[0].key,target.key);
    for(const spec of [triple,avenger]) {
      assert.equal(planThrow('skill',spec,origin,facing,[],true).melee.action,'proneStab');
      assert.ok(!planThrow('skill',spec,origin,facing,[mob(d*75)]).melee);
    }
  });

  test('Avenger hits up to the feet on release without moving the star or hitting behind '+facing,()=>{
    const near=mob(d*52,'near'), far=mob(d*265,'far');
    const wide=mob(d*65,'wide'), split=mob(d*200,'split');
    split.hitBoxes.push(near.body);
    const targets=[mob(-10*d,'behind'),far,near,mob(0,'feet'),wide,wide,split,mob(75*d,'edge'),mob(32*d,'seventh')];
    const plan=planThrow('4111005',avenger,origin,facing,targets);
    assert.equal(plan.action,'avenger');
    assert.ok(!plan.melee);
    assert.deepEqual(plan.locks.map(l=>[l.key,l.dueMs]),[
      ['far',300],['near',0],['feet',0],['wide',0],['split',0],['edge',15],
    ]);
    const queue=enqueueThrow(null,plan,1,629);
    assert.deepEqual(stepThrows(queue,628,targets).impacts,[]);
    const {next,impacts}=stepThrows(queue,629,targets);
    assert.deepEqual(next.shots.map(s=>[s.worldX,s.worldY]),[[65*d,72]]);
    assert.deepEqual(impacts[0].locks.map(l=>l.key),['near','feet','wide','split']);
    const rest=stepThrows(next,300,targets);
    assert.deepEqual(rest.impacts[0].locks.map(l=>l.key),['far','edge']);
    assert.deepEqual(planThrow('4111005',avenger,origin,facing,[mob(410*d)]).locks,[]);
  });
}

test('Each attack keeps one reproducible pose throughout its flight',()=>{
  assert.deepEqual([0,1,2,3].map(i=>planThrow('4121007',triple,origin,'right',[],false,i).action),
    ['swingO1','swingO2','swingO3','swingO1']);
  assert.equal(planThrow('4121007',triple,origin,'right',[mob(50)],false,1).action,'stabO2');
});

test('Avenger keeps the first six receivers, hits in flight order and never redirects',()=>{
  const targets=[365,115,215,265,265,320,90].map((x,i)=>mob(x,String(i)));
  const plan=planThrow('4111005',avenger,origin,'right',targets);
  assert.deepEqual(plan.locks.map(l=>l.dueMs+629),[1079,704,854,929,929,1011]);
  assert.deepEqual(plan.end,{x:400,y:72});
  let queue=enqueueThrow(null,plan,1,629);
  const batches=[];
  for(let at=1;queue;at++) {
    const {next,impacts}=stepThrows(queue,1,[mob(95,'new')]);
    assert.equal(next?.shots.length ?? 0,at>=629 && at<1131 ? 1 : 0);
    for (const {locks} of impacts) batches.push([at,...locks.map(l=>l.key)]);
    queue=next;
  }
  assert.deepEqual(batches,[[704,'1'],[854,'2'],[929,'3','4'],[1011,'5'],[1079,'0']]);
});

test('A high aim separates visual flight from horizontal impact and clamps only the flash',()=>{
  const target=mob(265);
  Object.assign(target.body,{top:2,bottom:22});
  const plan=planThrow('4121007',triple,origin,'right',[target]);
  assert.deepEqual(plan.end,{x:265,y:21});
  assert.equal(plan.durationMs,309);
  assert.equal(plan.locks[0].dueMs,300);
  assert.deepEqual(throwAnchor(throwHit(plan.locks[0],2,3),265,100,target.body),{worldX:265,worldY:22});
});

test('An empty volley outlives its body and coexists with the next one',()=>{
  const plan=planThrow('4121007',triple,origin,'right',[]);
  const first=stepThrows(enqueueThrow(null,plan,1,393),700,[]).next;
  const queue=enqueueThrow(first,plan,2,393);
  const tick=stepThrows(queue,400,[]);
  assert.deepEqual(tick.next.shots.map(s=>[s.serial,s.index]),[[1,2],[2,0]]);
  assert.deepEqual(tick.impacts,[]);
  assert.deepEqual(stepThrows(queue,400,[]),tick);
  const tail=stepThrows(tick.next,340,[]).next;
  assert.equal(stepThrows(tail,400,[]).next,null);
});

test('Travel preserves the silent MISS between two skill hits',()=>{
  const sound={cue:(_group,_actor,clip,serial)=>[clip,serial]};
  const rows=[101,0,315].map((amount,i)=>({perLineSound:true,amount,skillId:'4121007',
    eventId:'1:'+(i+1),kind:amount ? 'damage' : 'miss'}));
  const cues=[];
  for (let ms=0;ms<=240;ms+=20) {
    const numbers=rows.map((outcome,i)=>({outcome,ageMs:ms-i*120}));
    collectSounds(cues,sound,{mobs:[]},origin,{outgoing:{outcomes:ms ? [] : rows},numbers});
    assert.equal(cues.length,ms<240 ? 1 : 2);
  }
  assert.deepEqual(cues,[['hit4121007','1:1'],['hit4121007','1:3']]);
});
const spec = {rank:30,level:{x:80,y:50},poses:{avenger:[3,4,5],stand1:[6,7,8]},deadStart:34};
const right = {...origin,facing:'right'};
const bodyAttrs = {action:'avenger','frame-index':'2','elapsed-ms':'691',facing:'right',opacity:'128'};

test('Shadow Partner follows the displayed frame and eases only its relative offset',()=>{
  const first = startPartner(spec,7);
  const moving = stepPartner(first,100,right);
  assert.equal(moving.dx,-15);
  const reversed = stepPartner(moving,100,{...right,worldX:50,facing:'left'});
  assert.equal(reversed.dx,7.5);
  const left = stepPartner(reversed,100,{...right,worldX:110,facing:'left'});
  assert.equal(left.dx,30);
  const climb = stepPartner(left,100,{...right,mode:'climb'});
  assert.deepEqual([climb.dx,climb.dy],[15,25]);
  const hold = stepPartner(climb,100,{...right,mode:'climb'});
  assert.deepEqual([hold.dx,hold.dy],[0,50]);
  assert.equal(stepPartner(hold,0,right),hold);
  const permanent = stepPartner(hold,360000,{...right,mode:'climb'});
  assert.equal(permanent.active,true);
  assert.equal(Object.hasOwn(permanent,'remainingMs'),false);
  assert.deepEqual([permanent.serial,permanent.dx,permanent.dy],[7,0,50]);
  const layer = partnerFrame(moving,spec,{worldX:70,worldY:80},bodyAttrs);
  assert.deepEqual(layer,{origin:{worldX:55,worldY:80},facing:'right',opacity:'128',
    timing:{'frame-index':'5','elapsed-ms':'691'}});
  const transfer = transferPartner(left);
  assert.equal(transfer.active,true);
  assert.equal(transfer.dx,0);
  assert.equal(transfer.worldX,undefined);
});

test('Shadow Partner sends one untimed badge per activation and never inherits a Pickpocket timer',()=>{
  const changes=[];
  const update=pickpocketStatus({emit:({data})=>changes.push(data)});
  const lord={id:'4111002',icon:'shadow'};
  const bandit={id:'4211003',icon:'coin',durationMs:180000};
  update(lord,0,{partner:false});
  update(lord,0,{partner:true});
  update(lord,0,{partner:true});
  assert.deepEqual(changes,[{name:'影分身',symbol:'影',icon:'shadow'}]);
  update(lord,0,{partner:false});
  update(lord,0,{});
  assert.deepEqual(changes.slice(1),[{seconds:0,step:0}]);
  update(bandit,180000,{});
  update(lord,0,{partner:true});
  update(bandit,180000,{});
  assert.deepEqual(changes.slice(2),[
    {seconds:180,step:15,icon:'coin'},changes[0],{seconds:180,step:15,icon:'coin'}]);
});

test('Manual dismissal or dispel leaves one fixed 200/120/120 ms exit and no benefit',()=>{
  const last = stepPartner(startPartner(spec,7),180001,right);
  const gone = endPartner(last);
  assert.equal(gone.active,false);
  assert.equal(endPartner(gone),gone);
  assert.deepEqual(endPartner(last),gone);
  assert.equal(transferPartner(gone),undefined);
  const changed={...right,worldX:450,facing:'left'};
  for (const [age,expected] of [[0,34],[199,34],[200,35],[319,35],[320,36],[439,36]]) {
    const layer=partnerFrame(stepPartner(gone,age,changed),spec,changed,bodyAttrs);
    assert.equal(Number(layer.timing['frame-index']),expected);
    assert.deepEqual(layer.origin,{worldX:-30,worldY:100});
  }
  assert.equal(stepPartner(gone,440,right),null);
  const reactivated = startPartner(spec,8);
  assert.equal(reactivated.serial,8);
  assert.ok(reactivated.active && !('fadeMs' in reactivated));
});

for (const [facing,d] of [['left',-1],['right',1]]) {
  test('Six releases keep the first three trajectories and a fixed offset across dismissal '+facing,()=>{
    const buff = stepPartner(startPartner(spec,1),360000,right);
    const target=mob(d*265);
    const plan=planThrow('4121007',triple,origin,facing,[target],false,0,buff);
    assert.deepEqual([plan.count,plan.baseCount,plan.durationMs,plan.partnerX,plan.partnerPercent],[6,3,300,35*d,50]);
    const volley=enqueueThrow(null,plan,2,393);
    for(const [i,dy] of [-14,0,14,28,42,56].entries()){
      const at = 393+120*i;
      const shot = t => stepThrows(volley,t,[target]).next.shots.find(s=>s.index===i);
      assert.equal(shot(at-1),undefined);
      assert.deepEqual([shot(at).worldX,shot(at).worldY],[d*(i<3?65:35),72]);
      assert.equal(shot(at+150).worldY,72+dy/2);
      assert.equal(throwHit(plan.locks[0],i,plan.baseCount).dy,dy-28);
    }
    const next=planThrow('4121007',triple,origin,facing,[],false,0,endPartner(buff));
    assert.equal(next.count,3);
    const turn=planThrow('4121007',triple,origin,d===1?'left':'right',[],false,1);
    const pending=enqueueThrow(stepThrows(volley,700,[target]).next,turn,3,393);
    const shots=stepThrows(pending,420,[target]).next.shots;
    assert.ok(shots.some(s=>s.serial===2 && s.index===5 && s.facing===facing));
    assert.ok(shots.some(s=>s.serial===3 && s.index===0 && s.facing!==facing));
  });
}

test('Two piercing stars keep six unique targets, their own spin phases and one release sound per star',()=>{
  const partner = startPartner(spec,1);
  const group = [365,165,315,115,265,215,90].map(x=>mob(x));
  const plan = planThrow('4111005',avenger,origin,'right',group,false,0,partner);
  assert.equal(plan.count,2);
  assert.deepEqual(plan.locks.map(l=>l.key),group.slice(0,6).map(m=>m.key));
  const queue = enqueueThrow(null,plan,2,629);
  const next = stepThrows(queue,749,group).next;
  assert.deepEqual(next.shots.map(s=>s.elapsedMs),[120,0]);
  assert.equal(next.shots[1].worldX,35);
  assert.deepEqual(next.cues.map(c=>c.clip),['clawAttack','clawAttack2','clawAttack2']);
  const data={clip:{rotatePeriod:400}};
  const old={tag:'ms-effect',attrs:{'frame-index':'0','elapsed-ms':'0'},data};
  const attrs={...old.attrs,'elapsed-ms':'120'};
  assert.equal(visualAttrs(old,attrs,data),attrs);
  const close=planThrow('4111005',avenger,origin,'right',[mob(50)],false,0,partner);
  assert.equal(close.partnerPercent,50);
  assert.equal(close.count,2);
  assert.equal(close.locks[0].dueMs,0);
  const stab=planThrow('4121007',triple,origin,'right',[mob(50)],false,0,partner);
  assert.equal(stab.partnerPercent,80);
  assert.equal(stab.count,2);
  const hit=stepThrows(enqueueThrow(null,stab,1,393),320,group);
  assert.deepEqual(hit.next.shots,[]);
  assert.equal(hit.impacts.length,1);
});

test('Copy each admitted amount once, preserving failed gates and the minimum on success',()=>{
  const base=[101,206,315];
  const all=[...base,...base.map(n=>partnerDamage(n,50))];
  assert.deepEqual(all,[101,206,315,50,103,157]);
  assert.equal(all.reduce((a,b)=>a+b),932);
  assert.deepEqual(base.map((n,i)=>partnerDamage(n,50,i!==1)),[50,0,157]);
  assert.deepEqual([0,1,2].map(n=>partnerDamage(n,50,true)),[1,1,1]);
  assert.equal(partnerDamage(0,50,false),0);
  assert.equal(partnerDamage(101,80,true),80);
});
