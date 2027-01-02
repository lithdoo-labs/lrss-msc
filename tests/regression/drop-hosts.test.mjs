import {readPayload} from '../../tools/pwa/payload-records.mjs';
import {fileURLToPath} from 'node:url';
import {inspectStage} from '../../tools/pwa/offline-release.mjs';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMapHost} from '../../projects/boss-battle/systems/boss-map/runtime.mjs';
import {validateFieldTree} from '../../src/presentation/components/ms-field/src/validate.mjs';
import {buildArrivalMovementState} from '../../src/simulation/map/portal.mjs';
import {marketBatch} from '../../tools/testing/drop-scenes.mjs';
import {decodePng} from '../../src/presentation/components/ms-field/test/png-decode.mjs';

const viewport = {width:1000,height:700};
const {content} = JSON.parse(await readFile(new URL('../../projects/boss-battle/dist/installation-bundle.json',import.meta.url)));
const records = new Map(content.filter(e=>e.namespace==='struct.BossBattleField')
  .map(e=>[e.key,JSON.parse(Buffer.from(e.body,'base64'))]));
const market = records.get('bootstrap');
const nodes = state => state.root.children.filter(n=>n.key.startsWith('drop:e'));
const noop = () => {};

test('both release bundles match the 079 item and meso skill frames and audio evidence', async ()=>{
  const reference = JSON.parse(await readFile(new URL('../../docs/acceptance/evidence/msc-drops/cms079.json',import.meta.url)));
  const evidence = new URL('../../docs/acceptance/evidence/msc-meso-skills/',import.meta.url);
  const {skills} = JSON.parse(await readFile(new URL('cms079.json',evidence)));
  const frames = (await readFile(new URL('frames.csv',evidence),'utf8')).trim().split(/\r?\n/).slice(1)
    .map(row=>row.split(',')).filter(([,path])=>path==='effect' || path.startsWith('hit/'));
  assert.equal(frames.length,8+13+9*4);
  const dist = new URL('../../projects/world-travel/dist/',import.meta.url);
  let travel;
  try {
    travel = await readPayload(fileURLToPath(new URL('adventure-island-installation-bundle.json',dist)));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    // A staged install already contains the same records. Verify the pack and
    // entry digests before comparing the decoded sprites and sounds below.
    const stage = fileURLToPath(new URL('staging/adventure-island/',dist));
    travel = (await inspectStage(stage,{materialize:true})).bundle;
  }
  const record = namespace => JSON.parse(Buffer.from(travel.content.find(e=>e.namespace===namespace).body,'base64'));
  assert.deepEqual(record('struct.AdventureDropPlan'),{clips:market.drops.clips});
  const audio = record('struct.AdventureAudioPlan');
  for (const {path,sha256} of reference.sounds) {
    const key = path.split('/').at(-1);
    assert.equal(audio.drops[key],sha256);
    assert.deepEqual(audio.resources[sha256],market.drops.sounds[key]);
  }
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  for (const entries of [content,travel.content]) {
    const bytes = ref=>{
      const entry = entries.find(e=>e.key===ref.key && e.namespace===ref.namespace);
      const data = Buffer.from(entry.body,'base64');
      assert.equal('sha256:'+sha(data),ref.contentVersion);
      return data;
    };
    for (const sound of Object.values(market.drops.sounds)) bytes(sound);
    const preset = entries.find(e=>e.key==='chief-bandit' && e.namespace.endsWith('Loadouts'));
    const {set} = JSON.parse(Buffer.from(preset.body,'base64'));
    for (const [id,skill] of Object.entries(skills)) {
      for (const [type,ref] of Object.entries(skill.sounds)) {
        const cue = type==='Hit' ? 'hit'+id : id;
        assert.equal(sha(bytes(set.sounds[cue])),ref.sha256);
        assert.equal(audio.skills[cue],ref.sha256);
      }
    }
    for (const row of frames) {
      const [id,path,frame,start,end,width,height,x,y]=row;
      const clip = path==='effect' ? set.tracks.find(t=>t.id===id).clip : set.blasts[Number(path.slice(4))];
      const sprite = clip.frames[Number(frame)];
      assert.deepEqual([sprite.width,sprite.height,...sprite.origin,sprite.durationMs],
        [Number(width),Number(height),Number(x),Number(y),end-start]);
      assert.equal(sha(decodePng(bytes(sprite.resource)).rgba),row.at(-1),sprite.resource.key);
    }
    const page = decodePng(bytes(market.drops.clips['09000000'].frames[0].resource));
    for (const {path,frames} of reference.items) {
      const clip = market.drops.clips[path.split('/').at(-2)];
      for (const {frame,width,height,rgbaSha256} of frames) {
        const sprite = clip.frames[frame];
        assert.deepEqual([sprite.width,sprite.height,sprite.origin],[width,height,[width>>1,height>>1]]);
        const rows = Array.from({length:height},(_,i)=>{
          const offset = 4 * ((sprite.sourceY+i)*page.width+sprite.sourceX);
          return page.rgba.subarray(offset,offset+4*width);
        });
        assert.equal(sha(Buffer.concat(rows)),rgbaSha256);
      }
    }
  }
});

