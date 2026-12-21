import {defineAvatarSettings} from '../../../../src/presentation/settings/avatar-settings.mjs';

export const settings = defineAvatarSettings({
  tag: 'wt-settings', channel: 'travel.settings', namespace: 'struct.AdventureLoadouts',
  storageKey: 'adventure-island:world-travel:settings:v1', loadout: 'brawler',
});
export const createSettings = restored => settings.createSettings({}, restored);
