import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {requestedAction} from '../systems/boss-map/boss/core-action.mjs';

export const PRELOAD_CHANNEL = 'boss.action';
const key = field => 'core-preload:e' + field.sceneEpoch;

export function preloadRoot(field) {
  return field.boss?.onDemand && {key: key(field), tag: 'bb-core-preload', attrs: {}, data: {request: null}, children: []};
}

export function preloadPatch(field, before, after) {
  const plan = field.boss;
  const next = requestedAction(plan, after);
  if (next?.token === requestedAction(plan, before)?.token) return null;
  const request = next && {token: next.token, resources: collectRenderResources(plan.onDemand[next.templateId][next.name])};
  return {key: key(field), data: {set: {request}}};
}

export function matchesPreload(event, field, boss, domainId) {
  return event?.channel === PRELOAD_CHANNEL && event.name === 'action.prepared' &&
    typeof domainId === 'string' && event.source?.domainId === domainId && event.source.targetKey === key(field) &&
    typeof event.data?.ready === 'boolean' && typeof event.data.token === 'string' &&
    event.data.token === requestedAction(field.boss, boss)?.token;
}
