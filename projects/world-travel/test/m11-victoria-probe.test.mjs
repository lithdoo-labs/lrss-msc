import test from 'node:test';
import assert from 'node:assert/strict';
import {createVictoriaProbe} from '../scripts/m11/victoria-probe.mjs';

function element(attrs){
  return {attrs,isConnected:true,getAttribute:name=>attrs[name]??null};
}
function fixture(){
  const numbers=[];
  const scene=element({visible:'true','camera-x':'0','camera-y':'-5.5'});
  scene.querySelector=()=>scene.player;
  const document={
    getElementsByTagName:name=>name==='ms-damage-number'?numbers:[],
    querySelector:name=>name==='ms-scene-view'?scene:null,
  };
  function add(eventId,key='basic/NoRed1/3',sceneEpoch=0){
    const data={presentation:{sceneEpoch,eventId},glyphs:[{resource:{namespace:'resource.Effect',key}}]};
    const node=element({visible:'true','data-render-state':'ready','elapsed-ms':'0'});
    numbers.push(Object.assign(node,{parentElement:scene,_data:data,_painted:data}));
    return node;
  }
  // As in the USB collector, there are no module bindings in the page.
  const start=()=>new Function('document','return ('+createVictoriaProbe+')()')(document);
  return {scene,start,add};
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
