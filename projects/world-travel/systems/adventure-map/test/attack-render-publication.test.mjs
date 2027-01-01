import test from "node:test";
import assert from "node:assert/strict";
import { content, feedbackWorld } from "../../../test/m84-feedback-fixture.mjs";
import { stepAreas } from "../../../../../src/simulation/skills/area-status.mjs";
import { STATUS_SLOTS } from "../../../../../src/presentation/projection/area-effects.mjs";
import { createFeedbackSlots } from "../../../../../src/presentation/projection/feedback-slots.mjs";
import { createSceneProjection, publishSceneChanges } from "../../../../../src/presentation/projection/scene-projection.mjs";
import { createMapSession } from "../map/map-session.mjs";
import { playerWorldOrderKey, projectedEffectOrderKey, compareWorldOrder } from "../../../../../src/content/map/world-order.mjs";
import { crossbowSpray, ERUPTION } from "../../../../../src/simulation/skills/crossbow.mjs";
import { createAttackRenderPublisher, createAttackFeedbackProjection, projectileTrack, projectPlayerProjectiles, projectEruptionVolley, bindEruptionHits, eruptionNumberReserve } from "../presentation/combat/attack-feedback-projection.mjs";
import { createAttackFeedback, advanceAttackFeedback, commitAttackFeedback, clearAttackFeedback } from "../combat/player/attack-feedback.mjs";
import { createAttackRandomSequence } from "../combat/player/player-attack-random.mjs";
import { beginPlayerAttack } from "../combat/player/player-attack-state.mjs";
import { mobPosition, captureSnapshot } from "../map/map-runtime-state.mjs";
import { buildCanonicalAdventureMapSimulationPlanContent } from "../../../scripts/pwa/read-adventure-map-simulation-plan.mjs";
import { buildCanonicalAdventureFieldPlanContent } from "../../../scripts/pwa/read-adventure-field-plan.mjs";
import { packEffectInstances } from "../../../../../src/presentation/projection/effect-batch.mjs";

test('Eruption fits the training field opening wave and separates ages with identical display clocks', () => {
  const owner = playerWorldOrderKey({layer:0,zM:0,controllerFlag:0});
  const frame = {width:20,height:101,durationMs:1,
    resource:{namespace:'resource.Skill',key:'skill/3211004/special/0/0'}};
  const clip = {frames:[frame],playback:{mode:'loop'}};
  const content = {skills:{[ERUPTION]:{effects:{ball:{clip,durationMs:1}}}}};
  // Slot order and world positions observed on the device at first damage.
  const positions = [[1061,-67],[971,-100],[893,-100],[1130,-67],[1040,-100],
    [962,-100],[1199,-67],[1108,-100],[980,-100]];
  const wave = (age,round) => positions.map(([worldX,worldY],i)=>projectileTrack({
    id:ERUPTION,serial:1,phase:'ball',index:i%3*6+Math.floor(i/3)+round*3,
    emission:Math.floor(i/3)+round*3,elapsedMs:age,facing:'right',worldX,worldY,
  },content,2));
  const first = wave(100,0), next = wave(10,1);
  assert.equal(first[0].timing['elapsed-ms'],next[0].timing['elapsed-ms']);
  const {nodes} = projectPlayerProjectiles([...next,...first],owner,2);
  assert.deepEqual(nodes.map(n=>n.key),[first[0].key,next[0].key]);
  for (const {attrs:a} of nodes) assert.deepEqual(JSON.parse(a.instances).map(([x,y])=>
    [x+Number(a['world-x']),y+Number(a['world-y'])]),positions);
  const origins = first.map(t=>t.origin);
  assert.equal(packEffectInstances(origins,{...frame,resource:{...frame.resource,key:'other'}}),null);
  assert.equal(packEffectInstances([{worldX:0,worldY:0},{worldX:492,worldY:283}],frame),null);
  assert.equal(packEffectInstances([...origins,...origins],frame),null);
});

