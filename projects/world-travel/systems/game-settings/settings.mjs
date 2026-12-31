import {defineAvatarSettings} from '../../../shared/game-settings/avatar-settings.mjs';
import {defineBasicMenu} from '../../../shared/game-settings/basic/page.mjs';

export const settings = defineAvatarSettings({
  tag: 'wt-settings', channel: 'travel.settings', namespace: 'struct.AdventureLoadouts',
  storageKey: 'adventure-island:world-travel:settings:v1', loadout: 'brawler',
});
export const createSettings = restored => settings.createSettings({}, restored);

export const basicMenu = defineBasicMenu('wt-basic-menu', settings.channel, {key: 'map-router', label: '地图导航'});
