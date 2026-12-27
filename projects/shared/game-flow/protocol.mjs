export const SETTINGS = 'game-settings';

function record(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exact(value, ...keys) {
  return record(value) && Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key));
}

export function checkOutcome(outcome) {
  switch (outcome?.type) {
    case 'cancelled':
      if (exact(outcome, 'type')) return;
      break;
    case 'completed':
      if (exact(outcome, 'type', 'value')) return;
      break;
    case 'failed':
      if (exact(outcome, 'type', 'error') && record(outcome.error) &&
          typeof outcome.error.code === 'string' && outcome.error.code.length) return;
  }
  throw new TypeError('Invalid Frame outcome');
}

export function initialCall(routes, options) {
  if (options !== null && (!record(options) || Object.hasOwn(options, 'key') || Object.hasOwn(options, 'travel') ||
      (Object.hasOwn(options, 'settings') && typeof options.settings !== 'boolean'))) {
    throw new TypeError('Invalid game launch options');
  }
  return {subsystem: routes.map, params: {...options, key: 'initial'}};
}

export function resumeCall(routes, values) {
  const params = {key: 'resume'};
  if (values !== undefined) params.settings = {values};
  return {subsystem: routes.map, params};
}

function pauseContext(routes, result) {
  if (!exact(result, 'key', 'context') || result.key !== 'start') {
    throw new TypeError('Expected start from ' + routes.map);
  }
  const context = result.context;
  const regular = exact(context, 'mapId', 'settings');
  const shortcut = exact(context, 'mapId', 'settings', 'entry') && context.entry === 'launcher';
  if ((!regular && !shortcut) || typeof context.mapId !== 'string' || !context.mapId.length) {
    throw new TypeError('Invalid pause context');
  }
  if (!record(context.settings)) throw new TypeError('Missing settings snapshot');
  const {market, values, active, ...details} = context.settings;
  if (typeof market !== 'boolean' || !record(values) || !routes.validSettings(values) ||
      !record(active) || !routes.validSettings(active) || !routes.validDetails(details)) {
    throw new TypeError('Invalid settings snapshot');
  }
  return context;
}

export function pageCall(routes, key, context) {
  if (!routes.pages.includes(key)) throw new TypeError('Unsupported settings page');
  switch (key) {
    case 'basic':
      // Only the chooser needs to keep the snapshot for another page.
      return {subsystem: SETTINGS, params: {key}, context};
    case 'game-setting':
      return {subsystem: SETTINGS, params: {...context.settings, key}};
    case 'map-router':
      return {subsystem: SETTINGS, params: {key, mapId: context.mapId}};
    default:
      throw new TypeError('Unknown settings page');
  }
}

// Dispatch on the call we made. Child values never supply a subsystem name.
export function nextCall(routes, current, result) {
  if (current.subsystem === routes.map) {
    if (current.params.key !== 'initial' && current.params.key !== 'resume') {
      throw new TypeError('Unexpected map call');
    }
    const context = pauseContext(routes, result);
    return pageCall(routes, context.entry === 'launcher' ? routes.launcher : routes.start, context);
  }
  const page = current.params.key;
  if (current.subsystem !== SETTINGS || !routes.pages.includes(page)) {
    throw new TypeError('Unexpected result source');
  }
  if (exact(result, 'key') && result.key === 'cancel') return resumeCall(routes);
  if (page === 'map-router' && exact(result, 'key', 'regionId', 'spotId') && result.key === 'travel') {
    const travel = {regionId: result.regionId, spotId: result.spotId};
    if (routes.validTravel?.(travel)) return {subsystem: routes.map, params: {key: 'resume', travel}};
  }
  if (page === 'basic' && exact(result, 'key') &&
      (result.key === 'game-setting' || result.key === 'map-router')) {
    return pageCall(routes, result.key, current.context);
  }
  if (page === 'game-setting' && exact(result, 'key', 'values') && result.key === 'save' &&
      record(result.values) && routes.validSettings(result.values)) {
    return resumeCall(routes, result.values);
  }
  throw new TypeError('Unexpected result from ' + page);
}
