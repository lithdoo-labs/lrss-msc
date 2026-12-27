import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDropField,spawnDrops,stepDrops,dropPose,pickupCandidate,DROP_ART} from '../../src/simulation/drops/field-drops.mjs';
import {MESO_BOMB,armBomb,bombDamage,bombRows,bombTargets,pickpocket} from '../../src/simulation/skills/meso-skills.mjs';
import {resolveTargets} from '../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';
import {pickpocketStatus} from '../../src/presentation/settings/pickpocket.mjs';
import {canRepeatCommand} from '../../src/simulation/skills/cast-admission.mjs';

const player = {worldX:0,worldY:0};
const source = {x:0,y:0};
const floor = [{id:1,x1:-500,x2:500,y1:0,y2:0,layer:1,platform:1}];
const money = (x,y=-12,overrides={}) => ({art:'09000000',mode:2,ground:{x,y:y+12,layer:1,platform:1},...overrides});
const field = (...items) => spawnDrops(createDropField(),floor,{source,items});

test('Only positive dagger lines roll. Chances, appearances and admitted batches replay without mutation',()=>{
  const empty=createDropField();
  const six=Array(6).fill(3);
  const draw=(id,damage,chance=60)=>pickpocket(empty,floor,id,damage,source,chance,1522);
  assert.equal(draw(MESO_BOMB,six),empty);
  assert.equal(draw('4001003',six),empty);
  assert.equal(draw('4211002',[0]).items.length,0);
  assert.equal(draw('4211002',[1],100).items.length,1);
  const result=draw('4201005',six);
  assert.deepEqual(draw('4201005',[0,3,3,3,0,3,3,0,3]),result);
  assert.equal(result.items.length,3);
  assert.deepEqual(empty,createDropField());
  const all=draw('4201005',six,100);
  assert.equal(all.items.length,6);
  assert.ok(all.items.every(d=>d.appear===30 && d.state==='waiting' && d.center.x===0 && !('amount' in d)));
  assert.deepEqual(new Set(draw('4201005',Array(32).fill(1),100).items.map(d=>d.art)),new Set(Object.keys(DROP_ART)));
  assert.equal(armBomb(all,player,'right'),null);
  assert.equal(canRepeatCommand({kind:'attack',skillId:MESO_BOMB}),false);
});

test('The cast uses grounded owner centers with half-open mirrored bounds, preserving entry order',()=>{
  const scene=field(money(-301),money(-300),money(-1),money(0),money(299),money(300),
    money(30,-120),money(30,-121),money(30,49),money(30,50),money(0,0,{owner:'other'}));
  assert.deepEqual(armBomb(scene,player,'left').centers,scene.items.slice(1,3).map(d=>d.center));
  assert.deepEqual(armBomb(scene,player,'right').centers,[3,4,6,8].map(i=>scene.items[i].center));
  const crowded=field(...Array.from({length:21},(_,i)=>money(i)));
  const {centers,field:reserved}=armBomb(crowded,player,'right');
  assert.equal(centers.length,20);
  assert.deepEqual(centers.map(p=>p.x),Array.from({length:20},(_,i)=>i));
  assert.equal(pickupCandidate(reserved,player).id,21);
  assert.equal(crowded.items[0].state,'grounded');
});

test('West takes one before reservation. A batch emits a single Hit after 655 ms and fades independently',()=>{
  const {field:scene}=stepDrops(field(money(0),money(10),money(15)),20,{player,pickup:true});
  const bomb=armBomb(scene,player,'right');
  assert.deepEqual(bomb.centers.map(p=>p.x),[10,15]);
  assert.equal(pickupCandidate(bomb.field,player),undefined);
  const before=stepDrops(bomb.field,655,{player,pickup:true});
  assert.deepEqual(before.events,[]);
  assert.equal(before.field.items[1].state,'reserved');
  const blast=stepDrops(before.field,5,{player});
  assert.equal(blast.events.length,1);
  assert.equal(blast.events[0].clip,'hit4211006');
  assert.deepEqual(stepDrops(before.field,5,{player}),blast);
  const item=blast.field.items[1];
  assert.equal(item.state,'exploding');
  assert.ok(item.variant>=0 && item.variant<9);
  const pose=ms=>dropPose(item,item.started+ms);
  assert.deepEqual([0,149,150,270,390].map(t=>pose(t).frame),[0,0,1,2,3]);
  assert.deepEqual([pose(0).x,pose(0).y,pose(450).alpha],[10,-12,127]);
  const tail=stepDrops(blast.field,509);
  assert.equal(tail.field.items.length,2);
  assert.deepEqual(tail.events,[]);
  assert.equal(stepDrops(tail.field,1).field.items.length,0);
});

test('Six receivers, 15 contributing positions and five display rows have independent caps',()=>{
  const centers=Array.from({length:20},(_,i)=>({x:i<15 ? 0 : 150,y:0}));
  const mob=(key,x)=>({key,alive:true,active:true,spawnedAt:1,body:{left:x,right:x+1,top:0,bottom:8}});
  const roster=[mob('edge',50),{...mob('immune',0),invincible:true},mob('late',150),
    ...Array.from({length:7},(_,i)=>mob('m'+i,0))];
  const locked=bombTargets(centers,roster);
  assert.deepEqual(locked.map(t=>t.key),['late','m0','m1','m2','m3','m4']);
  assert.deepEqual(bombDamage(locked[0].mask,()=>1),[]);
  const raw=bombDamage(locked[1].mask,i=>i+1);
  assert.deepEqual(bombRows(raw),[18,21,24,27,30]);
  assert.deepEqual(bombRows(Array(15).fill(200)),Array(5).fill(600));
  assert.deepEqual(bombRows([0,1,2,3,4,5]),[5,1,2,3,4]);
  const current=[mob('late',150),mob('m0',400),{...mob('m1',0),spawnedAt:2},
    {...mob('m2',0),invincible:true},{...mob('m3',0),alive:false},mob('new',0)];
  const hits=resolveTargets({id:MESO_BOMB},current,()=>1,locked);
  assert.deepEqual(hits.map(t=>[t.key,t.damage.length]),[['m0',15]]);
});

test('The status uses sixteen 11250 ms steps, survives a paused clock and vanishes at zero',()=>{
  const updates=[];
  const status=pickpocketStatus({emit:({data})=>updates.push([data.step,data.seconds])});
  for (const ms of [180000,180000,168750,168749,11250,1,0,0]) status({durationMs:180000},ms);
  assert.deepEqual(updates,[[15,180],[15,169],[14,169],[1,12],[0,1],[0,0]]);
});
