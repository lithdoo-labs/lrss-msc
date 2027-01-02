import test from 'node:test';
import assert from 'node:assert/strict';
import {skillImagePool} from '../scripts/m11/compile-region.mjs';
import {assertTravelScope} from '../scripts/m11/audit-travel.mjs';
import {backgroundPool,compactInstallation} from '../scripts/m11/installation-content.mjs';
import {createHash} from 'node:crypto';
import {mobActionTiming} from '../systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {buildPortalLogicalIndex} from '../systems/adventure-map/portal/logic/portal-logical-index.mjs';
import {resolveTravelTarget} from '../systems/adventure-map/portal/logic/portal-target-resolve.mjs';

test('goSleepy doors stay closed after Sleepywood is published without jumpSP (#101)',()=>{
  const rows=Array.from({length:12},(_,i)=>({
    sourceOrder:i+2,pn:'goSleepy'+i,pt:3,x:-542+i*88,y:2058,tm:105040300,tn:'jumpSP',
  }));
  const exit={sourceOrder:1,pn:'under00',pt:2,x:226,y:-53,tm:101010102,tn:'top00'};
  for(const published of [new Set(['101010102']),new Set(['101010102','105040300'])]){
    const [under,...doors]=buildPortalLogicalIndex('101010103',[exit,...rows],published).entries;
    assert.equal(under.enabled,true);
    assert.equal(doors.length,12);
    for(const [i,door] of doors.entries()){
      assert.deepEqual([door.sourceOrder,door.name,door.targetName,door.enabled],[i+2,'goSleepy'+i,'jumpSP',false]);
      const target={mapId:'105040300',entries:[{name:'sp',type:0}]};
      assert.equal(resolveTravelTarget(door,target).code,'PORTAL_SOURCE_DISABLED');
    }
  }
});

test('swamp 2130103 movement freezes on frame zero even when all source delays are absent',()=>{
  const action={playback:{mode:'freeze-first'},frames:[null,null,null].map(durationMs=>({durationMs}))};
  assert.deepEqual(mobActionTiming(action,0),{frameIndex:0,elapsedMs:0});
  const stand={playback:{mode:'loop'},frames:[500,150,80].map(durationMs=>({durationMs}))};
  assert.deepEqual([0,499,500,649,650,729,730].map(ms=>mobActionTiming(stand,ms).frameIndex),[0,0,1,1,2,2,0]);
  assert.throws(()=>mobActionTiming({...stand,playback:{mode:'once'}},730),/outside duration/);
});

test('same PNG and size share a resource across bindings, preserving action slots, origins, delays and bodies',()=>{
  const frame=(key,width=4,delay=20)=>({resource:{key,namespace:'resource.MobSkill',contentVersion:'one'},
    source:'clip/'+key,origin:{x:delay,y:2},durationMs:delay,width,height:3});
  const first=frame('old'),body=frame('mob');
  const intern=skillImagePool([{...first.resource,width:4,height:3}]);
  const clips={body:{frames:[body]},effect:{frames:[frame('new',4,75),frame('other',5)]}};
  const [binding]=intern([{action:'skill2',clips}]);
  assert.equal(binding.action,'skill2');
  assert.equal(body.resource.key,'mob');
  const [shared,other]=clips.effect.frames;
  assert.deepEqual(shared.resource,first.resource);
  assert.equal(shared.source,'clip/new');
  assert.equal(shared.durationMs,75);
  assert.equal(shared.origin.x,75);
  assert.equal(other.resource.key,'other');
});

test('installation deduplication rejects stale plans and preserves both background nodes and offsets',()=>{
  const version='sha256:'+createHash('sha256').update('same').digest('hex');
  const png=key=>({namespace:'resource.Map',key,mime:'image/png',body:Buffer.from('same').toString('base64')});
  const record=(namespace,key,v)=>({namespace,key,body:Buffer.from(JSON.stringify(v)).toString('base64')});
  const field={mapId:'123',mobPlan:{id:99},root:['b','a'].map((k,x)=>({x,
    resource:{namespace:'resource.Map',key:'back/'+k,contentVersion:version}}))};
  const pack=mob=>new Map([png('back/b'),png('back/a'),png('obj/tile'),
    record('struct.AdventureFieldPlan','map123',field),
    record('struct.AdventureMapSimulationPlan','map.123',mob)].map(e=>[e.namespace+'/'+e.key,e]));
  assert.throws(()=>compactInstallation(pack({id:0}),[field]),/differs/);
  const content=pack(field.mobPlan);
  const sizes=compactInstallation(content,[field]);
  assert.equal(sizes.backgrounds,1);
  assert.equal(sizes.duplicatePlans,1);
  assert.ok(content.has('resource.Map/obj/tile'));
  assert.equal(content.size,3);
  const actual=JSON.parse(Buffer.from(content.get('struct.AdventureFieldPlan/map123').body,'base64'));
  assert.deepEqual(actual.mobPlan,field.mobPlan);
  assert.deepEqual(actual.root.map(n=>[n.x,n.resource.key]),[[0,'back/a'],[1,'back/a']]);
  assert.throws(()=>backgroundPool([]).project(field),/Unresolved/);
});

test('release gate requires all enabled doors, directions, stable landings and returns',()=>{
  const report={points:284,pairs:16874,counts:{npc:449,mobs:7211,reactors:226,cross:550,same:179,automatic:40},
    quarantined:Array(12),doors:Array(717),unreachable:[],noReturn:[],unstable:[]};
  const spots={WorldMap020:38,WorldMap030:72,WorldMap031:12,WorldMap040:22,WorldMap010:91,WorldMap011:10,WorldMap012:39};
  assertTravelScope(report,spots);
  assertTravelScope({...report,points:287,pairs:16880},{...spots,extra:3});
  for(const change of [{pairs:16873},{noReturn:['id']},{doors:[]},{unstable:['door']},{unreachable:['id']}]){
    assert.throws(()=>assertTravelScope({...report,...change},spots));
  }
});
