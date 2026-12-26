import {gameSettingPage} from '../../../../src/presentation/settings/game-setting-page.mjs';
import {createSettingsSubsystem} from '../../../../src/presentation/settings/subsystem.mjs';
import {settings, panelFields} from './settings.mjs';

export default createSettingsSubsystem({
  channel: settings.channel,
  pages: {'game-setting': gameSettingPage(settings, ({zakum}) => panelFields(zakum))},
});
