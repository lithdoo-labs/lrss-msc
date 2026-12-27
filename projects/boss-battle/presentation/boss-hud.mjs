import {altarStatus} from '../systems/boss-map/boss/status.mjs';

// Product-side adapter. Only scalar snapshots cross the boundary to the browser.
const key = field => 'boss-hud:e' + field.sceneEpoch;

export function bossHudTransition(field, departing) {
  return ['altar','sequence'].includes(field.boss?.event.kind)
    ? {key: key(field), attrs: {set: {departing: String(departing)}}} : null;
}

export function bossHudRoot(field, boss) {
  const status = altarStatus(field.boss, boss);
  return status && {key: key(field), tag: 'bb-altar-status', attrs: {}, data: {status}, children: []};
}

export function bossHudPatch(field, before, after) {
  const status = altarStatus(field.boss, after);
  if (!status) return null;
  const previous = altarStatus(field.boss, before);
  if (Object.keys(status).length === Object.keys(previous).length && Object.keys(status).every(name => status[name] === previous[name])) return null;
  return {key: key(field), data: {set: {status}}};
}
