import {createSettingsSubsystem} from '../../../../src/presentation/settings/subsystem.mjs';
import {basicPage} from '../../../shared/game-settings/basic/page.mjs';
import {avatarPage} from '../../../shared/game-settings/avatar-page.mjs';
import {mapRouterPage} from './map-router/page.mjs';
import {basicMenu, settings} from './settings.mjs';

export default createSettingsSubsystem({
  channel: settings.channel,
  pages: {
    basic: () => basicPage(basicMenu),
    'avatar-setting': avatarPage(settings),
    'map-router': mapRouterPage,
  },
});
