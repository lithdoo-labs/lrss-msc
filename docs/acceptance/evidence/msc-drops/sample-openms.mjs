// Standalone reference probes. No project runtime or persistent player data.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const source = name => import(pathToFileURL(resolve(process.argv[2], 'client/src/world', name + '.js')));
const {DropSystem} = await source('drop-system');
const {dropDrawY, launchDrop, collectDrop, flightDuration} = await source('drop-motion');
const {placeDrop} = await source('drop-rules');
const {centerDrop} = await source('drop-artwork');
const comparisons = {};
const csv = ['case,ms,ceil20Ms,state,phaseMs,x,centerY,alpha255,visible,sound'];
const at20 = t => 20 * Math.ceil(t / 20);
const point = (x, y = 120) => ({x, y});
const floor = (y, y2 = y, x1 = -250, x2 = 250) => ({x1,y1:y,x2,y2,layer:0,group:1});
const half = [12, 12, 15, 15]; // CMS079 first-canvas height >> 1, checked separately.
function field() {
  const events = [];
  const store = {id:7, profile:{hp:1,meso:0}, commitProfile(fn) { fn(this.profile); }};
  const sim = new DropSystem({schemaVersion:1, mobs:{}}, store, [floor(120)], {
    pickupHeight:() => store.height ?? 64,
    onSound:key => events.push([sim.clock, key])
  });
  // The pinned reference requires a positive placeholder quantity to create a slot.
  const spawn = (x=0) => assert.equal(sim.spawnPickpocket(point(x),1),true);
  return {sim,store,events,spawn};
}
function advance(sim, ms) {
  assert.equal(ms % 30, 0);
  for (let t=0;t<ms;t+=30) sim.step(30);
}
function sample(f, name, t, h) {
  const slot = f.sim.slots[0];
  const visible = slot.active && slot.state !== 'waiting';
  const sounds = f.events.filter(([time]) => time===f.sim.clock).map(row => row[1]);
  const values = visible ? [slot.phaseAge,slot.x,dropDrawY(slot,h),Math.round(slot.alpha*255)] : ['','','',''];
  csv.push([name,t,at20(t),slot.state,...values,Number(visible),sounds.join('+')].join(','));
}

// Explicit launch vectors remove ground choice and random drops from motion tests.
for (const [name, x, y, icon, special, settled] of [
  ['copper-flat',25,120,0,false,1050], ['gold-up',-25,35,1,false,750],
  ['note-down',50,180,2,false,1200], ['bag-flat',-25,120,3,false,1050],
  ['bag-type3',25,120,3,true,1830],
]) {
  const f = field();
  f.spawn();
  const slot = f.sim.slots[0];
  launchDrop(slot,point(0),point(x,y),special);
  const states = [];
  for (let t=0; t<=settled+300; t+=30) {
    if (t) f.sim.step(30);
    if (states.at(-1)?.[1] !== slot.state) states.push([t,slot.state]);
    assert.equal(slot.rotation,0);
    sample(f,name,t,half[icon]);
  }
  assert.deepEqual(states.at(-1),[settled,'grounded']);
  assert.deepEqual(f.events,[[30,'DropItem']]);
  comparisons[name] = {source:[0,120], ground:[x,y], durationMs:slot.durationMs,
    canvasHalfHeight:half[icon], states};
}
assert.throws(()=>flightDuration(120,19));
const projected = [];
{
  const f = field();
  f.spawn();
  for (let t=20;t<=1080;t+=20) {
    f.sim.step(20);
    const s=f.sim.slots[0];
    if(t===20 || projected.at(-1)[1]!==s.state) projected.push([t,s.state]);
  }
}
assert.deepEqual(projected, [[20,'waiting'],[40,'launching'],[1060,'grounded']]);
comparisons.at20MsInputs=projected;

// Re-evaluate the two-stage projection with a moving actor and changing frame height.
for (const moving of [false,true]) {
  const f = field();
  f.spawn();
  advance(f.sim,1320);
  const p=point(20);
  const height=12;
  const before = dropDrawY(f.sim.slots[0],height);
  assert.equal((await f.sim.pickup(p)).ok,true);
  const name=moving?'pickup-moving':'pickup-still';
  for (let t=0;t<=720;t+=30) {
    if(moving && t===360) {
      Object.assign(p,point(70,100));
      f.store.height=48;
    }
    if(t) f.sim.step(30);
    const slot=f.sim.slots[0];
    if(t<700) {
      // Independent reconstruction of the integer operations in 062, 4305EF and 43072B.
      const toward=(start,end) => Math.trunc(((700-t)*start+t*end)/700);
      const y=toward(108,p.y-(f.store.height??64)/2)-40+Math.trunc((t-350)**2*160/490000);
      assert.equal(slot.x,toward(0,p.x));
      assert.equal(dropDrawY(slot,height),y);
      assert.equal(Math.round(slot.alpha*255),t<=420?255:255+Math.trunc((420-t)*192/280));
    } else assert.equal(slot.active,false);
    sample(f,name,t,height);
  }
  comparisons[name]={beforeHoverCenterY:before, pickupFromCenterY:108, events:f.events};
}
comparisons.pickupEdges=[0,350,420,421,422,699,700].map(t=>{
  const s={state:'collecting',sourceX:0,sourceY:120,target:point(20),targetHeight:64,phaseAge:t};
  return collectDrop(s)?[t,'removed']:[t,s.x,dropDrawY(s,12),Math.round(255*s.alpha)];
});

