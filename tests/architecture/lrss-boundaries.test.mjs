import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import { createMapRuntimeRegistry, TickDriver, MapLifecycle, CommittedState, createPhaseDriver, Handler, prepareHandoff } from '../../src/simulation/index.mjs';

// An unrelated schema verifies that the extracted mechanics need no Adventure
// plan, Mob policy, 20 ms clock, presentation object or gameplay constants.
function world(onBaseCheck = () => {}) {
  const get = createMapRuntimeRegistry({
    assert: (condition, message) => assert.ok(condition, message),
    validate: value => assert.ok(Number.isSafeInteger(value.clock)),
    captureBase: value => JSON.stringify(value),
    matchesBase(value, base) { onBaseCheck(); return JSON.stringify(value) === base; },
    fork: structuredClone,
    freeze: value => Object.freeze(value),
    prepareInstall: (value, draft) => { const clock = draft.clock; return () => { value.clock = clock; }; },
    slots: () => [],
  });
  const runtime = { clock: 0 }, map = get(runtime);
  return { get, runtime, map };
}

test('Avatar residency is a revocable map view with one live movement owner across arrival, teleport and close',()=>{
  const a=world(),b=world(),handler=new Handler({avatarId:'avatar'});
  const movement=x=>Object.freeze({worldX:x,worldY:0,velocityX:0,velocityY:0});
  handler.movement=movement(1);
  const entry=handler.prepareArrival(a.map,handler.movement);
  assert.equal(a.map.avatar,null);assert.equal(entry.access.active,false);assert.equal(entry.access.movement,null);
  entry.assertCurrent();entry.install();const access=handler.avatar.residency;
  assert.equal(a.map.avatar,access);assert.equal(access.movement,handler.movement);
  handler.movement=movement(2);assert.equal(access.movement.worldX,2);
  const teleport=handler.prepareArrival(a.map,movement(3));assert.equal(teleport.access,access);teleport.install();
  const arrival=handler.prepareArrival(b.map,movement(4)),events=[];
  const ticket=prepareHandoff({assertCurrent:arrival.assertCurrent,
    publish(){events.push('publish');assert.equal(a.map.avatar,access);assert.equal(b.map.avatar,null);if(events.length===1)throw Error('render');},
    install:[()=>events.push('resources'),()=>events.push('combat'),arrival.install,()=>events.push('presentation')]});
  assert.throws(()=>ticket.commit(),/render/);assert.equal(handler.movement.worldX,3);assert.equal(access.active,true);
  ticket.commit();assert.deepEqual(events,['publish','publish','resources','combat','presentation']);
  assert.equal(a.map.avatar,null);assert.equal(access.active,false);assert.equal(access.movement,null);
  assert.equal(b.map.avatar,handler.avatar.residency);assert.equal(b.map.avatar.movement,handler.movement);
  assert.equal(JSON.stringify(a.runtime),'{"clock":0}');assert.equal(JSON.stringify(b.runtime),'{"clock":0}');
  assert.throws(()=>ticket.commit(),/already published/);
  const stale=handler.prepareArrival(a.map,movement(5));handler.prepareArrival(b.map,movement(6)).install();
  assert.throws(()=>stale.assertCurrent(),/Stale/);
  const other=new Handler({avatarId:'other'});assert.throws(()=>other.prepareArrival(b.map,movement(0)),/already has/);
  handler.prepareArrival(a.map,movement(7)).install();
  assert.notEqual(handler.avatar.residency,access);assert.equal(access.active,false);assert.equal(b.map.avatar,null);
  assert.equal(a.map.avatar.movement,handler.movement);
  const final=handler.avatar.residency;handler.close();assert.equal(final.active,false);assert.equal(b.map.avatar,null);
  assert.equal(a.map.avatar,null);assert.equal(handler.avatar.residency,null);assert.equal(handler.movement.worldX,7);assert.throws(()=>handler.prepareArrival(a.map,movement(0)),/closed/);
});

