import {ailmentPolicy} from '../../../../../src/simulation/actor/ailments.mjs';
// This projection never advances the encounter. Updates use the same publication as the scene.
export function altarStatus(plan, state) {
  if (plan?.event.kind === 'sequence') {
    const {phase,stage,mobs,time,victoryAt} = state;
    const label = plan.event.title ?? '挑战';
    const status = {phase,stage,label,stages:plan.event.sequence.length};
    // The pair only displays elapsed time at victory. Shield countdowns still update independently.
    if (!plan.event.parallel || phase==='victory') status.elapsed=Math.floor((victoryAt ?? time)/1000);
    if (plan.event.parallel) {
      status.parallel=true;
      status.stages=1;
      if (phase==='waiting' || phase==='victory') return status;
      for (const m of mobs) {
        if (!m.capabilities.goal) continue;
        const side=m.templateId===plan.event.sequence[0] ? 'right' : 'left';
        status[side+'HP']=m.hp;
        status[side+'Max']=m.maxHP;
        if (m.hp && m.immunity?.until>time) {
          status[side+'Shield']=m.immunity.id;
          status[side+'Seconds']=Math.ceil((m.immunity.until-time)/1000);
        }
      }
      status.cleanse=ailmentPolicy(state.ailments,time).canCleanse;
      return status;
    }
    if (plan.event.side) status.side=plan.event.side;
    if (phase === 'waiting' || phase === 'victory') return status;
    const current = mobs.find(m=>m.capabilities.goal && !m.hidden && !m.retired);
    if (current.immunity?.until>time && current.hp) {
      status.immunity=current.immunity.id;
      status.immuneSeconds=Math.ceil((current.immunity.until-time)/1000);
    }
    return {...status,hp:current.hp,maxHP:current.maxHP,cleanse:ailmentPolicy(state.ailments,time).canCleanse};
  }
  if (plan?.event.kind !== 'altar') return null;
  const {phase, stage, mobs} = state;
  if (phase === 'victory') return {phase, stage, elapsed: Math.floor(state.victoryAt / 1000)};
  if (phase === 'waiting') return {phase, stage};
  const hint = ailmentPolicy(state.ailments ?? [], state.time).canCleanse ? {cleanse: true} : {};
  if (!stage) {
    const arms = plan.slots.filter(s => s.part === 'arm');
    const count = mobs.length ? mobs.filter(m => m.part === 'arm' && m.hp > 0).length : arms.length;
    return {phase, stage, ...hint, count, total: arms.length};
  }
  const id = plan.event.cores[stage - 1];
  return {phase, stage, ...hint, hp: mobs.find(m => m.templateId === id).hp, maxHP: plan.templates[id].info.maxHP};
}
