// CMS079 4111002. One timed buff, one pose layer and no independent actor.
export const SHADOW_PARTNER = '4111002';
export const PARTNER_LAYER = 'partner' + SHADOW_PARTNER;
const SHIFT_MS = 200;

export function startPartner(previous, spec, serial) {
  if (previous?.remainingMs > 0) return {...previous, remainingMs:spec.durationMs};
  const {rank, level:{x,y}} = spec;
  return {rank, x, y, serial, remainingMs:spec.durationMs, dx:0, dy:0};
}

// Use the destination's coordinates and clock. Don't bring a fading layer across scenes.
export function transferPartner(previous) {
  if (!(previous?.remainingMs > 0)) return;
  const {rank,x,y,serial,remainingMs} = previous;
  return {rank,x,y,serial,remainingMs,dx:0,dy:0};
}

export function endPartner(state) {
  return state?.remainingMs > 0 ? {...state, remainingMs:0, fadeMs:0} : state;
}

export function stepPartner(state, delta, player, facing = player?.facing) {
  if (!state || !delta) return state;
  if (!state.remainingMs) {
    const fadeMs = state.fadeMs + delta;
    return fadeMs < 440 ? {...state,fadeMs} : null;
  }
  const remainingMs = Math.max(0,state.remainingMs-delta);
  const climb = player?.mode === 'climb' || player?.locomotion === 'climb';
  const tx = climb ? 0 : facing === 'left' ? 30 : -30, ty = climb ? 50 : 0;
  const turn = state.tx !== tx || state.ty !== ty;
  const fromX = turn ? state.dx : state.fromX, fromY = turn ? state.dy : state.fromY;
  const age = Math.min(SHIFT_MS,(turn ? 0 : state.age)+Math.min(delta,state.remainingMs));
  const dx = fromX + (tx-fromX)*age/SHIFT_MS, dy = fromY + (ty-fromY)*age/SHIFT_MS;
  const next = {...state,remainingMs,tx,ty,fromX,fromY,age,dx,dy,facing,
    worldX:(player?.worldX ?? 0)+dx,worldY:(player?.worldY ?? 0)+dy};
  if (remainingMs) return next;
  const fadeMs = delta-state.remainingMs;
  return fadeMs < 440 ? {...next,fadeMs} : null;
}

// Use the final *displayed* body pose, including redirects and hit reactions.
// Only the three disappearance frames have a clock of their own.
export function partnerFrame(state, spec, player, attrs) {
  if (!state || !spec || !attrs) return null;
  const live = state.remainingMs > 0;
  const index = live ? spec.poses[attrs.action]?.[Number(attrs['frame-index'])]
    : spec.deadStart + (state.fadeMs < 200 ? 0 : state.fadeMs < 320 ? 1 : 2);
  if (index === undefined) return null;
  return {
    origin:{worldX:live ? player.worldX+state.dx : state.worldX ?? player.worldX,
      worldY:live ? player.worldY+state.dy : state.worldY ?? player.worldY},
    facing:live ? attrs.facing : state.facing ?? attrs.facing,
    opacity:attrs.opacity ?? '255',
    timing:{'frame-index':String(index),'elapsed-ms':live ? attrs['elapsed-ms'] : String(state.fadeMs)},
  };
}

// This is the only copy point. A failed gate has no minimum damage.
// The caller supplies the product's eligibility check, never a second damage roll.
export function partnerDamage(original, percent, eligible = original > 0) {
  return eligible ? Math.max(1,Math.trunc(original * percent / 100)) : 0;
}