test('Avatar residency releases retired maps while the current view remains live',()=>{
  const moduleUrl=new URL('../../src/simulation/actor/avatar-residency.mjs',import.meta.url);
  // Use a fresh V8 isolate with explicit GC, outside the test runner's own references.
  execFileSync(process.execPath,['--expose-gc','--input-type=module'],{input:`
    import {AvatarResidency} from ${JSON.stringify(moduleUrl.href)};
    import assert from 'node:assert/strict';
    import {setImmediate} from 'node:timers/promises';
    const owner=new AvatarResidency('player',()=>42);
    const refs=Array.from({length:32},()=>{
      const map={avatar:null,installAvatarAccess(view){this.avatar=view;}};
      owner.prepare(map).install();
      return new WeakRef(map);
    });
    // A WeakRef's target stays alive until the end of the job that created it.
    for(let i=0;i<4;i++){await setImmediate();global.gc();}
    assert.equal(owner.current.movement,42);
    assert.equal(refs.pop().deref(),owner.current.map);
    assert.equal(refs.filter(ref=>ref.deref()).length,0,'Retained retired maps');
  `});
});

test('handoff checks precede publication and post-publication installation failure cannot replay publication',()=>{
  const events=[];let stale=true;
  const steps=[()=>{events.push('first');throw Error('install failed');},()=>events.push('last')];
  const ticket=prepareHandoff({assertCurrent(){if(stale)throw Error('stale');},publish:()=>events.push('published'),install:steps});
  steps.reverse();assert.throws(()=>ticket.commit(),/stale/);assert.deepEqual(events,[]);
  stale=false;assert.throws(()=>ticket.commit(),/install failed/);assert.deepEqual(events,['published','first']);
  assert.throws(()=>ticket.commit(),/already published/);assert.deepEqual(events,['published','first']);
});

test('Actor query grants use private projections, reject foreign maps and expire after each execution or departure',()=>{
  const a=world(),b=world(),handler=new Handler({avatarId:'actor'});
  const committed=Object.freeze({worldX:1,worldY:0,velocityX:0,velocityY:0});
  handler.movement=committed;handler.prepareArrival(a.map,committed).install();
  let privateX=2,captured;
  const providers={position:()=>Object.freeze({x:privateX})};
  const grant=handler.prepareAvatarQueries(a.map,providers);
  providers.position=()=>assert.fail('provider replacement must not change grant');
  assert.throws(()=>grant.use(b.map,()=>assert.fail()),/Foreign/);
  grant.use(a.map,view=>{captured=view;assert.equal(view.read('position').x,2);
    privateX=3;assert.equal(view.read('position').x,3);assert.equal(a.map.avatar.movement.worldX,1);
    assert.throws(()=>view.read('movement'),/not granted/);});
  assert.throws(()=>captured.read('position'),/closed/);assert.throws(()=>grant.use(a.map,()=>{}),/consumed/);
  grant.assertBinding(a.map); // Publication validation remains separate from executable scope.
  const failed=handler.prepareAvatarQueries(a.map,{position:()=>2});
  assert.throws(()=>failed.use(a.map,view=>{captured=view;throw Error('phase');}),/phase/);
  assert.throws(()=>captured.read('position'),/closed/);
  handler.prepareArrival(b.map,committed).install();assert.throws(()=>grant.assertBinding(a.map),/Inactive/);
  handler.prepareArrival(a.map,committed).install();assert.throws(()=>grant.assertBinding(a.map),/Inactive/);
  const closing=handler.prepareAvatarQueries(a.map,{position:()=>3});handler.close();
  assert.throws(()=>closing.use(a.map,()=>{}),/Inactive/);
});

test('map candidates isolate execution ownership and survive rejected publication without consuming state', () => {
  const { get, runtime, map } = world();
  const owner = { step: 0 }; map.executionOwner = owner;
  const work = draft => { draft.clock++; get(draft).executionOwner.step++; return draft.clock; };
  assert.throws(() => map.prepare(draft => { work(draft); throw Error('resolver'); }), /resolver/);
  assert.equal(runtime.clock, 0); assert.equal(owner.step, 0);
  const pending = map.prepare(work), stale = map.prepare(work);
  assert.ok(Object.isFrozen(pending.runtime));
  assert.throws(() => pending.publish(() => { throw Error('renderer'); }), /renderer/);
  assert.equal(runtime.clock, 0); assert.equal(map.executionOwner, owner);
  pending.publish(() => assert.equal(runtime.clock, 0));
  assert.equal(runtime.clock, 1); assert.equal(map.executionOwner.step, 1);
  assert.throws(() => pending.commit(), /stale/); assert.throws(() => stale.commit(), /stale/);
  const changed = map.prepare(work); map.executionOwner = { step: 1 };
  assert.throws(() => changed.commit(), /stale/);
});

