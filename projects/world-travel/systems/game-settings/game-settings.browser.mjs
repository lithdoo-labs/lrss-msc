import {registerGameSettings} from '../../../../src/presentation/settings/game-settings.browser.mjs';
import {registerBasicMenu} from '../../../shared/game-settings/basic/basic-menu.browser.mjs';
import {mapIcon} from './map-router/map-router.browser.mjs';
import {basicMenu, settings} from './settings.mjs';

registerBasicMenu(basicMenu, mapIcon);
registerGameSettings(settings, {launcherLabel: '角色配置', launcherTitle: '角色配置', cleanseHint: '按 C 键解除异常'});
