import {basicMenu, bossFields, settings} from '../game-settings/settings.mjs';
import {FISH} from '../game-settings/boss-presets.mjs';

function validPreview(stats, ids) {
  return Number.isSafeInteger(stats?.heal?.x) && Number.isSafeInteger(stats.heal.y) &&
    ids.length > 0 && ids.every(id => Number.isSafeInteger(stats.parts?.[id]?.maxHP) &&
      Number.isSafeInteger(stats.parts[id].hpRecovery));
}

export const routes = Object.freeze({
  map: 'boss-map',
  start: 'basic',
  launcher: 'basic',
  pages: Object.freeze(['basic', ...basicMenu.choices.map(({key}) => key)]),
  forms: {
    'avatar-setting': {fields: settings.avatarFields},
    'boss-setting': {fields: bossFields, details: ({zakum, clock, pianus}) => ({zakum, clock, pianus})},
  },
  validSettings: settings.validSettings,
  validDetails: details => Object.keys(details).length === 3 && Array.isArray(details.zakum) &&
    validPreview(details.clock, ['8500000','8500001','8500002']) &&
    validPreview(details.pianus, Object.values(FISH).filter(id => details.pianus?.parts?.[id])),
});