test('tick driver commits a stopped private batch once and rejects edited inputs, changed owners and close', () => {
  let baseChecks = 0;
  const { runtime, map } = world(() => baseChecks++), driver = new TickDriver();
  let state = { steps: 0 };
  const ports = { assertActive() {}, assert: (ok, message) => assert.ok(ok, message), maxTicks: 4,
    prepare: work => map.prepare(work), readState: () => state,
    reduce(draft, prior, input) { draft.clock += input.delta; return { result: { steps: prior.steps + 1 }, runtime: draft }; },
    fingerprint: JSON.stringify, install: result => { state = result; } };
  const input = { delta: 7 };
  const pending = driver.prepareTicks(4, prior => { assert.equal(prior.steps, 0); return input; }, () => false, ports);
  assert.equal(pending.executed, 1); assert.equal(runtime.clock, 0);
  assert.throws(() => pending.publish(() => { throw Error('reject'); }), /reject/);
  assert.equal(baseChecks, 1, 'only the map publisher should check the map base during publish');
  input.delta = 9; assert.throws(() => pending.commit(), /stale/); input.delta = 7;
  pending.commit(); assert.equal(runtime.clock, 7); assert.equal(state.steps, 1);
  const stale = driver.prepareTicks(1, () => input, null, ports); driver.invalidate();
  assert.throws(() => stale.commit(), /stale/);
  const closing = driver.prepareTicks(1, () => input, null, ports); driver.close();
  assert.throws(() => closing.commit(), /closed/);
  assert.throws(() => driver.prepareTicks(1, () => input, null, ports), /closed/);
  assert.equal(runtime.clock, 7);
});


function lifecycleWorld(presentation) {
  let serial=0;
  const maps=new WeakMap();
  const lifecycle=new MapLifecycle({cache:new Map(),presentation,policy:{
    map(runtime){if(!maps.has(runtime))maps.set(runtime,{runtime});return maps.get(runtime);},
    lookup:(cache,id)=>cache.has(id)?{kind:'hit',entry:cache.get(id)}:{kind:'miss',reason:'absent'},
    restore:(id,entry)=>({kind:'restored',runtime:structuredClone(entry)}),
    sameMap:(runtime,id)=>runtime.id===id,
    create:id=>({id,serial:++serial,clock:0}),
    transition(cache,source,id){const next=new Map(cache);if(source.runtime.id!==id){next.delete(id);next.set(source.runtime.id,structuredClone(source.runtime));}return next;},
    cleanupIntervalMs:17,prune:cache=>new Map(cache),clear:()=>new Map(),
  }});
  const prepare=(id,view=null)=>{const selection=lifecycle.prepare(id,{}),token={};lifecycle.stage(token,selection,view);return {selection,token};};
  return {lifecycle,prepare};
}

