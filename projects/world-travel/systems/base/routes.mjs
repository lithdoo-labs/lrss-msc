import {settings} from '../game-settings/settings.mjs';

export const routes = Object.freeze({
  map: 'adventure-map',
  start: 'basic',
  launcher: 'game-setting',
  pages: Object.freeze(['basic', 'game-setting', 'map-router']),
  validSettings: settings.validSettings,
  validDetails: details => Object.keys(details).length === 0,
});
