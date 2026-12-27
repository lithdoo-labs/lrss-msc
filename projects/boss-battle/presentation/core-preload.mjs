import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {requestedAction} from '../systems/boss-map/boss/core-action.mjs';

export const PRELOAD_CHANNEL = 'boss.action';
const key = (field,id) => 'core-preload:e' + field.sceneEpoch + (id ? ':'+id : '');
const lanes = field => field.boss?.event.parallel ? field.boss.event.sequence : [undefined];

export const preloadRoots = field => lanes(field).map(id=>preloadRoot(field,id)).filter(Boolean);
export const preloadPatches = (field,before,after) =>
  lanes(field).map(id=>preloadPatch(field,before,after,id)).filter(Boolean);

export function preloadRoot(field,id) {
  return field.boss?.onDemand && {key: key(field,id), tag: 'bb-core-preload', attrs: {}, data: {request: null}, children: []};
}

export function preloadPatch(field, before, after,id) {
  const plan = field.boss;
  const next = requestedAction(plan, after,id);
  if (next?.token === requestedAction(plan, before,id)?.token) return null;
  const request = next && {token: next.token, resources: collectRenderResources(plan.onDemand[next.templateId][next.name])};
  return {key: key(field,id), data: {set: {request}}};
}

export function matchesPreload(event, field, boss, domainId) {
  return event?.channel === PRELOAD_CHANNEL && event.name === 'action.prepared' &&
    typeof domainId === 'string' && event.source?.domainId === domainId &&
    typeof event.data?.ready === 'boolean' && typeof event.data.token === 'string' &&
    lanes(field).some(id=>event.source.targetKey===key(field,id) &&
      event.data.token===requestedAction(field.boss,boss,id)?.token);
}
