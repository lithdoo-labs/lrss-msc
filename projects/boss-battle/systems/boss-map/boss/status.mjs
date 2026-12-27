import {ailmentPolicy} from '../../../../../src/simulation/actor/ailments.mjs';
// This projection never advances the encounter. Updates use the same publication as the scene.
export function altarStatus(plan, state) {
  if (plan?.event.kind === 'sequence') {
    const {phase,stage,mobs,time,victoryAt} = state;
    const label = plan.event.title ?? '挑战';
    const status = {phase,stage,label,stages:plan.event.sequence.length,elapsed:Math.floor((victoryAt ?? time)/1000)};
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
