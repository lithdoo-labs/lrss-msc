import {basicMenu, settings} from '../game-settings/settings.mjs';
import {allMapTabs as mapTabs} from '../game-settings/map-router/map-tabs.mjs';

export function validTravel(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === 2 && Object.hasOwn(value, 'regionId') && Object.hasOwn(value, 'spotId') &&
    mapTabs.some(tab => tab.id === value.regionId) &&
    typeof value.spotId === 'string' && /^(0|[1-9]\d*)$/u.test(value.spotId) && Number.isSafeInteger(Number(value.spotId));
}

export const routes = Object.freeze({
  map: 'adventure-map',
  start: 'basic',
  launcher: 'avatar-setting',
  pages: Object.freeze(['basic', ...basicMenu.choices.map(({key}) => key)]),
  forms: {'avatar-setting': {fields: settings.avatarFields}},
  validTravel,
  validSettings: settings.validSettings,
  validDetails: details => Object.keys(details).length === 0,
});
