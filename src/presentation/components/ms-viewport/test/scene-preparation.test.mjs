import test from 'node:test';
import assert from 'node:assert/strict';
import {ScenePreparation} from '../src/scene-preparation.mjs';
import {collectRenderResources,collectAtlasResources} from '../../../rendering/render-preparation.mjs';
const frame={width:2,height:2,resource:{namespace:'resource.Skill',key:'test',contentVersion:`sha256:${'a'.repeat(64)}`}};
function setup() {
  const reads=[],states=[];let frames=[frame];
  const root={localName:'ms-scene-view',querySelectorAll:()=>[],getRenderPreparation:()=>({state:'ready',resources:frames})};
  const service={client:{},config:{maxDecodedBytes:1000,prepareTimeoutMs:5000},acquire(){let resolve,reject;const ready=new Promise((a,b)=>{resolve=a;reject=b;});const lease={ready,released:false,release(){this.released=true;}};reads.push({resolve,reject,lease});return lease;}};
  const host={removeEventListener(){},firstElementChild:root,ownerDocument:{querySelectorAll:()=>[]},getRenderResourceService:()=>service};
  const prep=new ScenePreparation(host,s=>states.push(s));prep.schedule=()=>{};
  return {prep,host,root,reads,states,setFrames:f=>{frames=f;}};
}
test('a failed old-root promise cannot fail the new scene before MutationObserver runs',async t=>{
  const f=setup();t.after(()=>f.prep.disconnect());f.prep.check();const old=f.reads[0];
  f.host.firstElementChild={...f.root};old.reject(Error('old root'));await Promise.resolve();assert.notEqual(f.prep.state,'error');
  f.prep.check();assert.equal(old.lease.released,true);f.reads[1].resolve();await Promise.resolve();f.prep.check();assert.equal(f.prep.state,'ready');
});
test('same-root failure is checked against current declarations; removed resources cannot poison a replacement',async t=>{
  const f=setup();t.after(()=>f.prep.disconnect());f.prep.check();f.setFrames([]);f.reads[0].reject(Error('removed resource'));await Promise.resolve();
  f.prep.check();assert.equal(f.prep.state,'ready');assert.equal(f.reads[0].lease.released,true);
});
test('a current failure closes preparation; Retry advances generation and old completions stay invalid',async t=>{
  const f=setup();t.after(()=>f.prep.disconnect());f.prep.check();f.reads[0].reject(Error('current failure'));await Promise.resolve();f.prep.check();assert.equal(f.prep.state,'error');
  const old=f.prep.generation;f.prep.retry();assert.ok(f.prep.generation>old);f.prep.check();f.reads[1].resolve();await Promise.resolve();f.prep.check();assert.equal(f.prep.state,'ready');
  assert.deepEqual(f.states,['loading','error','loading','ready']);
});

test('animation rewrites do not repeat admission; state changes and subtree replacements do',t=>{
  let notify,options;
  const original=Object.getOwnPropertyDescriptor(globalThis,'MutationObserver');
  t.after(()=>{if(original)Object.defineProperty(globalThis,'MutationObserver',original);else delete globalThis.MutationObserver;});
  globalThis.MutationObserver=class {
    constructor(callback){notify=callback;}
    observe(_target,value){options=value;}
    disconnect(){}
  };
  const f=setup();f.host.addEventListener=()=>{};
  let scheduled=0;f.prep.schedule=()=>{scheduled++;};
  t.after(()=>f.prep.disconnect());f.prep.connect();
  assert.equal(options.attributeOldValue,true);
  assert.equal(scheduled,1);
  const target={getAttribute:()=> 'ready'};
  const record={type:'attributes',attributeName:'data-render-state',oldValue:'ready',target};
  for(let frame=0;frame<120;frame++)notify(Array(20).fill(record));
  assert.equal(scheduled,1,'unchanged NPC states must not repeat scene admission every frame');
  notify([{...record,oldValue:'loading'}]);
  assert.equal(scheduled,2,'completed first paint must reopen preparation');
  notify([{...record,attributeName:'data-resource-state',oldValue:'loading'}]);
  assert.equal(scheduled,3,'independent resource preparation must still notify');
  notify([{type:'childList'}]);
  assert.equal(scheduled,4,'a replaced scene must still invalidate preparation');
});

test('lease bursts rescan only at the barrier and recheck the latest participant state', async t => {
  const f = setup();
  t.after(() => f.prep.disconnect());
  f.setFrames(Array.from({length: 40}, (_, i) => ({...frame, resource: {...frame.resource, key: String(i)}})));
  let scheduled = 0;
  f.prep.schedule = () => { scheduled++; };
  f.prep.check();
  for (const read of f.reads.slice(0, -1)) {
    read.resolve();
    await Promise.resolve();
    f.prep.changed({target: {_state: 'ready'}});
  }
  assert.equal(f.prep.pending, 1);
  assert.equal(scheduled, 0);
  f.prep.changed({target: {_state: 'error'}});
  assert.equal(scheduled, 1);
  f.reads.at(-1).resolve();
  await Promise.resolve();
  assert.equal(scheduled, 2);
  f.prep.check();
  assert.equal(f.prep.state, 'ready');
});

