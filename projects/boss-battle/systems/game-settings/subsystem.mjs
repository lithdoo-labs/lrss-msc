import {cancelled, completed, defineSubsystem} from '@loomrealm/subsystem';
import {gameSettingPage} from '../../../../src/presentation/settings/game-setting-page.mjs';
import {createSettingsSubsystem} from '../../../../src/presentation/settings/subsystem.mjs';
import {settings, panelFields} from './settings.mjs';

const createPages = createSettingsSubsystem({
  channel: settings.channel,
  pages: {'game-setting': gameSettingPage(settings, ({zakum}) => panelFields(zakum))},
});

// Until M6 the Boss Map caller sends an unkeyed snapshot and expects raw
// values. Keep the actual LoomRealm Frame for all presentation listeners.
export default defineSubsystem(scope => {
  const pages = createPages(scope);
  return {
    ...pages,
    async frame(frame) {
      if (!frame.params || Object.hasOwn(frame.params, 'key')) return pages.frame(frame);
      const result = await pages.frame(frame, {...frame.params, key: 'game-setting'});
      if (result.type !== 'completed') return result;
      return result.value.key === 'save' ? completed(result.value.values) : cancelled();
    },
  };
});
