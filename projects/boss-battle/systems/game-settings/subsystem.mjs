import {basicPage} from '../../../shared/game-settings/basic/page.mjs';
import {avatarPage} from '../../../shared/game-settings/avatar-page.mjs';
import {createSettingsSubsystem} from '../../../../src/presentation/settings/subsystem.mjs';
import {basicMenu, settings} from './settings.mjs';
import {bossPage} from './boss-page.mjs';

export default createSettingsSubsystem({
  channel: settings.channel,
  pages: {
    basic: () => basicPage(basicMenu),
    'avatar-setting': avatarPage(settings),
    'boss-setting': bossPage,
  },
});
