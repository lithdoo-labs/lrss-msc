import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDropField, spawnDrops, stepDrops, dropPose, pickupCandidate, dropLanding, enterDropField} from '../../src/simulation/drops/field-drops.mjs';
import {projectDrops,dropVolume} from '../../src/presentation/projection/field-drops.mjs';
import {compareWorldOrder,playerWorldOrderKey,npcWorldOrderKey} from '../../src/content/map/world-order.mjs';

const source = {x:0,y:120};
const player = {worldX:20,worldY:120,height:64};
const support = (x=0,y=120) => ({x,y,layer:0,platform:1});
const coins = specs => spawnDrops(createDropField(),[],{source,items:specs.map(s=>({art:'09000000',ground:support(),...s}))});

test('projection reuses only the binding and depth of a live drop, never its clock or blast',()=>{
  const field=coins([{mode:2}]), item=field.items[0], clips={'09000000':{}}, blasts=[{}];
  const sample=(timeMs,epoch=2)=>projectDrops({...field,timeMs},clips,epoch,player,null,null,blasts);
  const start=sample(0), moving=sample(97);
  assert.equal(moving.nodes[0].data,start.nodes[0].data);
  assert.equal(moving.dynamics[0],start.dynamics[0]);
  assert.equal(start.nodes[0].attrs['frame-index'],'0');
  assert.equal(moving.nodes[0].attrs['frame-index'],'1');
  assert.equal(moving.nodes[0].attrs['elapsed-ms'],'17');
  assert.notEqual(sample(97,3).nodes[0].key,start.nodes[0].key);
  item.ground.layer++;
  assert.notEqual(sample(97).dynamics[0].orderKey.primary,start.dynamics[0].orderKey.primary);
  clips[item.art]={};
  assert.equal(sample(97).nodes[0].data.clip,clips[item.art]);
  Object.assign(item,{state:'exploding',variant:0,started:100});
  const blast=sample(250);
  assert.equal(blast.nodes[0].key,start.nodes[0].key);
  assert.equal(blast.dynamics[0].key,start.nodes[0].key);
  assert.equal(blast.nodes[0].data.presentation.effectKey,start.nodes[0].key+':hit');
  assert.equal(start.nodes[0].data.presentation.notifyReady,false);
  assert.equal(blast.nodes[0].data.presentation.notifyReady,false);
  assert.ok(blast.dynamics[0].orderKey.primary>start.dynamics[0].orderKey.primary);
  assert.equal(blast.nodes[0].data.clip,blasts[0]);
  assert.equal(blast.nodes[0].attrs['frame-index'],'1');
  assert.equal(blast.nodes[0].attrs['elapsed-ms'],'0');
});

test('D1–D5: replay every reference sample including lower landings, negative coordinates and changing pickup target', () => {
  const csv = readFileSync(new URL('../../docs/acceptance/evidence/msc-drops/motion.csv',import.meta.url),'utf8');
  const cases = {'copper-flat':[25,120], 'gold-up':[-25,35], 'note-down':[50,180],
    'bag-flat':[-25,120], 'bag-type3':[25,120]};
  let prior, field, previousTime;
  for (const row of csv.trim().split(/\r?\n/).slice(1)) {
    const [name,time,,state,,x,y,alpha,visible,sound,art,frame] = row.split(',');
    const pickup = name.startsWith('pickup');
    if (prior !== name) {
      previousTime=0;
      prior=name;
      field=coins([{ground:support(...(cases[name] ?? [0,120])),art,ownershipType:name === 'bag-type3' ? 3 : 0}]);
      if (pickup) field=stepDrops(field,1320).field;
    }
    const target = name==='pickup-moving' && Number(time)>=360 ? {worldX:70,worldY:100,height:48} : player;
    const tick=stepDrops(field,Number(time)-previousTime,{player:target,pickup:pickup && time==='0'});
    previousTime=Number(time);
    field=tick.field;
    const item=field.items[0];
    const pose=item && dropPose(item,field.timeMs,target);
    assert.equal(item?.state ?? 'empty',state,row);
    assert.equal(tick.events.map(e=>e.clip).join(),sound,row);
    assert.equal(Boolean(pose),visible==='1',row);
    if (pose) assert.deepEqual([pose.x,pose.y,pose.alpha,pose.frame].map(String),[x,y,alpha,frame],row);
  }
});

test('20ms ticks carry the 30ms remainder. Pickup ends at 700ms independently of the motion clock',()=>{
  let field=coins([{}]);
  for(let t=20;t<=1060;t+=20) {
    const next=stepDrops(field,20,{player,pickup:true});
    assert.equal(next.field.items[0].state,t<40?'waiting':t<1060?'launching':'collecting');
    assert.equal(next.events.length,Number(t===40||t===1060));
    field=next.field;
  }
  const tail=stepDrops(field,699,{player}).field;
  assert.equal(dropPose(tail.items[0],tail.timeMs,player).alpha,64);
  assert.equal(stepDrops(tail,1,{player}).field.items.length,0);
  assert.equal(stepDrops(field,1).field.items.length,0);
});