// Map geometry vs repeated skill calls, using real reference entry points.
function fan(footholds,n) {
  const geometry={footholds,first:null};
  return Array.from({length:n},(_,i)=>{
    const out={};
    if(!placeDrop(out,point(0),geometry,i)) return null;
    if(!i) geometry.first=out;
    return [out.x,out.y];
  });
}
comparisons.placement={
  flat:fan([floor(120)],6),
  slope:fan([floor(100,140,-50,50)],4),
  edge:fan([floor(120,120,-10,10)],3),
  upper85:fan([floor(35),floor(120)],1),
  upper86:fan([floor(34),floor(120)],1),
  noSupport:fan([floor(34)],1)
};
assert.deepEqual(comparisons.placement.flat.map(p=>p[0]),[0,25,-25,50,-50,75]);
{
  const f=field();
  for(let i=0;i<6;i++) f.spawn();
  advance(f.sim,1050);
  const points=f.sim.slots.slice(0,6).map(s=>[s.groundX,s.groundY]);
  assert.ok(points.every(([x,y])=>x===0 && y===120));
  assert.deepEqual(f.events,[[30,'DropItem']]);
  comparisons.sixIndependentCalls={points,events:f.events};
}
{
  const f=field();
  f.spawn();
  advance(f.sim,300);
  f.spawn();
  advance(f.sim,30);
  f.spawn();
  advance(f.sim,30);
  assert.deepEqual(f.events,[[30,'DropItem'],[360,'DropItem']]);
  comparisons.sound={launchMs:[30,330,360],events:f.events};
}
{
  const f=field();
  f.spawn();
  advance(f.sim,179970);
  assert.equal(f.sim.count,1);
  advance(f.sim,30);
  assert.equal(f.sim.count,0);
  comparisons.expiry={lastActiveMs:179970,inactiveMs:180000,events:f.events};
}
{
  const f=field();
  f.spawn();
  f.sim.slots[0].disappearing=true;
  const trace=[];
  for(let t=30;t<=1050;t+=30) {
    f.sim.step(30);
    const s=f.sim.slots[0];
    if([30,540,1020,1050].includes(t)) trace.push([t,s.state,Math.round(255*s.alpha)]);
  }
  assert.deepEqual(f.events,[]);
  comparisons.discardControl=trace;
}

// Candidate 062 half-open bounds vs the pinned OpenMS nearest() method.
// The 062 indirect point-test import and excluded edges are not proven CMS079 facts.
{
  const f=field();
  f.spawn();
  advance(f.sim,1050);
  const inside=(dx,dy,h)=>dx>=-25 && dx<25 && dy-h>=-50 && dy-h<10;
  comparisons.edgeColumns=['dxGround','dyGround','062halfOpenCoin','062halfOpenNote','OpenMS'];
  comparisons.edges=[
    ...[-41,-40,-39,-26,-25,-24,24,25,26,39,40,41].map(x=>[x,0]),
    ...[-61,-60,-59,-39,-38,-37,-36,-35,-34,21,22,23,24,25,26,59,60,61].map(y=>[0,y])
  ].map(([x,y])=>[x,y,inside(x,y,12),inside(x,y,15),!!f.sim.nearest(point(-x,120-y))]);
}
{
  const f=field();
  f.spawn(20); f.spawn(-5);
  const selected=x=>f.sim.slots.indexOf(f.sim.nearest(point(x)));
  assert.equal(selected(0),-1);
  advance(f.sim,1050);
  const nearest=selected(0);
  assert.equal(nearest,1);
  f.sim.slots[1].ownerId=8;
  const otherOwner=selected(0);
  assert.equal(otherOwner,0);
  f.sim.slots[1].ownerId=7;
  const collecting=f.sim.pickup(point(0));
  const busy=await f.sim.pickup(point(0));
  const first=await collecting;
  const second=await f.sim.pickup(point(0));
  const none=await f.sim.pickup(point(0));
  const codes=[busy,first,second,none].map(r=>r.code);
  assert.deepEqual(codes,['pickup-busy','picked-up','picked-up','nothing-nearby']);
  comparisons.sequence={nearest,otherOwner,codes,events:f.events};
}
{
  const f=field();
  f.spawn(-15); f.spawn(15);
  advance(f.sim,1050);
  const tie=f.sim.slots.indexOf(f.sim.nearest(point(0)));
  assert.equal(tie,0);
  f.store.commitProfile=()=>{throw Error('injected failure')};
  const failed=await f.sim.pickup(point(0));
  assert.equal(failed.ok,false);
  assert.equal(f.sim.slots[0].state,'grounded');
  assert.equal(f.events.length,1);
  comparisons.failure={tie,code:failed.code,after:f.sim.slots[0].state,events:f.events};
}
// Current-frame pivot measured with a synthetic geometry origin.
comparisons.pivots=[[23,24],[25,24],[5,24],[31,30],[32,30],[33,30],[32,31]].map(([width,height])=>{
  let pivot;
  const h=centerDrop({current:{geometry:[{x:0,y:0,width,height}]},frame:0,
    container:{pivot:{set:(x,y)=>{pivot=[x,y]}}}});
  return [width,height,...pivot,h];
});
process.stdout.write(JSON.stringify({comparisons,csv:csv.join('\n')+'\n'}));
