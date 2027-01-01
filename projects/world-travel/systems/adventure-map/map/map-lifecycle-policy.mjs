/** World Travel map/cache policy; LRSS does not know Plan versions, seeds or TTL. */
import { MapLifecycle } from '../../../../../src/simulation/map/map-lifecycle.mjs';
import { resolveSimulationTiming } from '../../../../../src/simulation/timing/simulation-timing.mjs';
import { mapRuntimeFor } from './lrss-map-runtime.mjs';
import { createMapRuntime, captureSnapshot, restoreSnapshot } from './map-runtime-state.mjs';
import { createMapStateCache, peek, planTransition, pruneMapStateCache, clearMapStateCache } from './map-state-cache.mjs';

export function createMapLifecycle(config, instances, presentation, timing) {
  const clock = resolveSimulationTiming(timing);
  return new MapLifecycle({ cache: createMapStateCache(config), presentation,
    policy: {
      map: mapRuntimeFor,
      lookup: (cache, plan, { now }) => peek(cache, plan.mapId, plan.compatibilityStamp, now),
      restore: (plan, entry, { combatContext }) => restoreSnapshot(plan, entry.snapshot, { combatContext, timing: clock }),
      sameMap: (runtime, plan) => runtime.plan.mapId === plan.mapId && runtime.plan.compatibilityStamp === plan.compatibilityStamp,
      create(plan, { combatContext, skillSeed }) {
        if (plan.formatVersion === 5 && (skillSeed?.plan !== plan || skillSeed.generation !== instances.nextGeneration))
          throw new TypeError('missing or stale map skill seed');
        return createMapRuntime(plan, instances, { combatContext, skillSeed: skillSeed?.seed, timing: clock });
      },
      transition(cache, source, plan, { now, sourceRuntime = source.runtime }) {
        return planTransition(cache, { sourcePlan: source.runtime.plan, sourceSnapshot: captureSnapshot(sourceRuntime),
          targetMapId: plan.mapId, captureSidecars: () => presentation.capture(source.presentation) }, now);
      },
      cleanupIntervalMs: 1000, prune: pruneMapStateCache, clear: clearMapStateCache,
    },
  });
}
