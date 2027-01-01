import assert from 'node:assert/strict';
import {validateEffectData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {mobScatterTiming} from '../../../src/presentation/projection/mob-scatter.mjs';
import {effect} from './boss-plan.mjs';
import {effectColumns} from './encounter-art.mjs';

// One preloaded prototype per distinct clip. Only live casts allocate display
// instances, so the number of nodes never multiplies variants by terrain lanes.
export function addMonsterEffects(field, births, extras={}) {
  const {boss,root}=field;
  const clips=new Map();
  function register(tag, source, fallback) {
    const frames=source.map(({key,sha256,width,height,origin,delay})=>({
      width,height,origin,durationMs:delay ?? fallback,
      resource:{namespace:'resource.Effect',key,contentVersion:'sha256:'+sha256},
    }));
    assert.ok(frames.length && frames.every(f=>f.durationMs>0),tag+' missing frame timing');
    const motion=source.map(({a0,a1,z0,z1})=>a0!=null || z0!=null ?
      {a0:a0??255,a1:a1??a0??255,z0:z0??100,z1:z1??z0??100} : null);
    const signature=JSON.stringify([frames,motion]);
    if (clips.has(signature)) return clips.get(signature);
    const key='encounter:fx:'+tag;
    const node=effect(key,frames);
    validateEffectData(node.data);
    assert.ok(!boss.tracks[tag],tag+' duplicate clip');
    boss.tracks[tag]=key;
    root.children.push(node);
    const track={tag, duration:frames.reduce((s,f)=>s+f.durationMs,0),
      ...(motion.some(Boolean) && {motion})};
    clips.set(signature,track);
    return track;
  }

  for (const rule of Object.values(boss.spells)) {
    if (rule.id!==200 || rule.summonEffect==null) continue;
    const id=rule.summonEffect;
    const source=births[id];
    assert.ok(source && (id===1 || id===5),'unknown summon effect '+id);
    // 0042ea8d: 120 ms per missing canvas delay, independent of parent delay.
    rule.birth={...register('birth:'+id,source.frames,id===1 ? 120 : undefined),after:source.delay};
  }
  for (const [id,actions] of Object.entries(extras)) {
    const slot=boss.slots.find(row=>row.templateId===id);
    const template=boss.templates[id];
    for (const [name,source] of Object.entries(actions)) {
      const attack=template.attacks[name];
      // An optional attack disabled by encounter settings has no scheduler.
      if (!attack) continue;
      const {effectType=0,delay=0,tracks,placeholderMs,...parameters}=source;
      const tag='ornament:'+id+':'+name;
      const after=(attack.effectAfter ?? 0)+delay;
      const row={after};
      if (placeholderMs!=null) {
        assert.equal(placeholderMs,1710);
        row.placeholderMs=placeholderMs;
      }
      if (effectType===2) {
        const raw=tracks.flat();
        const scatter={...parameters,delay:after,variants:tracks.map(frames=>frames.length)};
        const timing=mobScatterTiming(scatter,raw.map(f=>({durationMs:f.delay})));
        Object.assign(row,{scatter,...timing,tracks:[register(tag,raw)]});
      } else {
        row.tracks=tracks.map((frames,index)=>register(tag+':'+index,frames));
        if (effectType===1) {
          const {lt,rb,effectDistance,randomPos}=parameters;
          assert.equal(randomPos,1);
          const floor=field.footholdCollisionPlan.segments.filter(s=>s.x1<s.x2);
          row.columns=effectColumns(floor,{left:slot.x,right:slot.x},lt,rb,effectDistance,true);
          assert.ok(row.columns.capacity && [5,6].includes(tracks.length));
        } else assert.deepEqual([effectType,tracks.length],[0,1]);
      }
      (template.ornaments ??= {})[name]=row;
    }
  }
  if (boss.event.kind==='altar') stageCorePoses(field);
}

// The real pose is bound atomically after the cast lease is ready. Do not
// pin the first bitmap of every deferred skill just to populate hidden nodes.
// All nine share the near-transparent lead from the attack1 prototype.
function stageCorePoses({boss,root}) {
  const nodes=new Map(root.children.map(n=>[n.key,n]));
  const core=boss.templates[boss.event.cores[0]];
  const tag=core.ornaments.attack1.tracks[0].tag;
  const blank=nodes.get(boss.tracks[tag]).data.clip.frames[0];
  assert.deepEqual([blank.width,blank.height],[1,1]);
  for (const {templateId,part,effects} of boss.slots) {
    if (part!=='core') continue;
    for (const name of Object.keys(boss.onDemand[templateId])) {
      const key=effects[name+':pose'];
      if (!key) continue;
      const node=nodes.get(key);
      assert.equal(node.attrs.visible,'false');
      node.data.clip.frames=[blank];
    }
  }
}