test('prepared effects share scene admission until a resource, contract or budget changes', async t => {
  const f = setup();
  t.after(() => f.prep.disconnect());
  const effect = {...frame, resource: {...frame.resource}};
  f.prep.check();
  f.reads[0].resolve();
  await Promise.resolve();
  f.prep.check();
  const admitted = f.prep.admission;
  f.setFrames([frame, effect]);
  f.prep.check();
  assert.equal(f.prep.admission, admitted);
  assert.equal(f.reads.length, 1);
  f.setFrames([effect]);
  f.prep.check();
  assert.equal(f.prep.admission, admitted);
  effect.resource.key = 'replacement';
  f.prep.check();
  assert.notEqual(f.prep.admission, admitted);
  assert.equal(f.reads.length, 2);
  assert.equal(f.reads[0].lease.released, true);
  f.reads[1].resolve();
  await Promise.resolve();
  f.prep.check();
  assert.equal(f.prep.state, 'ready');
  const client = f.host.getRenderResourceService();
  client.config.maxDecodedBytes = 15;
  assert.throws(() => f.prep.check(), /RESOURCE_LIMIT/);
  client.config.maxDecodedBytes = 1000;
  f.setFrames([effect, {...effect, width: 4}]);
  assert.throws(() => f.prep.check(), /conflicting/);
  assert.equal(f.reads.length, 2);
  effect.width = '2';
  f.setFrames([effect]);
  assert.throws(() => f.prep.check(), /invalid scene/);
});

test('immutable monster pages cover generic effect requests, preserving dimensions, changes and final release', async t => {
  const f = setup();
  t.after(() => f.prep.disconnect());
  const png = Object.freeze({...frame, resource: Object.freeze({...frame.resource}), mime: 'image/png'});
  const pages = Object.freeze([png]);
  f.setFrames(pages);
  f.prep.check();
  f.reads[0].resolve();
  await Promise.resolve();
  f.prep.check();
  const admission = f.prep.admission;
  const effect = {getRenderPreparation: () => ({state: 'ready', resources: [frame]})};
  f.root.querySelectorAll = () => [effect];
  f.prep.check();
  assert.equal(f.prep.admission, admission);
  assert.equal(f.reads.length, 1);
  assert.equal(f.prep.state, 'ready');
  effect.getRenderPreparation = () => ({state:'ready', resources:[{...frame, width: 7}]});
  assert.throws(() => f.prep.check(), /conflicting/);
  f.root.querySelectorAll = () => [];
  f.setFrames(Object.freeze([Object.freeze({...png, width: 3})]));
  f.prep.check();
  assert.equal(f.reads.length, 2);
  assert.equal(f.reads[0].lease.released, true);
  f.setFrames([]);
  f.prep.check();
  assert.equal(f.reads[1].lease.released, true);
  assert.equal(f.prep.admission.images, 0);
});

test('transient PNG upgrades never modify the shared static contracts', t => {
  const {prep} = setup();
  t.after(() => prep.disconnect());
  const stable = Object.freeze([Object.freeze({...frame, resource:Object.freeze({...frame.resource})})]);
  const png = {...frame, mime:'image/png'};
  const collect = resources => prep.collectContracts([{resources:stable},{resources}]);
  const baseline = collect([]);
  assert.equal(collect([frame]), baseline);
  const overlay = collect([png, frame]);
  assert.notEqual(overlay, baseline);
  assert.deepEqual([...overlay.values()], [png]);
  assert.equal(collect([]), baseline);
  assert.deepEqual([...baseline.values()], [...stable]);
});

test('immutable sprite and atlas lists are reusable without freezing caller-owned references', () => {
  const mutable = {...frame.resource};
  const input = Object.freeze({resource:mutable,width:2,height:3});
  const live = collectRenderResources(input);
  assert.ok(!Object.isFrozen(mutable) && !Object.isFrozen(live));
  mutable.key = 'changed';
  assert.equal(live[0].resource.key,'changed');
  const page = Object.freeze({...input,resource:Object.freeze({...mutable})});
  for (const collect of [collectRenderResources,collectAtlasResources]) {
    const list = collect(page);
    assert.equal(collect(page),list);
    assert.ok(Object.isFrozen(list) && Object.isFrozen(list[0]));
    assert.throws(()=>{list[0].height=4;}, TypeError);
  }
  assert.equal(collectAtlasResources(page)[0].minSize,true);
  assert.equal(collectAtlasResources(page)[0].exactSize,false);
  assert.equal(collectRenderResources(page)[0].exactSize,undefined);
});

