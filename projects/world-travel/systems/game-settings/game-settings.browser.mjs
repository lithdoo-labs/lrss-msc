import './basic/basic-menu.browser.mjs';
import './map-router/map-router.browser.mjs';
import {registerGameSettings} from '../../../../src/presentation/settings/game-settings.browser.mjs';
import {settings} from './settings.mjs';

registerGameSettings(settings, {launcherTitle: '游戏配置'});