test('logical lifecycle works without presentation and pauses/reuses/restores only committed maps',()=>{
  const {lifecycle,prepare}=lifecycleWorld();
  const first=prepare('a');assert.equal(lifecycle.current,null);lifecycle.publish(first.token,()=>{});
  const a=lifecycle.current;a.runtime.clock=7;lifecycle.invalidate();
  const same=prepare('a');assert.equal(same.selection.runtime,a.runtime);assert.equal(same.selection.cacheResult,'same-map');
  lifecycle.publish(same.token,()=>{});assert.equal(lifecycle.current.map,a.map);assert.equal(lifecycle.cache.size,0);
  const b=prepare('b');assert.throws(()=>lifecycle.publish(b.token,()=>{throw Error('reject');}),/reject/);
  assert.equal(lifecycle.current.runtime,a.runtime);assert.equal(lifecycle.cache.size,0);
  assert.throws(()=>lifecycle.publish(b.token,()=>assert.fail('consumed rejection')),/stale/);
  const retry=prepare('b');lifecycle.publish(retry.token,()=>{});
  assert.equal(lifecycle.cache.get('a').clock,7);
  const back=prepare('a');assert.equal(back.selection.cacheResult,'restored');
  lifecycle.publish(back.token,()=>{});assert.equal(lifecycle.current.runtime.serial,a.runtime.serial);assert.equal(lifecycle.current.runtime.clock,7);
  assert.equal(lifecycle.presentation,null);lifecycle.close(100);assert.equal(lifecycle.current,null);assert.equal(lifecycle.cache.size,0);
});

test('lifecycle releases only rejected target companions; cleanup and close invalidate pending handoffs',()=>{
  const events=[],{lifecycle,prepare}=lifecycleWorld({retire:p=>{if(p)events.push('retire '+p);},installed:()=>events.push('installed')});
  const a=prepare('a','scene a');lifecycle.publish(a.token,()=>events.push('publish a'));events.length=0;
  const b=prepare('b','rejected b');assert.throws(()=>lifecycle.publish(b.token,()=>{events.push('reject b');throw Error('publish');}),/publish/);
  assert.deepEqual(events,['reject b','retire rejected b']);assert.equal(lifecycle.presentation,'scene a');
  const stale=prepare('b','stale b');lifecycle.cleanup(16);stale.selection.runtime.clock=3;lifecycle.cleanup(17);
  assert.throws(()=>lifecycle.publish(stale.token,()=>assert.fail()),/stale/);assert.equal(lifecycle.current.runtime.id,'a');
  events.length=0;const accepted=prepare('b','scene b');lifecycle.publish(accepted.token,()=>events.push('publish b'));
  assert.deepEqual(events,['publish b','retire scene a','installed']);
  const pending=prepare('c','scene c');events.length=0;lifecycle.close(30);
  assert.deepEqual(events,['retire scene b','installed']);
  assert.throws(()=>lifecycle.publish(pending.token,()=>assert.fail()),/stale/);assert.equal(events.at(-1),'retire scene c');
  assert.throws(()=>lifecycle.prepare('a',{}),/closed/);
});


test('private phases and prepared committed state do not survive phase, projection or publication failures',()=>{
  const {runtime,map}=world(),state=new CommittedState({steps:0}),driver=new TickDriver(),seen=[];
  const phases=[0,1,2].map(index=>frame=>{frame.trace.push(index);frame.runtime.clock++;
    if(frame.input.failAt===index)throw Error('phase '+index);});
  const reduce=createPhaseDriver({begin:(runtime,prior,input)=>({runtime,prior,input,trace:[]}),phases,
    finish:frame=>({runtime:frame.runtime,result:{steps:frame.prior.steps+1,transient:frame.trace}})});
  phases.reverse(); // The executable phase sequence was fixed when the driver was created.
  let rejectState=false;
  const ports={assertActive(){},assert:(ok,message)=>assert.ok(ok,message),maxTicks:3,
    prepare:work=>map.prepare(work),readState:()=>({...state.value}),reduce,fingerprint:JSON.stringify,
    prepareState(result){if(rejectState)throw Error('state projection');seen.push('prepared');return state.prepare({steps:result.steps});},
    install(next){seen.push('installed');state.install(next);}};
  for(const failAt of [0,1,2]){
    assert.throws(()=>driver.prepareTicks(1,()=>({failAt}),null,ports),new RegExp('phase '+failAt));
    assert.equal(runtime.clock,0);assert.equal(state.value.steps,0);
  }
  rejectState=true;assert.throws(()=>driver.prepareTicks(1,()=>({}),null,ports),/state projection/);rejectState=false;
  assert.equal(runtime.clock,0);assert.equal(state.value.steps,0);
  const ticket=driver.prepareTicks(2,()=>({}),null,ports),before=state.value;
  assert.deepEqual(ticket.transient,[0,1,2]);assert.deepEqual(seen,['prepared']);
  assert.throws(()=>ticket.publish(()=>{assert.equal(state.value,before);throw Error('render');}),/render/);
  assert.equal(state.value,before);assert.equal(runtime.clock,0);
  ticket.publish(()=>{assert.equal(state.value,before);assert.equal(runtime.clock,0);});
  assert.equal(runtime.clock,6);assert.deepEqual(state.value,{steps:2});assert.ok(Object.isFrozen(state.value));
  assert.deepEqual(seen,['prepared','installed']);assert.throws(()=>ticket.commit(),/stale/);
});


