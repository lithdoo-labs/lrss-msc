import {roll} from './motion.mjs';

export function cancelPlan(mob,reason) {
  if (mob.preparing) {
    mob.lastRound = {...mob.round,cancelled:{token:mob.preparing.token,reason}};
    delete mob.preparing;
    delete mob.round;
  }
  delete mob.activePlan;
}

// A resource group is the action clip, while skill levels remain distinct choices.
// Keep a round's original set even if another binding becomes unavailable in flight.
export function planAction(state,plan,mob,choices,reply,unavailable={}) {
  if (mob.stopped) return;
  const first = !mob.triedFirst && mob.capabilities.first;
  mob.triedFirst = true;
  const waiting = mob.preparing;
  const groups = [...new Set(choices.map(c=>c.name))];
  let round = mob.round ?? {groups,failed:[],invalid:[],bindings:choices.map(({name,key})=>({name,key:key ?? name}))};
  if (waiting) {
    if (reply?.token !== waiting.token || typeof reply.ready !== 'boolean') return;
    // Keep evidence for individual levels even if another binding still uses the pose.
    const reasons = round.bindings.filter(b=>Object.hasOwn(unavailable,b.key))
      .map(b=>({...b,reason:unavailable[b.key]}));
    if (reasons.length) round = {...round,unavailable:reasons};
    const selected = choices.find(c=>c.name===waiting.name && c.key===waiting.key);
    delete mob.preparing;
    if (reply.ready && selected) {
      mob.activePlan = waiting;
      mob.lastRound = round;
      delete mob.round;
      return selected;
    }
    const failed = reply.ready ? round.failed : [...round.failed,waiting.name];
    const invalid = round.groups.filter(name=>!groups.includes(name) && !failed.includes(name));
    round = {...round,failed,invalid};
    if (round.groups.length && round.groups.every(name=>failed.includes(name))) {
      mob.stopped = true;
      mob.lastRound = round;
      delete mob.round;
      return;
    }
    choices = choices.filter(c=>!failed.includes(c.name));
  }
  if (!choices.length) {
    mob.lastRound = round;
    delete mob.round;
    return;
  }
  const preferred = first && choices.find(c=>c.name===first && !c.key);
  const choice = preferred || choices[roll(state,choices.length,'choice')];
  if (!plan.onDemand?.[mob.templateId]?.[choice.name]) {
    mob.lastRound = round;
    delete mob.round;
    return choice;
  }
  const serial = mob.planSerial = (mob.planSerial ?? 0)+1;
  mob.round = round;
  mob.preparing = {name:choice.name,key:choice.key,token:mob.key+':plan'+serial};
}

// Stable across the wind-up and the cast. A later cast of the same action gets a fresh serial.
export function coreAction(plan, mob) {
  const clips = plan.onDemand?.[mob.templateId];
  if (!clips || !mob.hp) return null;
  const casting = Object.hasOwn(clips, mob.action);
  if (mob.capabilities) {
    const request = casting ? mob.activePlan : mob.preparing;
    return request && !mob.detonating && !mob.retired ? {...request,casting} : null;
  }
  const name = casting ? mob.action : mob.planned;
  if (!name) return null;
  return {name, casting, token: mob.key + ':' + name + ':' + (mob.castSerial + (casting ? 0 : 1))};
}

export function requestedAction(plan, state, templateId) {
  if (!plan?.onDemand || !state) return null;
  if (plan.event?.kind === 'sequence') {
    for (const m of state.mobs) {
      if (templateId && m.templateId!==templateId) continue;
      const request = coreAction(plan,m);
      if (request) return {...request,templateId:m.templateId};
    }
    return null;
  }
  if (state.phase !== 'core') return null;
  const id = plan.event.cores[state.stage - 1];
  const mob = state.mobs.find(m => m.templateId === id);
  const request = coreAction(plan, mob);
  return request && {...request, templateId: id};
}
