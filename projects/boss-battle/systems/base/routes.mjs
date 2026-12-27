import {validSettings} from '../game-settings/settings.mjs';

export const routes = Object.freeze({
  map: 'boss-map',
  start: 'game-setting',
  launcher: 'game-setting',
  pages: Object.freeze(['game-setting']),
  validSettings,
  validDetails: details => Object.keys(details).length === 1 && Array.isArray(details.zakum),
});