test('Eruption packs the 18-arrow landing volley without stranding distant tail sprites', () => {
  const owner = playerWorldOrderKey({layer:0,zM:0,controllerFlag:0});
  const frame = {width:20,height:101,durationMs:1,
    resource:{namespace:'resource.Skill',key:'skill/3211004/special/0/0'}};
  const clip = {frames:[frame],playback:{mode:'loop'}};
  const content = {skills:{[ERUPTION]:{effects:{ball:{clip,durationMs:1}}}}};
  // Observed at (1285.26, -25) in the second volley. The last two
  // sprites cannot be packed together within the padded area limit.
  const positions = [[348,49],[299,49],[106,49],[0,0],[313,59],[68,40],
    [417,49],[367,49],[175,49],[69,0],[382,59],[137,40],
    [485,49],[385,49],[193,49],[87,0],[400,59],[155,40]];
  const tracks = positions.map(([worldX,worldY],i)=>projectileTrack({
    id:ERUPTION,serial:2,phase:'ball',index:i%6*6+Math.floor(i/6),
    emission:Math.floor(i/6),elapsedMs:0,facing:'right',worldX,worldY,
  },content,1));
  assert.equal(packEffectInstances(tracks.slice(16).map(t=>t.origin),frame),null);
  const {nodes,dynamics} = projectPlayerProjectiles(tracks,owner,1);
  assert.equal(nodes.length,2);
  assert.deepEqual(nodes.map(n=>n.key),[tracks[0].key,tracks[2].key]);
  assert.deepEqual(dynamics.map(d=>d.key),nodes.map(n=>n.key));
  assert.deepEqual(nodes.flatMap(({attrs})=>JSON.parse(attrs.instances).map(([x,y])=>
    [Number(attrs['world-x'])+x,Number(attrs['world-y'])+y])),positions);
});

test('Eruption reuses each locked wave without changing the first hit, depth, keys or rounded positions', () => {
  const owner = playerWorldOrderKey({layer:0,zM:0,controllerFlag:0});
  const landed = playerWorldOrderKey({layer:1,zM:0,controllerFlag:0});
  const frame = {width:20,height:101,durationMs:1,
    resource:{namespace:'resource.Skill',key:'skill/3211004/special/0/0'}};
  const clip = {frames:[frame],playback:{mode:'hold'}};
  const content = {skills:{[ERUPTION]:{effects:{ball:{clip,durationMs:1}}}}};
  const spray = Object.freeze({offset:0,interval:90,count:3,duration:500,fall:150,x:0,y:-150});
  const locks = Object.freeze([348,299,106,0,313,68].map((x,lane) =>
    Object.freeze({lane,x,span:151,baseY:lane === 3 ? -100 : -51,dueMs:400})));
  for (const facing of ['left','right']) {
    const row = {id:ERUPTION,serial:2,facing,spray,locks};
    const data = new Map();
    for (let ageMs = 0; ageMs <= 1060; ageMs += 20) {
      const shots = [], depth = ageMs < 400 ? owner : landed;
      crossbowSpray(shots,row,ageMs);
      const queue = {pending:[{...row,ageMs}],shots};
      const reserved = {nodes:[],dynamics:[]};
      const projection = projectEruptionVolley(queue,content,depth,2,reserved);
      assert.ok(reserved.nodes.every(n=>n.attrs.visible==='false' && n.attrs['elapsed-ms']==='0'));
      assert.deepEqual(reserved.nodes.map(n=>n.key),reserved.dynamics.map(d=>d.key));
      assert.ok(reserved.nodes.every(n=>!projection?.nodes.some(a=>a.key===n.key)));
      if (ageMs===300) assert.equal(reserved.nodes.length,4);
      if (ageMs>=500) assert.equal(reserved.nodes.length,0);
      for (const n of reserved.nodes) data.set(n.key,n.data);
      if (!shots.length) {
        assert.equal(projection,null);
        continue;
      }
      const expected = epoch => projectPlayerProjectiles(shots.map(s=>projectileTrack(s,content,epoch)),depth,epoch);
      assert.deepEqual(projection,expected(2));
      for (const node of projection.nodes) {
        if (data.has(node.key)) assert.equal(node.data,data.get(node.key));
        data.set(node.key,node.data);
      }
      if (ageMs === 400) {
        const retry = projectEruptionVolley(queue,content,depth,2);
        assert.equal(retry.nodes[0],projection.nodes[0]);
        const altered = shots.slice();
        altered[5] = {...altered[5],worldY:altered[5].worldY+1};
        assert.equal(projectEruptionVolley({...queue,shots:altered},content,depth,2),null);
        assert.equal(projectEruptionVolley({...queue,shots:shots.slice(1)},content,depth,2),null);
      }
      if (ageMs === 980) assert.deepEqual(projectEruptionVolley(queue,content,depth,3),expected(3));
    }
  }
});

