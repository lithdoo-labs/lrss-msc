// Reuse the r9 PNG descriptors for the ship's two tracks, the two Summon/1
// fields and all projections of the clock's deferred clips.
// The caller supplies a decoded private draft, and owns re-encoding it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {addMonsterEffects} from '../../../../projects/boss-battle/scripts/monster-effects.mjs';
import {ordinaryEffectFrames} from '../../../../projects/boss-battle/scripts/boss-plan.mjs';

function refreshClock({boss,root}) {
  const project=JSON.parse(readFileSync(new URL('../../../../projects/boss-battle/content/project.json',import.meta.url)));
  const {skill2FrameMs,edgeFrameMs}=project.mapMonsters.find(m=>m.kind==='sequence');
  assert.deepEqual([skill2FrameMs,edgeFrameMs],[120,120]);
  const slot=boss.slots[1], template=boss.templates[slot.templateId], clips=boss.onDemand[slot.templateId];
  assert.equal(slot.templateId,'8500001');
  assert.equal(Object.keys(template.defaults).length,21);
  function replace(name,kind,frames,indices,before,after) {
    const seed=root.children.find(n=>n.key===slot.effects[name+':'+kind]).data.clip.frames;
    assert.deepEqual(seed,frames.slice(0,1));
    assert.equal(frames.length,15);
    for(const i of indices) {
      const path=name+(kind==='pose'?'/':'/effect/')+i;
      assert.equal(template.defaults[path],before);
      assert.equal(frames[i].durationMs,before);
      template.defaults[path]=frames[i].durationMs=after;
    }
    seed[0].durationMs=after;
  }
  const frames=clips.skill2.body.frames;
  const timing=template.poseTiming.skill2;
  assert.deepEqual(timing.frames,frames.map(({durationMs})=>({durationMs})));
  replace('skill2','pose',frames,frames.keys(),70,skill2FrameMs);
  timing.frames=frames.map(({durationMs})=>({durationMs}));
  for(const name of ['attack2','attack3','attack4']) {
    replace(name,'effect',clips[name].effect.frames,[0,14],90,edgeFrameMs);
  }
}

export function refreshBirth(field) {
  if(field.mapId==='200090010') {
    const {boss,root}=field;
    for(const slot of boss.slots) for(const kind of ['ball','hit']) {
      assert.equal(slot.templateId,'8150000');
      const clip=root.children.find(n=>n.key===slot.effects['attack1:'+kind]).data.clip;
      const raw=boss.templates[slot.templateId].attacks.attack1[kind];
      assert.equal(raw.length,3);
      assert.ok(raw.every(f=>f.delay==null));
      const frames=ordinaryEffectFrames(slot.templateId,'attack1',kind,raw);
      assert.deepEqual(frames,clip.frames.map(f=>({...f,durationMs:120})));
      clip.frames=frames;
    }
    return true;
  }
  const count={'220080001':2,'230040420':4}[field.mapId];
  if (!count) return false;
  const {boss,root}=field;
  if(field.mapId==='220080001') refreshClock(field);
  const spells=Object.values(boss.spells).filter(rule=>rule.id===200 && rule.summonEffect===1);
  assert.equal(spells.length,count);
  for (const rule of spells) assert.deepEqual(rule.birth,{tag:'birth:1',duration:400,after:0});
  const node=root.children.find(n=>n.key===boss.tracks['birth:1']);
  const frames=node.data.clip.frames.map(({resource,durationMs,...frame},i)=>{
    assert.equal(durationMs,100);
    assert.equal(resource.namespace,'resource.Effect');
    assert.equal(resource.key,'Summon/1/'+i);
    return {...frame,key:resource.key,sha256:resource.contentVersion.slice(7)};
  });
  assert.equal(frames.length,4);
  const rebuilt={boss:{spells,event:boss.event,tracks:{}},root:{children:[]}};
  addMonsterEffects(rebuilt,{1:{delay:0,frames}});
  const [replacement]=rebuilt.root.children;
  assert.equal(replacement.key,node.key);
  assert.deepEqual(replacement.data.clip.frames,node.data.clip.frames.map(f=>({...f,durationMs:120})));
  node.data.clip.frames=replacement.data.clip.frames;
  assert.ok(spells.every(rule=>rule.birth.duration===480 && rule.birth.after===0));
  return true;
}
