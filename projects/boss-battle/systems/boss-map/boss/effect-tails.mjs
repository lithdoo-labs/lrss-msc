import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
import {mobMistOpacity} from '../../../../../src/presentation/projection/mist-layout.mjs';
import {living} from './roster.mjs';

// Only a track that actually started may outlive its caster's body or slot.
// Save references and anchors, never the entire old roster or decoded resources.
export function retainEffects(previous,state,plan,nodes) {
  const now = state.time;
  const tails = (previous.tails ?? []).filter(row=>row.until>now);
  state.tails = tails;
  if (state.phase==='victory') { state.tails=[]; return; }
  const live = new Set(state.mobs.filter(living).map(m=>m.key));
  state.visuals = state.visuals.filter(v=>!v.source || v.at<now || live.has(v.source));
  for (const [index,old] of previous.mobs.entries()) {
    if (!living(old)) continue;
    const next = state.mobs[index];
    const same = living(next) && next.key===old.key;
    function retain(kind,name,at,anchor) {
      const key = plan.slots[index].effects[name+':'+kind];
      if (!key || at>=now) return;
      const dynamic = kind==='effect' && plan.onDemand?.[old.templateId]?.[name]?.effect;
      const clip = dynamic || nodes.get(key).data.clip;
      const until = at+clip.frames.reduce((sum,f)=>sum+f.durationMs,0);
      if (until<=now) return;
      tails.push({key,at,until,source:old.key,serial:old.castSerial,
        x:anchor.worldX,y:anchor.worldY,facing:anchor.facing ?? old.facing,
        ...(dynamic && {templateId:old.templateId,name})});
    }
    if (!same || old.action!==next.action || old.castSerial!==next.castSerial) {
      const attack = plan.templates[old.templateId].attacks[old.action];
      if (attack) retain('effect',old.action,previous.time-old.elapsedMs+(attack.effectAfter ?? 0),old);
    }
    if (old.hit && (!same || next.hit?.at!==old.hit.at)) retain('hit',old.hit.name,old.hit.at,old.hit);
  }
}

export function effectTails(state,plan,nodes) {
  const result = [];
  function project(row) {
    const original = nodes.get(row.key);
    const clip = row.templateId ? plan.onDemand[row.templateId][row.name].effect : original.data.clip;
    const age = state.time-row.at;
    const key = ['tail',row.key,row.source,row.serial,row.at,
      ...(row.born != null ? [row.born] : []),...(row.instance != null ? [row.instance] : [])].join(':');
    result.push({...original,key,data:{clip},attrs:{...original.attrs,visible:'true',
      ...(row.instance?.startsWith('mist') && {opacity:String(mobMistOpacity(clip,age))}),
      facing:row.facing ?? 'left','world-x':String(Math.round(row.x)),'world-y':String(Math.round(row.y)),
      'elapsed-ms':String(age),'frame-index':String(seekClipPresentation(clip,age).frameIndex)}});
  }
  for (const row of state.tails ?? []) project(row);
  // The slot owns the newest visible instance. Earlier copies keep their own clock.
  const latest = new Map();
  for (const v of state.visuals ?? []) {
    if (!v.source || !Number.isFinite(v.x) || v.at>state.time) continue;
    // Fixed variant slots cannot preserve the interleaved depths of a mist.
    if (v.instance?.startsWith('mist')) {
      project({...v,key:plan.tracks[v.tag]});
      continue;
    }
    const old = latest.get(v.tag);
    if (old) project({...old,key:plan.tracks[v.tag]});
    latest.set(v.tag,v);
  }
  return result;
}
