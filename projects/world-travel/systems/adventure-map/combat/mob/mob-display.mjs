import {requireMob} from './mob-contract.mjs';
import {completeOrdinaryTiming} from './mob-ordinary-timing.mjs';
import {compareWorldOrder, mobWorldOrderKey, validateWorldOrderKey} from '../../../../../../src/content/map/world-order.mjs';
import {hiddenNames, mobNames, zigzagActions, speech8220001 as speech} from './mob-display-source.mjs';

export const nameDurationMs = 5000;

// The only two multi-frame loops with holes in the admitted 079 set.
// Preserve indices (including contact / alpha) and every explicit delay.
function completeLoop(t) {
  const snake = t.templateId === '2130103';
  if (!snake && t.templateId !== '4240000') return t;
  const name = snake ? 'move' : 'stand', action = t.actions[name];
  const source = snake ? [null,null,null] : [200,150,200,150,500,...Array(8).fill(null)];
  requireMob(action?.playback.mode === 'freeze-first' && action.frames.length === source.length &&
    action.frames.every((frame,i)=>frame.durationMs === source[i]), 'unreviewed sparse mob timeline');
  const frames = action.frames.map(f=>f.durationMs === null ? {...f,durationMs:120} : f);
  return {...t,actions:{...t.actions,[name]:{...action,playback:{mode:'loop'},frames}}};
}

// The verified M8.6 catalog records a 100 ms project fallback. Apply the
// 0042ea8d default after admission, keeping the missing sourceDelay intact.
function completeBirth(t) {
  if (t.templateId!=='8220001' || !t.skillBindings) return t;
  const skillBindings=t.skillBindings.map(binding=>{
    if (binding.family!=='summon') return binding;
    const clip=binding.clips.externalSummon;
    requireMob(binding.skillId===200 && binding.level===77 && binding.sourceFields.summonEffect===1 &&
      clip?.frames.length===4 && clip.frames.every((f,i)=>f.source==='Effect.wz/Summon.img/1/'+i &&
        f.sourceDelay===null && f.durationMs===100),'unreviewed summon frame timing');
    const frames=clip.frames.map(f=>({...f,durationMs:120}));
    return {...binding,clips:{...binding.clips,externalSummon:{...clip,frames}}};
  });
  return {...t,skillBindings};
}

function displayTemplate(template) {
  const id = template.templateId;
  requireMob(Object.hasOwn(mobNames,id), 'unreviewed mob name');
  const displayName = Object.hasOwn(hiddenNames,id) ? null : mobNames[id];
  const loop = zigzagActions[id];
  if (!loop) return {...template,displayName};
  const [name,...delays] = loop;
  const action = template.actions[name], contact = template.contact.actions[name], alpha = template.attack.alpha[name];
  requireMob(action?.playback.mode === 'loop' && action.frames.length === delays.length &&
    contact?.length === delays.length && alpha?.length === delays.length &&
    action.frames.every((frame,i)=>frame.durationMs===delays[i]), 'unreviewed zigzag source timeline');
  // Expand references only. Contact sourceFrame, sprite origins and all geometry
  // keep the source index. Turnaround frames are sampled once per cycle.
  const cycle = rows => [...rows, ...rows.slice(1,-1).reverse()];
  return {...template,displayName,
    actions:{...template.actions,[name]:{...action,frames:cycle(action.frames)}},
    contact:{...template.contact,actions:{...template.contact.actions,[name]:cycle(contact)}},
    attack:{...template.attack,alpha:{...template.attack.alpha,[name]:cycle(alpha)}}};
}

export function withMobDisplay(plan, field) {
  if (field.mobDisplay === undefined) return plan;
  const v = field.mobDisplay;
  requireMob((v === 1 || v === 2) && plan.templates.length && !plan.mobDisplay, 'invalid WT mob display version');
  const placements = v === 2 ? plan.placements.map(p=>p.kind === 'free' ? {...p,aerialPlane:true} : p) : plan.placements;
  const templates=plan.templates.map(t=>{
    if (v===1) return displayTemplate(t);
    const timed=completeOrdinaryTiming(completeLoop(t));
    return displayTemplate(completeBirth(timed));
  });
  return {...plan,mobDisplay:v,placements,templates};
}

export function withMobDepth(plan, depthPlan) {
  const reachableOrderKeys = {...depthPlan.reachableOrderKeys};
  for (const p of plan.placements) {
    if (!p.aerialPlane) continue;
    const keys = reachableOrderKeys[p.placementId];
    requireMob(Array.isArray(keys) && keys.length === 1, 'missing source free mob depth');
    validateWorldOrderKey(keys[0]);
    requireMob(compareWorldOrder(keys[0],mobWorldOrderKey({...p,aerialPlane:false})) === 0, 'foreign source free mob depth');
    reachableOrderKeys[p.placementId] = [mobWorldOrderKey(p)];
  }
  return {...depthPlan,reachableOrderKeys,mobCompatibilityStamp:plan.compatibilityStamp};
}

// Only caller-provided evidence can satisfy a condition. The three-hit product
// counter is unrelated to WZ hp. The provider must be pure across render retries.
function speechLine(mob, plan, now, sceneEpoch, provider) {
  const context = typeof provider === 'function' ? provider({
    mapId:plan.mapId, sceneEpoch, instanceId:mob.instanceId, templateId:mob.templateId, simulationTimeMs:now,
  }) : provider;
  if (context?.questStates?.[speech.questId] !== speech.state && context?.petId !== speech.petId) return '';
  if (mob.action === 'die1' && speech.prob === 100) return speech.death;
  const hit = context.thresholdHit;
  if (mob.combat.life !== 'alive' || hit?.instanceId !== mob.instanceId || hit.sceneEpoch !== sceneEpoch ||
      !Number.isFinite(hit.before) || !Number.isFinite(hit.after) || hit.before <= speech.hp ||
      hit.after > speech.hp || hit.after <= 0 || !Number.isFinite(hit.atMs) || hit.atMs < 0 ||
      hit.atMs > now || now-hit.atMs >= nameDurationMs || !Number.isSafeInteger(hit.serial) || hit.serial < 0) return '';
  return speech.lines[hit.serial % speech.lines.length];
}

export function mobLabelAttrs(template,mob,plan,now,sceneEpoch,mobSpeech) {
  const attrs = template.displayName ? {'mob-name':mob.combat.nameRemainingMs > 0 ? template.displayName : ''} : {};
  if (mobSpeech && plan.mobDisplay === 2 && template.templateId === '8220001')
    attrs['mob-speech'] = speechLine(mob,plan,now,sceneEpoch,mobSpeech);
  return attrs;
}