test('six-lock spray packs only adjacent, opaque sprites and retains every world coordinate in draw order', () => {
  const owner = playerWorldOrderKey({layer:0,zM:0,controllerFlag:0});
  const clip = {frames:[{width:20,height:101,durationMs:1}],playback:{mode:'loop'}};
  const content = {skills:{[ERUPTION]:{effects:{ball:{clip,durationMs:1}}}}};
  for (const facing of ['left','right']) {
    const row = {id:ERUPTION,serial:7,facing,spray:{offset:0,interval:90,count:3,duration:450,fall:150,x:5,y:-60},
      locks:Array.from({length:6},(_,lane)=>({lane,x:lane*25,span:36,baseY:37-lane,dueMs:0}))};
    const all = new Set();
    let peak = 0;
    for (let ms=0;ms<=600;ms+=20) {
      const shots = [];
      crossbowSpray(shots,row,ms);
      const tracks = shots.map(s=>projectileTrack(s,content,3));
      tracks.forEach(t=>all.add(t.key));
      peak = Math.max(peak, tracks.length);
      const expected = tracks.slice().sort((a,b)=>compareWorldOrder(projectedEffectOrderKey(owner,a),projectedEffectOrderKey(owner,b)));
      const {nodes,dynamics} = projectPlayerProjectiles(tracks,owner,3);
      if (tracks.length===36) assert.ok(nodes.length < 12);
      const unpacked = nodes.flatMap(({attrs:a,data,key},i)=>{
        assert.equal(dynamics[i].key,key);
        assert.equal(data.presentation.effectKey,key);
        assert.equal(data.presentation.notifyReady,false);
        assert.equal(a.facing,facing);
        const offsets = JSON.parse(a.instances ?? '[[0,0]]');
        assert.ok(offsets.length<=16);
        return offsets.map(([dx,dy])=>[Number(a['world-x'])+dx,Number(a['world-y'])+dy]);
      });
      assert.deepEqual(unpacked,expected.map(t=>[Number(String(t.origin.worldX)),Number(String(t.origin.worldY))]));
      if (ms===0) {
        const a=expected[0], b=expected[1];
        for (const change of [{opacity:'127'},{facing:facing==='left'?'right':'left'},{clip:{...clip}},
          {origin:{worldX:1000,worldY:0}},{origin:{worldX:0.5,worldY:0}}]) {
          assert.equal(projectPlayerProjectiles([a,{...b,...change}],owner,3).nodes.length,2);
        }
      }
    }
    assert.equal(peak,36);
    assert.equal(all.size,108);
  }
});