test('D2: ground interpolation, alternating batch, independent requests and fallback',()=>{
  const flat={id:3,x1:-100,x2:100,y1:120,y2:120,layer:0,platform:1};
  const batch={source,items:Array(6).fill({art:'09000001'})};
  const positions=f=>f.items.map(d=>d.ground.x);
  assert.deepEqual(positions(spawnDrops(createDropField(),[flat],batch)),[0,25,-25,50,-50,75]);
  assert.deepEqual(positions(spawnDrops(createDropField(),[{...flat,x2:10,x1:-10}],batch)),Array(6).fill(0));
  assert.equal(dropLanding([{...flat,y1:34,y2:34}],source),undefined);
  assert.equal(dropLanding([flat,{...flat,y1:35,y2:35}],source).y,35);
  assert.equal(dropLanding([{...flat,y1:80,y2:160}],source,1).y,130);
  assert.equal(spawnDrops(createDropField(),[],batch).items.length,0);
  const scene=enterDropField({batches:[1,1,2].map(mapId=>({...batch,mapId,items:batch.items.slice(0,1)}))},1,[flat]);
  assert.deepEqual(positions(scene),[0,0]);
  assert.equal(enterDropField({},1,[flat]).items.length,0);
});

test('D4: half-open boundaries, owner, arrival order, rollback and one item per press',()=>{
  const actor={...player,worldX:0};
  for(const [x,y,ok] of [[-26,120,false],[-25,120,true],[24,120,true],[25,120,false],[0,82,true],[0,81,false],[0,141,true],[0,142,false]]){
    const {field}=stepDrops(coins([{ground:support(x,y),mode:2}]),0);
    assert.equal(Boolean(pickupCandidate(field,actor)),ok);
  }
  const state=coins([{owner:'other'},{ground:support(20)},{ground:support(-5)}]);
  const take=f=>stepDrops(f,1060,{player:actor,pickup:true});
  const first=take(state);
  assert.deepEqual(first,take(state));
  assert.equal(state.items[1].state,'waiting');
  assert.equal(first.events.at(-1).id,2);
  assert.equal(pickupCandidate(first.field,actor).id,3);
  assert.equal(stepDrops(first.field,20,{player:actor,pickup:true}).events[0].id,3);
});

test('D6: strict shared 300 ms appearance gate, independent pickup, silent expiry',()=>{
  const field=coins([{}, {},{delayMs:300},{delayMs:330}]);
  assert.deepEqual(stepDrops(field,360).events.map(e=>e.atMs),[30,360]);
  const onFloor=stepDrops(field,179970).field;
  assert.equal(onFloor.items.length,4);
  const expired=stepDrops(onFloor,30,{player,pickup:true});
  assert.deepEqual(expired.field.items,[]);
  assert.deepEqual(expired.events,[]);
  const discard=coins([{mode:3}]);
  assert.equal(stepDrops(discard,30).events.length,0);
  for(const [time,alpha] of [[30,255],[540,124],[1020,2]])
    assert.equal(dropPose(stepDrops(discard,time).field.items[0],time).alpha,alpha);
  assert.equal(stepDrops(discard,1050).field.items.length,0);
});

test('D3: ground depth and scene binding stay stable while an item follows a changing body',()=>{
  const state = coins([{mode:2},{mode:2}]);
  const clips = {'09000000':{}};
  const before = projectDrops(state,clips,3,player);
  const [first,second] = before.dynamics.map(d=>d.orderKey);
  assert.equal(first.primary,-1073741824 + 29999 - 10);
  assert.ok(compareWorldOrder(first,second)<0);
  assert.ok(compareWorldOrder(playerWorldOrderKey({layer:0,zM:1,controllerFlag:1}),first)<0);
  assert.ok(compareWorldOrder(npcWorldOrderKey({...support(),sourceOrder:0,placementId:'npc'}),first)<0);
  assert.ok(compareWorldOrder(first,playerWorldOrderKey({layer:1,zM:1}))<0);
  assert.deepEqual(before.nodes[0].data.presentation,{sceneEpoch:3,effectKey:before.nodes[0].key,notifyReady:false});

  const picked = stepDrops(state,0,{player,pickup:true}).field;
  const target = {worldX:70,worldY:100};
  const moving = stepDrops(picked,360,{player:target}).field;
  const visual = {kind:'morph',actions:{walk:[{top:-70,height:64},{top:-50,height:48}]}};
  const projected = projectDrops(moving,clips,3,target,visual,{action:'walk','frame-index':'1'});
  assert.deepEqual(projected.nodes[0].data.presentation,before.nodes[0].data.presentation);
  assert.deepEqual(projected.dynamics,before.dynamics);
  assert.equal(projected.nodes[0].attrs['world-x'],'36');
  assert.equal(projected.nodes[0].attrs['world-y'],'51');
  assert.equal(dropVolume({clip:'PickUpItem'},target),1);
  assert.ok(dropVolume({clip:'DropItem',worldX:1500,worldY:100},target)<1);
});