test('Actor write scopes bind residency, close on failure and retain earlier committed effects',async()=>{
  const a=world(),b=world(),handler=new Handler({avatarId:'writer'});
  const movement={worldX:0,worldY:0,velocityX:0,velocityY:0};
  handler.prepareArrival(a.map,movement).install();
  let value=0,escaped;
  const providers={increment:()=>++value,fail:()=>{throw Error('write failed');}};
  const grant=handler.prepareAvatarWrites(a.map,providers);providers.increment=()=>{value=99;};
  assert.throws(()=>grant.use(b.map,()=>assert.fail()),/Foreign Actor write map/);
  assert.throws(()=>grant.use(a.map,writes=>{
    escaped=writes;assert.ok(Object.isFrozen(writes));
    assert.throws(()=>writes.write('ungranted'),/not granted/);
    assert.equal(writes.write('increment'),1);writes.write('fail');
  }),/write failed/);
  assert.equal(value,1);assert.throws(()=>escaped.write('increment'),/scope closed/);
  assert.throws(()=>grant.use(a.map,()=>assert.fail()),/already consumed/);
  const pending=handler.prepareAvatarWrites(a.map,{increment:()=>++value});
  handler.prepareArrival(b.map,movement).install();handler.prepareArrival(a.map,movement).install();
  assert.throws(()=>pending.use(a.map,()=>assert.fail()),/Inactive Avatar write binding/);
  handler.prepareAvatarWrites(a.map,{leave:()=>handler.prepareArrival(b.map,movement).install(),increment:()=>++value})
    .use(a.map,writes=>{writes.write('leave');assert.throws(()=>writes.write('increment'),/Inactive Avatar write binding/);});
  const delayed=handler.prepareAvatarWrites(b.map,{increment:()=>++value});
  await delayed.use(b.map,async writes=>{
    await Promise.resolve();assert.throws(()=>writes.write('increment'),/scope closed/);
  });
  const closing=handler.prepareAvatarWrites(b.map,{increment:()=>++value});handler.close();
  assert.throws(()=>closing.use(b.map,()=>assert.fail()),/Inactive Avatar write binding/);assert.equal(value,1);
});


test('legacy Avatar writes without a logical Map expire on first residency or Handler close',()=>{
  const handler=new Handler({avatarId:'legacy'}),a=world();let value=0;
  const providers={increment:()=>++value},grant=handler.prepareAvatarWrites(null,providers);
  assert.throws(()=>handler.prepareAvatarQueries(null,{}),/Inactive Avatar query binding/);
  grant.use(null,writes=>writes.write('increment'));assert.equal(value,1);
  const pending=handler.prepareAvatarWrites(null,providers);
  handler.prepareArrival(a.map,{worldX:0,worldY:0,velocityX:0,velocityY:0}).install();
  assert.throws(()=>pending.use(null,()=>assert.fail()),/Inactive Avatar write binding/);
  assert.throws(()=>handler.prepareAvatarWrites(null,providers),/Inactive Avatar write binding/);
  handler.prepareArrival(null,handler.movement).install();
  assert.throws(()=>pending.use(null,()=>assert.fail('old unbound grant revived')),/Inactive Avatar write binding/);
  handler.close();
  const closing=new Handler({avatarId:'legacy-close'}),last=closing.prepareAvatarWrites(null,providers);closing.close();
  assert.throws(()=>last.use(null,()=>assert.fail()),/closed|Inactive Avatar write binding/);assert.equal(value,1);
});
