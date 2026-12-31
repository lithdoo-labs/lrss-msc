import {registerGameSettings} from '../../../src/presentation/settings/game-settings.browser.mjs';
import {registerBasicMenu} from '../../shared/game-settings/basic/basic-menu.browser.mjs';
import {basicMenu, settings} from '../systems/game-settings/settings.mjs';

const bossIcon = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M5 11C2 9 2 6 2 3l6 4a10 10 0 0 1 8 0l6-4c0 3 0 6-3 8v5l-4 5H9l-4-5z"/>' +
  '<path d="m8 12 2 1m6-1-2 1m-4 5v-1h4v1"/></svg>';

registerBasicMenu(basicMenu, bossIcon);
registerGameSettings(settings, {launcherLabel: '配置菜单', launcherTitle: '配置菜单'});