const { plan: mobPlan } = await buildCanonicalAdventureMapSimulationPlanContent({ mapId: "230010000" });
const { plan } = await buildCanonicalAdventureFieldPlanContent({ mapId: mobPlan.mapId, mobPlan });
function setup() {
  const session = createMapSession({ maxInactiveMaps: 2, inactiveTtlMs: 1000 });
  const c = session.prepare(plan, plan.root, plan.fieldState.player, session.nextEpoch(), 0); session.publish(c, () => {});
  const runtime = session.active.runtime; runtime.attackRngState = createAttackRandomSequence(Array(8).fill(1));
  runtime.mobs.forEach(m => m.combat.skillHitCount = 2);
  let attack = session.createAttackState({ contentPlan: content, sceneEpoch: 0 });
  attack = beginPlayerAttack(attack, { serial: 1, skillId: "5121004", sceneEpoch: 0, attackSpeed: 6, facing: "left", startedAtMs: 0, elapsedMs: 0 },
    { ready: true, crossMapPreparing: false }).state;
  return { session, root: c.renderRoot, attack, feedback: createAttackFeedback({ runtime, contentPlan: content, sceneEpoch: 0 }),
    publisher: createAttackRenderPublisher(content) };
}
function until(w, time) {
  while (w.attack.atMs < time) {
    w.session.tick(); const runtime = w.session.active.runtime;
    w.feedback = advanceAttackFeedback(w.feedback, runtime, w.feedback.atMs + 20);
    const p = mobPosition(runtime.plan, runtime.mobs[0]);
    const r = w.session.settleAttack(w.attack, { sceneEpoch: 0, mapGeneration: runtime.instanceGeneration,
      atMs: w.attack.atMs + 20, player: { worldX: p.worldX + 100, worldY: p.worldY }, cancel: null,
      eventSequence: w.attack.eventSequenceFloor, numberSlots: 8 - w.feedback.numbers.length });
    assert.equal(r.kind, "stepped"); w.attack = r.state; w.feedback = commitAttackFeedback(w.feedback, runtime, r);
  }
}
const prepare = w => w.publisher.prepare({ session: w.session, root: w.root, player: plan.fieldState.player, feedback: w.feedback });
const publish = w => { const c = prepare(w); c.publish(root => { w.root = root; }); return c; };

test('Eruption reserves only missing hidden number hosts, then reuses them on the real event or retry', () => {
  const slots = createFeedbackSlots(0), locks = Array.from({length:6},()=>({dueMs:420}));
  const hint = (ageMs, limit = 8, targets = locks) => eruptionNumberReserve({
    sceneEpoch:0,contentPlan:{...content,numberLimit:limit},
    volleys:{pending:[{id:ERUPTION,ageMs,locks:targets}]}
  });
  assert.equal(hint(0),undefined);
  assert.equal(hint(420),undefined);
  assert.equal(hint(120,8,[locks[0],{dueMs:421}]),undefined);
  assert.equal(hint(120,8,[locks[0]]),undefined);
  for (let i=1; i<=6; i++) {
    const ticket = slots([],[],hint(i*60));
    assert.equal(ticket.nodes.length,i);
    assert.ok(ticket.nodes.every(n=>n.attrs.visible==='false' && n.tag==='ms-damage-number'));
    ticket.commit();
  }
  const prepared = slots([],[],hint(360));
  assert.equal(prepared.nodes.length,6);
  const keys = prepared.nodes.map(n=>n.key);
  const nodes = keys.map((_,i)=>({tag:'ms-damage-number',key:'event:'+i,attrs:{visible:'true'},data:{eventId:i}}));
  const events = nodes.map(({key})=>({key}));
  const impact = () => slots(nodes,events);
  const rejected = impact(), retry = impact();
  assert.deepEqual(retry.nodes,rejected.nodes);
  assert.deepEqual(retry.nodes.map(n=>n.key),keys);
  assert.deepEqual(retry.nodes.map(n=>n.data),nodes.map(n=>n.data));
  retry.commit();
  assert.throws(()=>rejected.commit(),/stale/);
  assert.equal(slots(nodes,events,hint(360,6)).nodes.length,6);
  assert.equal(slots(nodes,events,hint(360,8)).nodes.length,7);
  assert.deepEqual(slots([],[],hint(360)).nodes.map(n=>n.key),keys);
});

