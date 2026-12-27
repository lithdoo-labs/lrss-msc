import {gameSettingPage} from '../../../../src/presentation/settings/game-setting-page.mjs';
import {createSettingsSubsystem} from '../../../../src/presentation/settings/subsystem.mjs';
import {basicPage} from './basic/page.mjs';
import {mapRouterPage} from './map-router/page.mjs';
import {settings} from './settings.mjs';

export default createSettingsSubsystem({
  channel: settings.channel,
  pages: {
    basic: basicPage,
    'game-setting': gameSettingPage(settings),
    'map-router': mapRouterPage,
  },
});