test('BB ships empty drop plans on every map and a new map starts with an empty field',()=>{
  for (const field of records.values()) {
    assert.equal(field.drops.batches,undefined);
    assert.deepEqual(Object.keys(field.drops.sounds).sort(),['DropItem','PickUpItem']);
    assert.equal(Object.keys(field.drops.clips).length,4);
  }
  const host = createMapHost(market);
  try {
    const next = host.publish({ticks:8,viewport,presses:['west']},noop,assert.fail);
    assert.deepEqual(next.drops.items,[]);
    assert.deepEqual(nodes(next),[]);
  } finally { host.close(); }
});

test('the stress scene keeps all 112 drops with distinct ranks and staggered launches',()=>{
  const field = structuredClone(market);
  const batch = marketBatch(field.mapId,field.player,field.footholdCollisionPlan.segments,{stress:true});
  field.drops.batches = [batch];
  assert.equal(new Set(batch.items.map(item=>item.art)).size,4);
  assert.equal(new Set(batch.items.map(item=>item.delayMs)).size,112);
  const host = createMapHost(field);
  try {
    for(let i=0;i<30;i++) host.publish({ticks:8,viewport,presses:[]},noop,noop);
    assert.equal(nodes(host.state).length,112);
    assert.equal(new Set(nodes(host.state).map(n=>n.attrs['stack-rank'])).size,112);
    assert.ok(host.state.drops.items.every(item=>item.state==='grounded'));
    assert.ok(validateFieldTree(host.state.root).ok);
  } finally { host.close(); }
});

test('Pianus attack residue stays above the 27th drop without moving the first 26 siblings',()=>{
  const field = structuredClone(records.get('map230040420'));
  const arrival = buildArrivalMovementState(field.portals[0],field.footholdCollisionPlan,
    {mapEnvironment:field.mapEnvironment,facing:'right'});
  const source = {x:arrival.worldX,y:arrival.worldY};
  const ground = {...source,layer:arrival.layer,platform:arrival.platform};
  const item = {art:'09000000',ground};
  const items = [...Array.from({length:26},()=>({...item,mode:2})),{...item,delayMs:90}];
  field.drops.batches = [{mapId:field.mapId,source,items}];
  const host = createMapHost(field,arrival);
  try {
    const advance = (ticks,publish=noop) => host.publish({ticks,viewport},publish,noop);
    const first = advance(1);
    assert.equal(nodes(first).length,26);
    const key = field.boss.slots[0].effects['attack3:effect'];
    first.boss.tails = [{key,source:'fish',serial:1,at:20,until:160,x:568,y:168,
      facing:'left',templateId:'8510000',name:'attack3'}];
    const second = advance(1);
    const tail = second.root.children.find(n=>n.key.startsWith('tail:'));
    assert.ok(tail);
    const before = second.root.children.map(n=>n.key);
    const third = advance(5,(patches,root,boss,edits)=>{
      assert.deepEqual(edits.map(e=>e.op),['insert']);
      assert.deepEqual(root.children.slice(0,-1).map(n=>n.key),before);
    });
    const drops = nodes(third);
    assert.equal(drops.length,27);
    const effect = third.root.children.find(n=>n.key===tail.key);
    assert.ok(drops.every(n=>Number(n.attrs['stack-rank'])<Number(effect.attrs['stack-rank'])));
    assert.equal(effect.attrs['elapsed-ms'],'120');
    assert.equal(effect.attrs['frame-index'],'1');
    const last = advance(1,(patches,root,boss,edits)=>assert.deepEqual(edits,[{op:'remove',key:tail.key}]));
    assert.deepEqual(nodes(last).map(n=>n.key),drops.map(n=>n.key));
    assert.ok(validateFieldTree(last.root).ok);
  } finally { host.close(); }
});