test('Locked Eruption flashes stay hidden until simultaneous real hits, including misses and retries', () => {
  const {runtime,feedback} = feedbackWorld(undefined,3);
  const hit = content.skills['5121005'].effects.hit;
  const contentPlan = {...content,skills:{[ERUPTION]:{effects:{hit}}}};
  const locks = runtime.mobs.map((m,i) => ({key:m.instanceId,dueMs:400,x:i*20,y:0}));
  const cast = {id:ERUPTION,serial:9,facing:'right',locks};
  const projection = createAttackFeedbackProjection(content), slots = createFeedbackSlots(0);
  const prepare = ageMs => projection.prepare({...feedback,contentPlan,
    volleys:{pending:[{...cast,ageMs}]}},runtime);
  const cache = new Map();
  const state = ageMs => ({...feedback,contentPlan,volleys:{pending:[{...cast,ageMs}]}});
  const empty = () => ({nodes:[],dynamics:[]});
  assert.equal(prepare(0).output.nodes.length,0);
  for (const time of [100,200,300]) {
    const output = empty();
    bindEruptionHits(output,state(time),runtime,cache);
    assert.equal(output.nodes.length,time/100);
    assert.ok(output.nodes.every(n=>n.attrs.visible==='false' && n.attrs['elapsed-ms']==='0'));
    slots(output.nodes,output.dynamics).commit();
  }
  const hits = [0,2].map(i=>({key:'actual:'+i,castSerial:9,skillId:ERUPTION,targetInstanceId:locks[i].key}));
  function impact() {
    const output = {nodes:hits.map(({key},i)=>({key,tag:'ms-effect',data:{clip:hit.clip},
      attrs:{visible:'true','world-x':String(80+i),'elapsed-ms':'10'}})),
      dynamics:hits.map(({key},i)=>({key,orderKey:{eventSequence:i+42}}))};
    bindEruptionHits(output,{...state(410),hits},runtime,cache);
    return slots(output.nodes,output.dynamics);
  }
  const rejected = impact(), retry = impact();
  assert.deepEqual(retry.nodes,rejected.nodes);
  assert.deepEqual(retry.nodes.map(n=>n.attrs.visible),['true','false','true']);
  assert.deepEqual(retry.nodes.filter(n=>n.attrs.visible==='true').map(n=>n.attrs['world-x']),['80','81']);
  assert.equal(retry.nodes[2].attrs['elapsed-ms'],'10');
  assert.equal(retry.dynamics[2].orderKey.eventSequence,43);
  assert.deepEqual(retry.nodes.map(n=>n.data===cache.get(n.data.presentation.effectKey).node.data),[true,true,true]);
  retry.commit();
  assert.throws(()=>rejected.commit(),/stale/);
  const skipped = empty();
  bindEruptionHits(skipped,state(400),runtime,new Map());
  assert.deepEqual(skipped,empty());
});

function areaScene(id, count) {
  const {runtime, feedback} = feedbackWorld(undefined, count);
  const clip = {frames:[{durationMs:100}]};
  const effect = {clip, durationMs:100};
  const tile = id === '2111003' ? {mist:{lt:[-200,-150],rb:[200,150]},durationMs:40000,
    clip:{frames:Array(11).fill({durationMs:800})}} : id === '12111005'
    ? {durationMs:720,clip:{frames:Array(12).fill({durationMs:60})}} : effect;
  const skills = {[id]:{effects:{status:effect, ['tile'+id+'/0']:tile}}};
  const contentPlan = {...content, skills};
  const projection = createAttackFeedbackProjection(content);
  const slots = createFeedbackSlots(0);
  const scene = createSceneProjection({key:'root',tag:'ms-scene-view',attrs:{},data:{},children:[]});
  const consumed = new Set();
  const receivers = runtime.mobs.map(m => ({key:m.instanceId, spawnedAt:0, body:{left:0,right:10,top:0,bottom:20}}));
  function prepare(areas, atMs) {
    const ticket = projection.prepare({...feedback, contentPlan, areas, atMs}, runtime);
    const {nodes,dynamics,tiles} = ticket.output;
    const hosts = slots(nodes,dynamics);
    const batch = scene.prepare({children:hosts.nodes});
    return {nodes,tiles,hosts,batch,commit() {
      publishSceneChanges({update(){},patch({ops}) {
        for (const op of ops) if (op.op === 'insert') {
          assert.ok(!consumed.has(op.node.key), 'retired render key was inserted again');
          consumed.add(op.node.key);
        }
      }},batch);
      batch.commit(); hosts.commit(); ticket.commit();
    }};
  }
  return {prepare, receivers, consumed};
}

