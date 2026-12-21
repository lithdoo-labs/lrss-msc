/** Independent World Travel oracle for the two products' Free Market regression tests. */
import {createNpcRuntime, advanceNpcRuntime} from '../../projects/world-travel/systems/adventure-map/npc/npc-runtime-state.mjs';
import {npcFrameAt} from '../../projects/world-travel/systems/adventure-map/npc/npc-plan.mjs';
import {compareWorldOrder, playerWorldOrderKey} from '../../src/content/map/world-order.mjs';

// Compare against a flat order, independent of the shared sparse rank planner.
export function freeMarketOrder(field, movement) {
  const player = playerWorldOrderKey({layer: movement.layer, zM: movement.platform, controllerFlag: 1});
  return [...field.staticUnits.map(({key, firstOrderKey: orderKey}) => ({key, orderKey})),
    ...field.npcOrderKeys, {key: field.player.nodeKey, orderKey: player}]
    .sort((a, b) => compareWorldOrder(a.orderKey, b.orderKey)).map(n => n.key);
}

export function* freeMarketFrames(plan, nodes, ticks) {
  let state = createNpcRuntime(plan);
  for (let tick = 0; tick <= ticks; tick++) {
    if (tick) state = advanceNpcRuntime(plan, state);
    const frames = nodes.map(({data}, i) => {
      const p = state.placements[i];
      return {sequence: tick,
        bodyPhaseMs: p.bodyPhaseMs, bodyFrame: npcFrameAt(data.bodyClip, p.bodyPhaseMs),
        markerSemantic: p.markerSemantic, markerPhaseMs: p.markerPhaseMs, markerFrame: null,
        mediaPhaseMs: p.mediaPhaseMs, mediaFrame: data.screenPlan ? npcFrameAt(data.screenPlan.media, p.mediaPhaseMs) : null};
    });
    yield {tick, frames};
  }
}