test('BB publishes motion, world ranks and audio together, including rollback and a moving pickup',()=>{
  const field = structuredClone(market);
  field.drops.batches = [marketBatch(field.mapId,field.player,field.footholdCollisionPlan.segments)];
  const host = createMapHost(field);
  const sounds = [];
  const send = (ticks,presses=[],held=[],publish=noop) =>
    host.publish({ticks,viewport,presses,held},publish,event=>sounds.push(event.data.clip));
  const reject = () => { throw new Error('render refused'); };
  try {
    const before = send(1);
    assert.equal(nodes(before).length,0);
    assert.throws(()=>send(1,[],[],reject),/render refused/);
    assert.equal(host.state,before);
    assert.deepEqual(sounds,[]);
    const launched = send(1,['west']);
    assert.equal(nodes(launched).length,4);
    assert.equal(new Set(nodes(launched).map(n=>n.attrs['stack-rank'])).size,4);
    assert.ok(validateFieldTree(launched.root).ok);
    for (let i=0; i<7; i++) send(8);
    const landed = host.state;
    assert.deepEqual(sounds,['DropItem']);
    assert.ok(landed.drops.items.every(item=>item.state==='grounded'));
    assert.throws(()=>send(1,['west'],[],reject),/render refused/);
    assert.equal(host.state,landed);
    assert.deepEqual(sounds,['DropItem']);
    const picked = send(1,['west']);
    assert.equal(picked.drops.items[0].state,'collecting');
    const origin = +nodes(picked)[0].attrs['world-x'];
    for(let i=0;i<3;i++) send(8,[],['right','west']);
    const pose = nodes(host.state)[0].attrs;
    assert.ok(+pose['world-x'] > origin && +pose['world-x'] < host.state.movement.worldX);
    assert.ok(+pose.opacity < 255);
    send(8);
    assert.equal(nodes(send(3)).length,3);
    assert.ok(validateFieldTree(host.state.root).ok);
    assert.deepEqual(sounds,['DropItem','PickUpItem']);
  } finally { host.close(); }
});

test('West resolves an eligible ailment first. Unready and just-expired ailments allow a pickup',()=>{
  const field = structuredClone(records.get('map280030000'));
  const arrival = buildArrivalMovementState(field.portals[0],field.footholdCollisionPlan,
    {mapEnvironment:field.mapEnvironment,facing:'right'});
  const source = {x:arrival.worldX,y:arrival.worldY};
  const ground = {...source,layer:arrival.layer,platform:arrival.platform};
  field.drops.batches = [{mapId:field.mapId,source,items:[{art:'09000003',mode:2,ground}]}];
  const seal = {kind:'seal',binding:'120/3',since:0,removable:20,until:4000};
  const pending = {kind:'weakness',binding:'122/3',since:0,removable:200,until:4000};
  for (const [active,expected,pick] of [
    [[seal,pending],[pending],false], [[pending],[pending],true], [[{...seal,until:20}],[],true], [[],[],true],
  ]) {
    const host = createMapHost(field,arrival);
    const sounds = [];
    try {
      host.state.boss.ailments = active;
      const state = host.publish({ticks:1,viewport,presses:['west']},noop,e=>sounds.push(e.data.clip));
      assert.deepEqual(state.boss.ailments,expected);
      assert.equal(state.drops.items[0].state,pick?'collecting':'grounded');
      assert.deepEqual(sounds,pick?['PickUpItem']:[]);
      assert.ok(validateFieldTree(state.root).ok);
    } finally { host.close(); }
  }
});