const persistentAreas = [
  ['12111005', 'Flame Gear', {lt:[-200,-250], rb:[200,30], chance:80, durationMs:40000}],
  ['2111003', 'Poison Mist', {lt:[-200,-150], rb:[200,150], chance:70, durationMs:40000}],
];

for (const [id, name, spec] of persistentAreas) test(`overlapping ${name} keeps one clock and status host through source expiry`, () => {
  const {prepare,receivers,consumed} = areaScene(id,1);
  let areas, identity;
  const sources = [], pulses = [];
  for (let t=0; t<=40500; t+=20) {
    const serial = t===0 ? 13 : t===1500 ? 14 : null;
    const placement = serial && {id,serial,spec,origin:{worldX:serial===13 ? 0 : 100,worldY:0}};
    const result = stepAreas(areas, {receivers,placement,roll:()=>0});
    areas = result.state;
    for (const pulse of result.pulses) pulses.push([t,pulse.serial]);
    if (![2500,4000,4500,6000,40000,40500].includes(t)) continue;
    const frame = prepare(areas,t);
    assert.equal(frame.nodes.length,1);
    assert.equal(new Set(frame.tiles.map(tile=>tile.key)).size,t<40000?2:1);
    assert.equal(frame.nodes[0].data.presentation.notifyReady, false);
    identity ??= frame.nodes[0].data.presentation.effectKey;
    assert.equal(frame.nodes[0].data.presentation.effectKey,identity);
    sources.push(frame.hosts.dynamics[0].orderKey.effectOrder[1]);
    frame.commit();
  }
  assert.deepEqual(sources,[13,13,13,13,14,14]);
  assert.deepEqual(pulses,Array.from({length:38},(_,i)=>[3500+i*1000,i===37?14:13]));
  assert.equal(consumed.size,1);
});

for (const [id,name,spec] of persistentAreas) test(`fully covered ${name} cannot roll early and is first published at its live clock`,()=>{
  const {prepare,receivers} = areaScene(id,1);
  const zone = (serial,lane,ageMs) => ({id,serial,lane,spec,ageMs,nextCheck:2500,origin:{worldX:0,worldY:0}});
  const first = stepAreas({zones:[zone(1,0,39960),zone(2,1,2480)],statuses:[]},
    {receivers,roll:()=>assert.fail('duplicate area rolled')}).state;
  const before = prepare(first,39980);
  assert.deepEqual(before.tiles.map(t=>t.orderSerial),[1]);
  assert.equal(first.statuses.length,0);
  before.commit();
  const after = prepare(stepAreas(first,{receivers}).state,40000);
  assert.deepEqual(after.tiles.map(t=>t.orderSerial),[2]);
  assert.equal(after.tiles[0].timing['elapsed-ms'],String(id==='2111003' ? 2520 : 2520 % 720));
  if (id==='2111003') assert.equal(after.tiles[0].clip.particles.sprites.length,22);
  after.commit();
});

