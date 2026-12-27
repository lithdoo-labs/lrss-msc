import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {decodePng} from '../../../src/presentation/components/ms-field/test/png-decode.mjs';
import {projectRoot, sha256} from '../scripts/content.mjs';

const dir = resolve(projectRoot, '.work/boss-assets');
const {actions, attacks, audio} = JSON.parse(await readFile(resolve(dir, 'boss.json')));

test('all 32 body frames and 25 attack frames match CMS079 including linked images', async () => {
  const frames = Object.values(actions).flat();
  assert.equal(frames.length, 32);
  for (const attack of Object.values(attacks)) {
    for (const key of ['ball', 'effect', 'hit']) frames.push(...attack[key] ?? []);
  }
  assert.equal(frames.length, 57);
  assert.equal(new Set(frames.map(f => f.key)).size, 57);
  assert.equal(attacks.attack2.hit.filter(f => f.link).length, 6);
  assert.ok([...attacks.attack1.ball, ...attacks.attack1.hit].every(f => !('delay' in f)));
  for (const f of frames) {
    const bytes = await readFile(resolve(dir, 'content/[FSDB]adventure/[resource]Mob', f.key + '.png'));
    assert.equal(sha256(bytes), f.sha256);
    const image = decodePng(bytes);
    assert.deepEqual([image.width, image.height], [f.width, f.height]);
    assert.equal(sha256(image.rgba), f.rgba, f.key);
  }
});

test('all six original sound references resolve offline', async () => {
  assert.equal(Object.keys(audio).length, 6);
  for (const [name, sound] of Object.entries(audio)) {
    const bytes = await readFile(resolve(dir, name + '.mp3'));
    assert.equal(bytes.length, sound.bytes);
    assert.equal(sha256(bytes), sound.sha256);
  }
});

import {auditComponents,sceneCosts} from '../scripts/skill-budget.mjs';
import {admitRoster} from '../scripts/admit-roster.mjs';

test('T04 common roster admission checks a real frame against its pinned resource',()=>{
  const {key,width,height,origin,sha256} = actions.stand?.[0] ?? actions.fly[0];
  const frame={key,width,height,origin,sha256,delay:100,lt:[-10,-20],rb:[10,0],head:[0,-20]};
  const unit={idle:'stand',source:{templateId:'9900123',info:{maxHP:1,maxMP:0},
    actions:{stand:[frame],die1:[frame]},attacks:{}}};
  const options={catalog:new Map([[key,frame]])};
  assert.equal(admitRoster([unit],options)[0].defaults.hpRecovery,0);
  options.catalog.clear();
  assert.throws(()=>admitRoster([unit],options),/9900123.*image/);
});

test('T25 individual Mob frames, data and decoded caps precede the shared service audit',()=>{
  const frame=(action,i=0)=>({durationMs:100,width:1536,height:2048,origin:[0,0],
    resource:{namespace:'resource.Mob',key:'mob/9/'+action+'/'+i,contentVersion:'sha256:'+'a'.repeat(64)}});
  const clip=(name,frames=[frame(name)])=>({sourceFacing:'left',playback:{mode:name==='stand'?'loop':'once'},frames});
  const audit=actions=>auditComponents({mapId:'sample',root:{children:[{children:[{key:'mob:9',tag:'ms-mob',
    data:{presentation:{sceneEpoch:1,bodyKey:'mob:9'},mirroring:'fixed',actions,auxiliaryResources:[]}}]}]}});
  const stand=clip('stand'),attack1=clip('attack1');
  assert.equal(audit({stand}).bodies,1);
  assert.equal(audit({attack1}).bodies,1);
  assert.throws(()=>audit({stand,attack1}),/mob:9.*image budget/);
  assert.throws(()=>audit({stand:clip('stand',Array(257).fill(frame('stand')))}),/mob:9.*frame limit/);
  const small={...frame('stand'),width:1,height:1};
  const repeated=Object.fromEntries(Array.from({length:6},(_,i)=>['attack'+(i+1),clip('attack',Array(256).fill(small))]));
  assert.throws(()=>audit(repeated),/mob:9.*data byte/);
  const actions=Array.from({length:8},(_,n)=>({name:(n<4?'attack':'skill')+(n%4+1),keys:new Set(['shared','image'+n])}));
  const measure=keys=>({images:keys.size,rgba:keys.size*4});
  const costs=sceneCosts(new Set(['body','shared']),actions,measure,16);
  assert.deepEqual([costs.singles.length,costs.pairs.length],[8,36]);
  assert.equal(costs.pairs[0].rgba,12);
  assert.equal(costs.pairs[1].rgba,16);
  assert.throws(()=>sceneCosts(new Set(['body','shared']),actions,measure,15),/attack1.*attack2/);
});

test('T26 immutable source inventory accounts for five templates, six attacks and seven distinct bindings',async()=>{
  const read=async name=>JSON.parse(await readFile(resolve(projectRoot,'research/bosses/papulatus',name+'.json')));
  const {levels,summons}=await read('skills');
  const entries={...summons};
  for (const id of ['8500000','8500001','8500002']) entries[id]=await read(id);
  const attacks=[],bindings=[];
  const ids=Object.keys(entries).sort();
  assert.equal(ids.length,5);
  for (const id of ids) {
    const {mob}=entries[id];
    for (const [name,action] of Object.entries(mob)) if (/^attack\d+$/.test(name)) {
      const {attackAfter,hit,effect}=action.info;
      assert.ok(hit);
      assert.equal(!!effect,id==='8500001');
      attacks.push([id,name,attackAfter,20*Math.max(1,Math.ceil(attackAfter/20))]);
    }
    for (const {skill,level,action,effectAfter} of Object.values(mob.info.skill??{})) {
      const key=skill+'/'+level;
      assert.ok(mob['skill'+action] && levels[key]);
      assert.equal(effectAfter,0);
      bindings.push(key);
    }
  }
  assert.equal(attacks.length,6);
  assert.deepEqual(attacks.map(row=>row[3]),[1260,820,20,540,900,900]);
  assert.equal(bindings.length,7);
  assert.deepEqual(bindings.sort(),Object.keys(levels).sort());
  assert.deepEqual(ids.map(id=>entries[id].mob.info.maxHP),[16000,23000000,1590000,10000,10000]);
});
