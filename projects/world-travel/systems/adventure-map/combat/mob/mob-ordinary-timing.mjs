import {requireMob} from './mob-contract.mjs';
import {ordinaryBodyAppearance,ordinaryTickCeil} from './mob-ordinary-attack-plan.mjs';
import {MOB_ORDINARY_POLICY} from './mob-ordinary-attack-policy.mjs';

// The source catalogs (including the reviewed M8.5 100 ms overrides) have
// already been checked. Apply the 0040a970 / 0042ea8d defaults only to the
// derived v2 map. Do not infer a delay for other kinds of effects.
function completeClip(clip,kind) {
  if (!clip.frames.some(f=>f.sourceDelay===null)) return clip;
  const frames=clip.frames.map(f=>{
    if (f.sourceDelay!==null) return f;
    requireMob(f.durationMs===MOB_ORDINARY_POLICY.missingDelayOverrideMs &&
      f.delayBasis==='PRODUCT-DECISION' &&
      (kind==='body' ? /^Mob\.wz\/4230200\.img\/attack1\/(?:[4-9]|1[01])$/.test(f.source)
        : f.resolvedSource===f.source && f.source.endsWith('/info/'+kind+'/'+f.sourceFrame)),
      'unreviewed missing ordinary frame delay');
    return {...f,durationMs:120};
  });
  return {...clip,frames,durationMs:frames.reduce((sum,f)=>sum+f.durationMs,0)};
}

export function completeOrdinaryTiming(template) {
  if (!template.ordinaryAttacks?.length) return template;
  let actions=template.actions,changed=false;
  const ordinaryAttacks=template.ordinaryAttacks.map(a=>{
    const body=completeClip(a.body,'body');
    let clips=a.clips;
    for (const kind of ['effect','hit','ball']) {
      if (!a.clips[kind]) continue;
      const clip=completeClip(a.clips[kind],kind);
      if (clip!==a.clips[kind]) clips={...clips,[kind]:clip};
    }
    if (body===a.body && clips===a.clips) return a;
    changed=true;
    if (body===a.body) return {...a,clips};
    actions={...actions,[a.action]:ordinaryBodyAppearance(body)};
    const bodyExitAgeMs=Math.max(ordinaryTickCeil(body.durationMs),
      a.releaseAgeMs+MOB_ORDINARY_POLICY.bodyExitMinAfterReleaseMs);
    return {...a,body,clips,bodyDurationMs:body.durationMs,bodyExitAgeMs};
  });
  return changed ? {...template,actions,ordinaryAttacks} : template;
}