test('Fire Poison Combination retains the original impact across refreshes and recycles paged markers', () => {
  const id = '2111006', {prepare,receivers,consumed} = areaScene(id,STATUS_SLOTS+1);
  const spec = {chance:70, durationMs:40000};
  const impact = ({key,spawnedAt},i) => ({id,key,spawnedAt,serial:i+1,spec});
  // Synthetic crowd for the page boundary. Each target has a distinct projectile source.
  let areas;
  const pages = [];
  for (let t=0; t<=1000; t+=20) {
    const impacts = t === 0 ? receivers.map(impact) : t === 200 ? [impact(receivers[0],100)] : [];
    const result = stepAreas(areas,{receivers,impacts,roll:()=>0});
    areas = result.state;
    if (t === 1000) {
      assert.equal(result.pulses.find(p=>p.targets[0].key===receivers[0].key).serial,1);
      assert.equal(areas.statuses[0].remainingMs,39200);
    }
    if (t % 400) continue;
    const frame = prepare(areas,t);
    assert.equal(frame.tiles.length,0);
    pages.push(frame.nodes.map(n=>n.data.presentation.effectKey));
    frame.commit();
  }
  assert.equal(pages[0].length,STATUS_SLOTS);
  assert.equal(pages[1].length,1);
  assert.deepEqual(pages[2],pages[0]);
  assert.equal(consumed.size,STATUS_SLOTS);
});

test('paged area markers can disappear, return, retry publication and rebind after respawn', () => {
  const id='2111003', {prepare,receivers,consumed}=areaScene(id,STATUS_SLOTS+1);
  const frame = (ageMs,spawnedAt=0) => prepare({zones:[],statuses:receivers.map(({key}) =>
    ({id,key,serial:1,ageMs,spawnedAt}))},2500+ageMs);
  const first=frame(0);
  assert.equal(first.nodes.length,STATUS_SLOTS);
  first.commit();
  const page=frame(400);
  assert.equal(page.nodes.length,1);
  assert.equal(page.hosts.nodes.filter(n=>n.attrs.visible==='true').length,1);
  page.commit();
  const rejected=frame(800);
  assert.throws(()=>publishSceneChanges({update(){throw Error('reject page');}},rejected.batch),/reject page/);
  const retry=frame(800);
  assert.deepEqual(retry.batch.nodes,rejected.batch.nodes);
  retry.commit();
  assert.throws(()=>rejected.hosts.commit(),/stale/);
  const respawn=frame(800,1);
  assert.notEqual(respawn.nodes[0].data.presentation.effectKey,first.nodes[0].data.presentation.effectKey);
  respawn.commit();
  assert.equal(consumed.size,STATUS_SLOTS);
});

test("one scene candidate merges target attachments, foreground numbers and death/retirement; failed publication is retryable", () => {
  const w = setup(); until(w, 540);
  const targetId = w.feedback.hits[0].targetInstanceId, binding = w.session.active.bindings[targetId];
  const oldRoot = w.root, oldAttrs = w.session.active.attrs, failed = prepare(w);
  assert.throws(() => failed.publish(() => { throw new Error("publication failed"); }), /publication failed/);
  assert.equal(w.root, oldRoot); assert.equal(w.session.active.attrs, oldAttrs);
  const accepted = publish(w); const byKey = new Map(w.root.children.map(n => [n.key, n]));
  const host = byKey.get(binding.hostKey), hit = byKey.get(w.feedback.hits[0].key), marker = byKey.get(w.feedback.markers[0].key);
  assert.equal(host.children[0].attrs.action, "hit1"); assert.ok(Number(host.attrs["stack-rank"]) < Number(hit.attrs["stack-rank"]));
  assert.ok(Number(hit.attrs["stack-rank"]) < Number(marker.attrs["stack-rank"]));
  assert.equal(w.session.active.ranks.orderedKeys.at(-1), w.root.children.find(n => n.tag === "ms-damage-number").key);
  assert.throws(() => accepted.publish(() => assert.fail("old publication must not run")), /stale/);
  until(w, 1800); const death = publish(w);
  assert.ok(death.removeKeys.includes(hit.key)); assert.ok(death.removeKeys.includes(marker.key));
  assert.ok(!w.root.children.some(n => n.tag === "ms-effect"));
  assert.equal(w.root.children.find(n => n.key === binding.hostKey).children[0].attrs.action, "die1");
  const target = w.session.active.runtime.mobs.find(m => m.instanceId === targetId);
  while (target.combat.life !== "retired") until(w, w.attack.atMs + 20);
  const before = captureSnapshot(w.session.active.runtime), retirement = prepare(w);
  assert.ok(retirement.removeKeys.includes(binding.hostKey));
  assert.throws(() => retirement.publish(() => { throw new Error("retirement failure"); }), /retirement failure/);
  assert.deepEqual(captureSnapshot(w.session.active.runtime), before);
  const retry = publish(w); assert.ok(retry.removeKeys.includes(binding.hostKey));
  assert.ok(!w.root.children.some(n => n.key === binding.hostKey));
  assert.equal(w.session.active.scene.isCurrent(targetId, binding), false);
});

