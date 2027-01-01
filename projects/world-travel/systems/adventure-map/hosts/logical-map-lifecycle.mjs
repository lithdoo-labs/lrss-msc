/** Logical companion of the original MapSession. The same lifecycle/cache policy
 * is used without visual binding, NPC sidecar, ranking or render publication.
 */
import {createMapLifecycle} from '../map/map-lifecycle-policy.mjs';
import {mapRuntimeFor} from '../map/lrss-map-runtime.mjs';
import {MAP_STATE_CACHE_DEVELOPMENT_CONFIG} from '../map/map-state-cache.mjs';
export function createLogicalMapSession(runtime,instances,config=MAP_STATE_CACHE_DEVELOPMENT_CONFIG,sceneEpoch=0,timing) {
  const lifecycle=createMapLifecycle(config,instances,{capture:()=>({})},timing);
  let lastEpoch=sceneEpoch;
  const first={runtime,map:mapRuntimeFor(runtime),nextCache:lifecycle.cache};
  const token=lifecycle.stage({},first);lifecycle.publish(token,()=>{});
  return Object.freeze({
    get active(){return lifecycle.current;},get closed(){return lifecycle.closed;},
    nextEpoch(){return ++lastEpoch;},
    prepare(fieldPlan,context) {
      if(!instances)throw new TypeError('cross-map host requires its original instance allocator');
      lastEpoch=Math.max(lastEpoch,context.sceneEpoch);
      const selection=lifecycle.prepare(fieldPlan.mobPlan,context);
      return lifecycle.stage({next:selection,cacheResult:selection.cacheResult},selection);
    },
    publish(candidate,publish){lifecycle.publish(candidate,publish);},
    prepareBusiness(work) {
      const active=lifecycle.current,stamp=lifecycle.revision;
      if(lifecycle.closed||!active)throw new Error('map session is not active');
      const candidate=active.map.prepare(work);
      const assertOwner=()=>{
        if(lifecycle.closed||lifecycle.current!==active||lifecycle.revision!==stamp)throw new Error('stale session business candidate');
      };
      const assertCurrent=()=>{assertOwner();candidate.assertCurrent();};
      const publish=callback=>{assertOwner();candidate.publish(callback);lifecycle.invalidate();};
      return {...candidate,assertCurrent,publish,commit:()=>publish(()=>{})};
    },
    inspectCache(){return structuredClone(lifecycle.cache);},
    cleanup(now){lifecycle.cleanup(now);},
    close(now=lifecycle.cache.lastMutationMs){lifecycle.close(now);},
  });
}
