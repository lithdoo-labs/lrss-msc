import {readProduct} from './read-product.mjs';
/** Probe all installed M10 doors from their individual trigger positions in the actual installed plans.
 * This does not simulate traversing the platforms between successive doors. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {decodeEntry} from '../test-hub/field-codec.mjs';
import {ordinaryMaps, checkScope, installedStage} from './scope.mjs';
import {prepareCrossMapPortalCommit} from '../../systems/adventure-map/portal/host/portal-runtime-bridge.mjs';
import {resolveTravelTarget} from '../../systems/adventure-map/portal/logic/portal-target-resolve.mjs';
import {selectPortalTriggerCandidate} from '../../systems/adventure-map/portal/logic/portal-trigger.mjs';
import {createAutomaticPortalGate} from '../../systems/adventure-map/portal/logic/portal-automatic.mjs';
import {buildArrivalMovementState, playerInPortalTriggerBox} from '../../../../src/simulation/map/portal.mjs';
import {stepMovementForMap, createMovementStateForMap} from '../../../../src/simulation/movement/movement-step.mjs';

const payload = await readProduct(process.argv[2]);
const records = payload.content.filter(e => e.namespace === 'struct.AdventureFieldPlan');
const stage = installedStage(records.map(e=>e.key));
assert.ok(stage>=1);
const fields = new Map(records.filter(e => e.key !== 'bootstrap').map(e => {
  const field = decodeEntry(e);
  assert.equal(e.key,'map'+field.mapId);
  return [field.mapId, field];
}));
checkScope([...fields.values()],stage);
const installed = new Set(ordinaryMaps(stage));
// A locally reversible door does not prove the component connects to the market.
function reachable(reverse) {
  const adjacent=new Map();
  for (const [id,f] of fields) for (const p of f.portalLogicalIndex.entries) {
    const target=String(p.targetMap);
    if (!p.enabled || !fields.has(target)) continue;
    const [from,to]=reverse?[target,id]:[id,target];
    if (!adjacent.has(from)) adjacent.set(from,new Set());
    adjacent.get(from).add(to);
  }
  const seen=new Set(['910000000']);
  for (const id of seen) for (const to of adjacent.get(id)??[]) seen.add(to);
  return seen;
}
const outbound=reachable(false), inbound=reachable(true);
for (const id of installed) assert.ok(outbound.has(id)&&inbound.has(id),'missing market round trip '+id);
const regional = new Set(ordinaryMaps(stage).slice(21));
const added = new Set(ordinaryMaps(stage).slice(ordinaryMaps(stage-1).length));
const tick = (f,state,input={}) => stepMovementForMap(state,input,f.footholdCollisionPlan,
  f.ropeCollisionPlan,f.movementConfig,f.mapEnvironment);
const at = (f,x,y) => createMovementStateForMap({worldX:x,worldY:y,
  segments:f.footholdCollisionPlan.segments,mapEnvironment:f.mapEnvironment});

function standing(f,p) {
  for (const s of f.footholdCollisionPlan.segments) {
    if (s.x1 >= s.x2 || p.x < s.x1 || p.x > s.x2) continue;
    const y = s.y1 + (p.x-s.x1)*(s.y2-s.y1)/(s.x2-s.x1);
    if (Math.abs(y-p.y) > 50) continue;
    const state = at(f,p.x,y);
    if (state.grounded && playerInPortalTriggerBox(state,p) &&
        selectPortalTriggerCandidate(f.portalLogicalIndex,state,true) === p) return true;
  }
  return false;
}

// Exercise the worker's real record decoding and map/NPC/skill admission, including
// the compressed envelope. Only the transport is replaced by a local record lookup.
const lookup = new Map(payload.content.map(e => [e.namespace+'/'+e.key,e]));
const content = {record:async (_,namespace,key) => {
  const entry = lookup.get(namespace+'/'+key);
  assert.ok(entry,namespace+'/'+key);
  return {value:JSON.parse(Buffer.from(entry.body,'base64'))};
}};
const doors = [], arrivals = [], failures = new Set(), landings = new Map();
for (const [id,f] of fields) {
  for (const p of f.portalLogicalIndex.entries) {
    const to = String(p.targetMap);
    if (!p.enabled || !(installed.has(id) || installed.has(to))) continue;
    if(p.type===3) {
      const gate=createAutomaticPortalGate();
      let state=createMovementStateForMap({worldX:p.x,worldY:p.y-51,segments:[],mapEnvironment:f.mapEnvironment});
      const hits=[];
      for(let t=0;t<50;t++){
        state=tick(f,state);
        const hit=gate.poll(f.portalLogicalIndex,state);
        if(hit){hits.push(hit.name);break;}
        if(state.grounded)break;
      }
      assert.deepEqual(hits,[p.name]);
    } else assert.ok(standing(f,p),id+' '+p.name);
    const target = fields.get(to);
    const {portal,ok} = resolveTravelTarget(p,target.portalLogicalIndex);
    assert.ok(ok);
    if (id !== to) {
      const request = {
        scope:{content}, signal:new AbortController().signal, sourcePlan:f,
        fieldState:f.fieldState, movementState:{}, sourcePortal:p, viewport:{width:1000,height:700},
        travelToken:doors.length+1, sceneEpoch:0, deferCommit:true, bootstrapMapId:'910000000',
      };
      if (regional.has(to) && !failures.has(to)) {
        const before=structuredClone(f.fieldState);
        const controller=new AbortController();
        const cancel=await prepareCrossMapPortalCommit({...request,signal:controller.signal,
          scope:{record:async (...args)=>{
            const response=await content.record(...args);
            controller.abort();
            return response;
          }}});
        assert.equal(cancel.code,'PORTAL_PREPARE_CANCELLED');
        const corrupt=await prepareCrossMapPortalCommit({...request,scope:{record:async (...args)=>{
          const response=await content.record(...args);
          if(['m10.prairie-combat','m10.factory-combat','m10.deep-combat'].includes(args[2])) response.value.templates[0].contentStamp='foreign';
          return response;
        }}});
        assert.equal(corrupt.code,'PORTAL_TARGET_PLAN_INVALID');
        assert.deepEqual(f.fieldState,before);
        failures.add(to);
      }
      const result = await prepareCrossMapPortalCommit(request);
      assert.ok(result.ok, id+' '+p.name+' failed preparation '+result.code);
      assert.equal(result.ticket.targetPlan.mapId,to);
      assert.equal(result.ticket.targetPortal.name,p.targetName);
    }
    const gate = createAutomaticPortalGate();
    let state = buildArrivalMovementState(portal,target.footholdCollisionPlan,{mapEnvironment:target.mapEnvironment});
    gate.arrive(target.portalLogicalIndex,state);
    let landing;
    for (let t=1;t<=120;t++) {
      state = tick(target,state);
      assert.ok(!gate.poll(target.portalLogicalIndex,state));
      if (state.grounded) landing ??= t;
    }
    assert.ok(state.grounded);
    doors.push([id,p.name,to,portal.name]);
    landings.set(id + '/' + p.name, [state.worldX, state.worldY, landing]);
    if (id === '221000100' && to === '221000200') arrivals.push([p.name,portal.name,state.worldY]);
    if (id !== to) assert.ok(landing >= 4 && landing <= 7);
  }
}
assert.deepEqual(arrivals.sort(),[['in01','out00',-3342],['in02','out01',-1361],['in03','out02',643]]);
assert.deepEqual(failures,regional);
assert.equal(doors.length,[0,51,125,180,230][stage]);
const probes = await readFile(new URL('../../design/references/M10-PORTAL-PROBES.csv',import.meta.url),'utf8');
const expected = probes.trim().split(/\r?\n/u).slice(1).map(row => row.split(','))
  .filter(cols => fields.has(cols[0]) && fields.has(cols[6]) && (installed.has(cols[0]) || installed.has(cols[6])))
  .map(cols => [cols[0],cols[2],cols[6],cols[8]]);
assert.equal(expected.length,[0,48,90,144,194][stage]);
if(stage>=2) {
  const paths=await readFile(new URL('../../design/references/M10-PLAYTEST-ROUTES.csv',import.meta.url),'utf8');
  const routeDoors = paths.split(/\r?\n/u).filter(row=>row.startsWith('M10.'+stage+',')).map(row=>row.split(','));
  assert.deepEqual(routeDoors.map(c=>[c[3],c[5],c[9],c[11]]).sort(),
    doors.filter(([a,,b])=>a!==b && (added.has(a)||added.has(b))).sort());
  if(stage===4){
    const gate=fields.get('220080000').portalLogicalIndex.entries.find(p=>p.name==='in00');
    assert.ok(gate && gate.type===8 && !gate.enabled,'clocktower boss script must stay closed');
    assert.equal(routeDoors.length,50);
    for(const [i,row] of routeDoors.entries()) {
      assert.equal(row[1],'R41');
      assert.equal(Number(row[2]),i+1);
      assert.equal(row[9],routeDoors[(i+1)%routeDoors.length][3]);
      const source=fields.get(row[3]);
      const start=at(source,Number(row[7]),Number(row[8]));
      const label='R41 step '+row[2]+' '+source.mapId+'/'+row[5];
      assert.ok(start.grounded,label);
      const portal=selectPortalTriggerCandidate(source.portalLogicalIndex,start,true);
      assert.equal(portal?.name,row[5],label);
      assert.equal(portal.type,Number(row[6]),label);
      assert.deepEqual([String(portal.targetMap),portal.targetName],[row[9],row[11]],label);
      assert.deepEqual(landings.get(source.mapId+'/'+portal.name),row.slice(12,15).map(Number),label);
    }
    console.log('R41: 50 trigger positions, destinations and landings verified');
  }
  const ropes=fields.get('221040000').ropeCollisionPlan.segments;
  assert.deepEqual(ropes.map(s=>s.id),[1,3,4,5,6,7,8,9,10,11]);
  assert.equal(ropes.find(s=>s.id===10).x,-2313);
  const meadow=fields.get('221040000');
  for(const [y,intent,end] of [[806,{up:true},446],[446,{down:true},806]]) {
    let state=at(meadow,-2313,y);
    const climbs=new Set();
    for(let t=0;t<160;t++){
      state=stepMovementForMap(state,intent,meadow.footholdCollisionPlan,meadow.ropeCollisionPlan,
        meadow.movementConfig,meadow.mapEnvironment,{jumpPressed:t===0 && !!intent.up});
      if(state.ropeContact)climbs.add(state.ropeContact.ropeId);
    }
    assert.deepEqual([...climbs],[10]);
    assert.ok(state.grounded);
    assert.equal(state.worldY,end);
  }
}
assert.deepEqual(doors.filter(([from,,to]) => from !== to).sort(),expected.sort());
for (const [id,name] of [['221000300','earth00'],['222020400','in00'],['221024500','st00']]) {
  assert.equal(fields.get(id).portalLogicalIndex.entries.find(p => p.name === name)?.enabled,false);
}
const control = fields.get('222020400');
assert.deepEqual(control.ropeCollisionPlan.segments.map(s => [s.id,s.sourceOrder]),[[2,1]]);
for (const [start,input,end] of [[88,{up:true},-53],[-53,{down:true},88]]) {
  let state = at(control,218,start);
  for (let i=0;i<160;i++) state=tick(control,state,input);
  assert.ok(state.grounded);
  assert.equal(state.worldY,end);
  assert.equal(tick(control,state).worldY,end);
}
// Compare the immediately preceding stage, including all old terrain and actors.
if (process.argv[3]) {
  const baseline = JSON.parse(await readFile(process.argv[3]));
  const old = baseline.content.filter(e => e.namespace === 'struct.AdventureFieldPlan' && e.key !== 'bootstrap');
  assert.equal(old.length,180+ordinaryMaps(stage-1).length);
  // Earlier stage captures can predate the two Free Market links.
  const marketLinks = [
    ['910000000','in04','220000000','market00'],
    ['910000000','in05','221000000','market00'],
    ['220000000','market00','910000000','in04'],
    ['221000000','market00','910000000','in05'],
  ];
  const changed = {};
  for (const entry of old) {
    const before = decodeEntry(entry);
    const current = fields.get(before.mapId);
    assert.ok(current && !added.has(before.mapId));
    assert.deepEqual(current.mobPlan,before.mobPlan);
    assert.deepEqual(current.npcPlan,before.npcPlan);
    assert.deepEqual(current.ropeCollisionPlan,before.ropeCollisionPlan);
    assert.deepEqual(current.footholdCollisionPlan,before.footholdCollisionPlan);
    const entries = before.portalLogicalIndex.entries.map(p => {
      const link=marketLinks.find(([id,name])=>id===before.mapId && name===p.name);
      if(link)return {...p,enabled:true,targetMap:Number(link[2]),targetName:link[3]};
      if (!added.has(String(p.targetMap))) return p;
      assert.equal(p.enabled,false);
      changed[before.mapId] = (changed[before.mapId] ?? 0)+1;
      return {...p,enabled:true};
    });
    assert.deepEqual(current.portalLogicalIndex.entries,entries,'unexpected door change '+before.mapId);
  }
  assert.deepEqual(changed,stage===4?{220030200:1}:stage===3?{220000000:1}:stage===2?{221000000:1,221020700:1}:{'220000000':7,'220000300':7,'221000000':2,'221024400':1,'222020300':1});
  console.log('Verified previous stage comparison',changed);
}
console.log(JSON.stringify({bundleId:payload.bundleId, maps:fields.size, doors:doors.length, faultRetries:failures.size, arrivals, ladder:'passed'}));
