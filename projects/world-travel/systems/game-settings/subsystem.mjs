import {completed, defineSubsystem, failed} from '@loomrealm/subsystem';
import {createSettingsSubsystem} from '../../../../src/presentation/settings/subsystem.mjs';
import {settings} from './settings.mjs';

// Adapt only the installed form's two UI actions. A Frame abort still cancels
// the entire call and must never be interpreted as a user closing the page.
const createForm = createSettingsSubsystem(settings, undefined, {
  save: values => completed({key: 'save', values}),
  cancel: () => completed({key: 'cancel'}),
});

export default defineSubsystem(scope => {
  const form = createForm(scope);
  return {
    async frame(frame) {
      if (frame.params?.key !== 'game-setting') {
        return failed({code: 'UNKNOWN_SETTINGS_PAGE', message: 'Expected game-setting'});
      }
      return form.frame(frame);
    },
  };
});
