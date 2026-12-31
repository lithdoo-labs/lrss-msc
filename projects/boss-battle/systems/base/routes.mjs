import {basicMenu, bossFields, settings} from '../game-settings/settings.mjs';

export const routes = Object.freeze({
  map: 'boss-map',
  start: 'basic',
  launcher: 'basic',
  pages: Object.freeze(['basic', ...basicMenu.choices.map(({key}) => key)]),
  forms: {
    'avatar-setting': {fields: settings.avatarFields},
    'boss-setting': {fields: bossFields, details: ({zakum}) => ({zakum})},
  },
  validSettings: settings.validSettings,
  validDetails: details => Object.keys(details).length === 1 && Array.isArray(details.zakum),
});
