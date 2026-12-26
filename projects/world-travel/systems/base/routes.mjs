import {settings} from '../game-settings/settings.mjs';

export const routes = Object.freeze({
  map: 'adventure-map',
  start: 'basic',
  launcher: 'game-setting',
  pages: Object.freeze(['basic', 'game-setting', 'map-router']),
  validSettings: settings.validSettings,
  validDetails: details => Object.keys(details).length === 0,
});

// Until the chooser and map page ship, expose only the installed form.
export const settingsRoutes = Object.freeze({
  ...routes, start: 'game-setting', pages: Object.freeze(['game-setting']),
});
