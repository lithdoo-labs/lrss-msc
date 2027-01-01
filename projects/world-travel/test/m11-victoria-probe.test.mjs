import test from 'node:test';
import assert from 'node:assert/strict';
import {createVictoriaProbe} from '../scripts/m11/victoria-probe.mjs';

function element(attrs){
  return {attrs,isConnected:true,getAttribute:name=>attrs[name]??null};
}
function fixture(){
  const numbers=[],effects=[];
  const resources={decodes:3,decodesByNamespace:{'resource.Skill':2}};
  const scene=element({visible:'true','camera-x':'0','camera-y':'-5.5'});
  scene.querySelector=()=>scene.player;
  const document={
    getElementsByTagName:name=>name==='ms-damage-number'?numbers:name==='ms-effect'?effects:[],
    querySelector:name=>name==='ms-scene-view'?scene:name==='ms-viewport-frame'?{getRenderResourceService:()=>resources}:null,
  };
  function add(eventId,key='basic/NoRed1/3',sceneEpoch=0){
    const data={presentation:{sceneEpoch,eventId},glyphs:[{resource:{namespace:'resource.Effect',key}}]};
    const node=element({visible:'true','data-render-state':'ready','elapsed-ms':'0'});
    numbers.push(Object.assign(node,{parentElement:scene,_data:data,_painted:data}));
    return node;
  }
  // As in the USB collector, there are no module bindings in the page.
  const start=()=>new Function('document','return ('+createVictoriaProbe+')()')(document);
  const diagnostic=observer=>new Function('document','performance','PerformanceObserver',
    'return ('+createVictoriaProbe+')(true)')(document,{timeOrigin:1000,now:()=>34},observer);
  function effect(key,resource='skill/3211004/special/0/0'){
    const node=element({visible:'true','data-render-state':'ready'});
    const data={presentation:{sceneEpoch:3,effectKey:key},clip:{frames:[{resource:{key:resource}}]}};
    effects.push(Object.assign(node,{parentElement:scene,_data:data,_draws:0,_resizes:0,_canvas:{width:20,height:101}}));
    return node;
  }
  return {scene,start,add,diagnostic,effect,resources,document};
}

test('Victoria probe samples world and camera independently across avatar changes',()=>{
  const {scene,start}=fixture();
  const probe=start();
  probe.sample(10);
  scene.player={...element({'data-action':'stand','data-frame':'0'}),parentElement:element({'world-x':'-2.5','world-y':'0'})};
  probe.sample(26);
  scene.player.isConnected=false;
  scene.player={...element({'data-action':'shoot','data-frame':'1'}),parentElement:element({'world-x':'0'})};
  scene.attrs['camera-y']='1';
  probe.sample(43);
  assert.deepEqual(probe.result().positions,[
    [10,null,null,0,-5.5],[26,-2.5,0,0,-5.5],[43,0,null,0,1],
  ]);
  probe.sample(60);
  scene.player.attrs['data-expression-frame']='2';
  probe.sample(77);
  assert.deepEqual(probe.result().poses,[[26,'stand','0',null],[43,'shoot','1',null],[77,'shoot','1','2']]);
});

test('Motion observer preserves coordinate changes between callbacks and disconnects',()=>{
  const {scene,document}=fixture();
  let now=0,notify,connected;
  const field={_animationPaints:14};
  document.querySelectorAll=()=>[field];
  scene.player={...element({}),parentElement:element({'world-x':'1','world-y':'0'})};
  class Observer{
    constructor(fn){notify=fn}
    observe(){connected=true}
    disconnect(){connected=false}
  }
  const start=new Function('document','performance','MutationObserver',
    'return ('+createVictoriaProbe+')("motion")');
  const probe=start(document,{timeOrigin:1000,now:()=>now},Observer);
  probe.sample(1000);
  assert.ok(connected);
  now=5;
  scene.player.parentElement.attrs['world-x']='2';
  notify();
  notify();
  now=10;
  scene.attrs['camera-x']='3';
  notify();
  field._animationPaints++;
  now=17;
  probe.sample(1016);
  const {motion,timing}=probe.result();
  assert.equal(connected,false);
  assert.equal(timing,undefined);
  assert.deepEqual(motion,{frames:[[1000,14],[1017,15]],
    applied:[[1000,1,0,0,-5.5],[1005,2,0,0,-5.5],[1010,2,0,3,-5.5]]});
});

