import {heldAge,chargeTiming} from '../../simulation/skills/held-skill.mjs';

// CMS079 UI/Basic.img/KeyDownBar{,1}. GMS062 7B0D68, 7A3C0D, 7B0FD0.
// Build once per equipped outfit. The baked frames each have 1..68 filled
// columns. Keep this screen-upright even when the skill effect is mirrored.
export function chargeBarTrack(page) {
  const {resource,width,height:pageHeight} = page;
  if (width !== 72 || pageHeight !== 68 * 12) throw new RangeError('Invalid KeyDownBar page');
  const frames = Array.from({length:68},(_,i)=>({
    width,height:12,origin:[36,100],resource,sourceX:0,sourceY:12*i,pageWidth:width,pageHeight,durationMs:1,
  }));
  return {id:'chargeBar',branch:'chargeBar',behind:false,startMs:0,endMs:68,
    clip:{sourceFacing:'left',playback:{mode:'hold'},frames}};
}

// A UI frame is indexed by fill, not by the clamped combat timer. The very
// last column comes just after saturation. Never wait for it to allow release.
export function chargeBarTiming(state, nowMs) {
  const age = heldAge(state,nowMs);
  if (age === null) return null;
  const column = Math.floor(age / (state.activeCast?.chargeMs !== undefined ? chargeTiming(state.activeCast).columnMs : 15));
  const index = String(Math.min(67,Math.max(0,column)));
  return {'frame-index':index,'elapsed-ms':index};
}