test("stale render candidate is rejected BEFORE external publication and projection never advances business/RNG", () => {
  const w = setup(); until(w, 540); const before = captureSnapshot(w.session.active.runtime);
  prepare(w); prepare(w); assert.deepEqual(captureSnapshot(w.session.active.runtime), before);
  const pending = prepare(w); until(w, 560);
  assert.throws(() => pending.publish(() => assert.fail("must reject before publish")), /stale/);
  publish(w); assert.equal(w.feedback.hits[0].ageMs, 20);
  until(w, 580); const attrs = prepare(w);
  assert.equal(attrs.structural, false); assert.ok(attrs.patches.some(p => p.attrs.set["elapsed-ms"]));
  attrs.publish((root, update) => { assert.equal(update.structural, false); w.root = root; });
  w.feedback = clearAttackFeedback(w.feedback, { numbers: true }); w.publisher.clear();
  publish(w); assert.ok(!w.root.children.some(n => ["ms-effect", "ms-damage-number"].includes(n.tag)));
});

test('overlapping lines and channel pulses sort by event, including after a host is recycled', () => {
  const w = setup();
  until(w,540);
  const {runtime} = w.session.active, hit = w.feedback.hits[0];
  assert.equal(hit.eventSequence,undefined); // This fixture has a single flash per target.
  const projection = createAttackFeedbackProjection(content);
  const slots = createFeedbackSlots(0);
  for (const events of [[1,2,3,4],[2,3,4,5],[6,7],[7,8,9]]) {
    const hits = events.map(eventSequence=>({...hit,key:'line:'+eventSequence,eventSequence,ageMs:0}));
    const {nodes,dynamics} = projection.project({...w.feedback,numbers:[],markers:[],hits},runtime);
    const hosts = slots(nodes,dynamics);
    const frame = w.session.prepareRender(plan.fieldState.player,[],hosts.dynamics);
    const keys = hits.map(h=>hosts.nodes.find(n=>n.data.presentation.effectKey===h.key).key);
    assert.deepEqual(frame.ranks.orderedKeys.filter(key=>keys.includes(key)),keys);
    hosts.commit();
    frame.commit();
  }
  w.session.close(540);
});

test('a monster casting on the same serial as a player hit keeps all attached layers on retry', () => {
  const w = setup();
  until(w, 540);
  const {runtime, bindings} = w.session.active;
  const hit = w.feedback.hits[0];
  const attack = createAttackFeedbackProjection(content).project(w.feedback, runtime);
  const effects = ['effect', 'ball', 'hit', 'caster', 'buff'].map((key, componentIndex) => ({
    key, componentIndex, orderSerial: hit.castSerial, relation: 'after',
    owner: {kind: 'mob', instanceId: hit.targetInstanceId},
  }));
  const prepare = () => w.session.prepareRender(plan.fieldState.player, effects, attack.dynamics);
  const pending = prepare(), retry = prepare();
  assert.deepEqual(pending.ranks.orderedKeys, retry.ranks.orderedKeys);
  const host = bindings[hit.targetInstanceId].hostKey;
  const ranks = retry.ranks.ranks;
  for (const {key} of effects) {
    assert.ok(Number(ranks[host]) < Number(ranks[key]));
    assert.ok(Number(ranks[key]) < Number(ranks[hit.key]));
  }
  retry.commit();
  assert.throws(() => pending.commit(), /stale/);
  w.session.close(540);
});