test('Victoria probe records first ready outgoing line per scene and event, excluding old rows',()=>{
  const {add,start,scene}=fixture();
  const old=add('old');
  old.attrs['data-render-state']='loading';
  const probe=start();
  old.attrs['data-render-state']='ready';
  add('miss','basic/NoRed0/Miss');
  add('incoming','basic/NoViolet1/7');
  add('zero','basic/NoRed1/0');
  add('other')._data.glyphs[0].resource.namespace='resource.Other';
  add('hidden').attrs.visible='false';
  add('retired')._painted=null;
  add('expired').attrs['elapsed-ms']='1000';
  delete add('missing').attrs['elapsed-ms'];
  const line=add('hit');
  line.attrs['data-render-state']='loading';
  probe.sample(10);
  line.attrs['data-render-state']='ready';
  scene.attrs.visible='false';
  probe.sample(26);
  scene.attrs.visible='true';
  probe.sample(43);
  add('hit');
  add('hit','basic/NoRed1/4',1);
  probe.sample(60);
  probe.sample(77);
  assert.deepEqual(probe.result().hits,[[43,0,'hit'],[60,1,'hit']]);
});

test('Victoria timing distinguishes dormant slots, bindings, packed arrows and draw deltas',()=>{
  const {diagnostic,start,effect,scene,resources}=fixture();
  const spare=effect('old');
  spare.attrs.visible='false';
  spare._draws=7;
  spare._resizes=2;
  assert.equal('timing' in start().result(),false);
  const probe=diagnostic();
  const arrow=effect('arrow');
  arrow.attrs['world-x']='893';
  arrow.attrs['world-y']='-100';
  arrow.attrs.instances='[[0,0],[40,20],[50,30]]';
  arrow._draws=1;
  arrow._resizes=1;
  arrow._canvas.width=128;
  const hit=effect('hit','skill/3211004/hit/0');
  hit._offscreen=true;
  hit.attrs['data-render-state']='loading';
  resources.decodes+=2;
  resources.decodesByNamespace['resource.Skill']++;
  probe.sample(1010);
  spare.attrs.visible='true';
  spare._data.presentation.effectKey='new';
  spare._draws++;
  arrow.attrs.visible='false';
  hit._canvas._spriteImage={};
  hit._draws++;
  probe.sample(1026);
  scene.attrs.visible='false';
  probe.sample(1043);
  const {frames,bindings,loaf}=probe.result().timing;
  assert.equal(loaf,null);
  assert.deepEqual(bindings[1].slice(5),[893,-100,arrow.attrs.instances]);
  assert.deepEqual(frames[0],{raf:1010,callback:1034,slots:3,visible:2,ready:1,offscreen:1,
    arrows:3,arrowHosts:1,arrowBatches:1,created:2,rebound:0,draws:1,resizes:1,
    arrowDraws:1,canvasPixels:128*101,imageDraws:0,decodes:2,skillDecodes:1});
  assert.deepEqual(bindings.map(row=>row.slice(0,4)),[
    [null,0,3,'old'],[1010,1,3,'arrow'],[1010,2,3,'hit'],[1026,0,3,'new'],
  ]);
  assert.equal(frames[1].created,0);
  assert.equal(frames[1].rebound,1);
  assert.equal(frames[1].draws,2);
  assert.equal(frames[1].resizes,0);
  assert.equal(frames[1].arrows,1);
  assert.equal(frames[1].canvasPixels,20*101);
  assert.equal(frames[1].imageDraws,1);
  assert.equal(frames[2].visible,0);
  assert.equal(frames[2].offscreen,0);
  assert.equal(frames[2].draws,0);
});

test('Victoria binding captures a clear before repaint and restores inherited methods',()=>{
  const {document,diagnostic}=fixture();
  class Sprite {
    receiveRenderData(data){this._canvas.width=this._canvas.height=0;return data;}
  }
  class Effect extends Sprite {}
  document.defaultView={customElements:{get:()=>Effect}};
  const probe=diagnostic(),host=new Effect();
  host._canvas={width:20,height:101};
  assert.equal(host.receiveRenderData(7),7);
  host._canvas.width=80;
  probe.sample(1050);
  probe.sample(1066);
  const {frames}=probe.result().timing;
  assert.deepEqual(frames.map(f=>f.clears),[1,0]);
  assert.equal(Object.hasOwn(Effect.prototype,'receiveRenderData'),false);
});

test('Victoria timing aligns long animation frames and drains the observer on finish',()=>{
  const {diagnostic}=fixture();
  let disconnected=0;
  class Observer{
    static supportedEntryTypes=['long-animation-frame'];
    constructor(collect){this.collect=collect}
    observe({type}){
      assert.equal(type,'long-animation-frame');
      this.collect({getEntries:()=>[{startTime:2,duration:72,blockingDuration:10,renderStart:32,styleAndLayoutStart:43}]});
    }
    takeRecords(){return [{startTime:83,duration:56,blockingDuration:6,renderStart:0,styleAndLayoutStart:0}]}
    disconnect(){disconnected++}
  }
  const probe=diagnostic(Observer);
  assert.deepEqual(probe.result().timing.loaf,[
    {start:1002,duration:72,blockingDuration:10,renderStart:1032,styleAndLayoutStart:1043},
    {start:1083,duration:56,blockingDuration:6,renderStart:0,styleAndLayoutStart:0},
  ]);
  probe.result();
  assert.equal(disconnected,1);
});