test('a burst of immutable owners keeps one scene union and one lease until the final release', async t => {
  const f=setup();
  t.after(()=>f.prep.disconnect());
  const list=()=>collectRenderResources(Object.freeze({...frame,resource:Object.freeze({...frame.resource})}));
  const first=list();
  f.setFrames(first);
  f.prep.check();
  f.reads[0].resolve();
  await Promise.resolve();
  const admitted=f.prep.admission, contracts=f.prep.leasedContracts;
  const effects=Array.from({length:20},()=>{
    const resources=list();
    return {localName:'ms-effect',getRenderPreparation:()=>({state:'ready',resources})};
  });
  f.root.querySelectorAll=()=>effects;
  f.prep.check();
  f.setFrames([]);
  while (effects.length) {
    f.prep.check();
    assert.equal(f.prep.leasedContracts,contracts);
    assert.equal(f.prep.admission,admitted);
    assert.equal(f.reads.length,1);
    assert.equal(f.reads[0].lease.released,false);
    effects.pop();
  }
  f.host.getRenderResourceService().config.maxDecodedBytes=15;
  f.setFrames(first);
  assert.throws(()=>f.prep.check(), /RESOURCE_LIMIT/);
  f.setFrames([]);
  f.prep.check();
  assert.equal(f.reads[0].lease.released,true);
  assert.equal(f.prep.admission.images,0);
});

test('immutable list changes restore generic MIME, reject conflicts and discard partial indexes', t=>{
  const {prep}=setup();
  t.after(()=>prep.disconnect());
  const make=(attrs={})=>Object.freeze([Object.freeze({...frame,...attrs,resource:Object.freeze({...frame.resource})})]);
  const generic=make(), png=make({mime:'image/png'});
  const collect=(...lists)=>prep.collectContracts(lists.map(resources=>({resources})));
  const plain=collect(generic);
  assert.deepEqual([...collect(png,generic,png).values()], [png[0]]);
  assert.deepEqual([...collect(png).values()], [png[0]]);
  assert.deepEqual([...collect(png,generic).values()], [png[0]]);
  assert.deepEqual([...collect(generic).values()], [generic[0]]);
  assert.deepEqual([...plain.values()], [generic[0]]);
  assert.throws(()=>collect(generic,png,make({width:0})),/invalid scene/);
  assert.deepEqual([...collect(generic).values()], [generic[0]]);
  assert.equal(collect().size,0);
});

test('same-scene body and effect waits stay local, while first frames and a replacement root block', async t => {
  const f=setup();
  t.after(()=>f.prep.disconnect());
  let state = 'loading';
  const player = {localName:'ms-world-item'};
  const body = {localName:'ms-avatar',parentElement:player,getRenderPreparation:()=>({state,resources:[]})};
  f.root.querySelectorAll = ()=>[body];
  f.prep.check();
  f.reads[0].resolve();
  await Promise.resolve();
  f.prep.check();
  assert.equal(f.prep.state,'loading');
  state = 'ready';
  f.prep.check();
  for (const kind of ['ms-morph','ms-avatar','ms-effect','ms-skill-resources']) {
    body.localName = kind;
    state = kind === 'ms-avatar' ? null : 'loading';
    f.prep.check();
    assert.equal(f.prep.state,'ready');
    assert.ok(f.prep.timer);
    state = 'ready';
    f.prep.check();
    assert.equal(f.prep.timer,null);
  }
  assert.ok(!f.states.slice(2).includes('loading'));
  state='loading';
  f.host.firstElementChild = {...f.root};
  f.prep.check();
  assert.equal(f.prep.state,'loading');
});

test('new local resources keep budget and failure semantics, shared scenery still blocks', async t => {
  const f=setup();
  t.after(()=>f.prep.disconnect());
  f.prep.check();
  f.reads[0].resolve();
  await Promise.resolve();
  f.prep.check();
  const next = {...frame,resource:{...frame.resource,key:'next'}};
  const effect = {localName:'ms-effect', getRenderPreparation:()=>({state:'loading',resources:[next]})};
  f.root.querySelectorAll=()=>[effect];
  f.prep.check();
  assert.equal(f.prep.pending,1);
  assert.equal(f.prep.state,'ready');
  assert.equal(f.reads.length,2);
  f.setFrames([frame,next]);
  f.prep.check();
  assert.equal(f.prep.state,'loading');
  f.reads[1].reject(Error('bad effect'));
  await Promise.resolve();
  f.prep.check();
  assert.equal(f.prep.state,'error');
  f.prep.retry();
  assert.equal(f.prep.state,'loading');
});

test('failed and stuck local paints still surface errors', async t => {
  for (const status of ['error','loading']) {
    const f=setup();
    t.after(()=>f.prep.disconnect());
    f.prep.check();
    f.reads[0].resolve();
    await Promise.resolve();
    f.prep.check();
    f.host.getRenderResourceService().config.prepareTimeoutMs = 1;
    f.root.querySelectorAll=()=>[{localName:'ms-effect',getRenderPreparation:()=>({state:status,resources:[]})}];
    f.prep.check();
    if (status==='loading') await new Promise(done=>setTimeout(done,20));
    assert.equal(f.prep.state,'error');
  }
});
