import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {requestedAction} from '../systems/boss-map/boss/core-action.mjs';

export const PRELOAD_CHANNEL = 'boss.action';
const key = (field,id) => 'core-preload:e' + field.sceneEpoch + (id ? ':'+id : '');
const lanes = field => field.boss?.event.parallel ? field.boss.event.sequence : [undefined];

export const preloadRoots = field => lanes(field).map(id=>preloadRoot(field,id)).filter(Boolean);
export const preloadPatches = (field,before,after) =>
  lanes(field).map(id=>preloadPatch(field,before,after,id)).filter(Boolean);

// Prefer attack sprites that would require a Blob URL, then body frames
// shared by several choices. Never choose an action or consume its RNG here.
function openingPages(actions) {
  if (!actions) return [];
  const seen = new Set(), shared = new Map(), effects = new Map();
  for (const [name, action] of Object.entries(actions)) {
    if (!name.startsWith('attack')) continue;
    for (const page of collectRenderResources(action.effect)) {
      const bytes = page.width * page.height * 4;
      if (bytes >= 64 * 1024 && bytes <= 512 * 1024) effects.set(page.resource.key, page);
    }
    for (const page of collectRenderResources(action.body)) {
      const key = page.resource.key;
      if (seen.has(key) && key.includes('/attack')) shared.set(key, page);
      seen.add(key);
    }
  }
  return [...effects.values(), ...shared.values()];
}

export function preloadRoot(field,id) {
  if (!field.boss?.onDemand) return;
  const opening = id ?? field.boss.event.sequence?.[0];
  const warm = openingPages(field.boss.onDemand[opening]);
  return {key: key(field,id), tag: 'bb-core-preload', attrs: {}, data: {request: null, warm: warm.length ? warm : null}, children: []};
}

export function preloadPatch(field, before, after,id) {
  const plan = field.boss;
  const next = requestedAction(plan, after,id);
  if (next?.token === requestedAction(plan, before,id)?.token) {
    // Defer later actors until their preceding stage ends. A warm hint
    // carries no token and can never acknowledge a pending action.
    if (!next && plan?.onDemand && before?.phase !== after?.phase && !plan.event.parallel) {
      const actor = after?.phase === 'dying' ? plan.event.sequence?.[after.stage] :
        after?.phase === 'arms-cleared' ? plan.event.cores?.[0] : undefined;
      const warm = openingPages(plan.onDemand[actor]);
      if (warm.length) return {key:key(field,id), data:{set:{warm}}};
    }
    return null;
  }
  const request = next && {token: next.token, resources: collectRenderResources(plan.onDemand[next.templateId][next.name])};
  return {key: key(field,id), data: {set: {request, warm:null}}};
}

export function matchesPreload(event, field, boss, domainId) {
  return event?.channel === PRELOAD_CHANNEL && event.name === 'action.prepared' &&
    typeof domainId === 'string' && event.source?.domainId === domainId &&
    typeof event.data?.ready === 'boolean' && typeof event.data.token === 'string' &&
    lanes(field).some(id=>event.source.targetKey===key(field,id) &&
      event.data.token===requestedAction(field.boss,boss,id)?.token);
}
