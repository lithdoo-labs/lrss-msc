import {defineSubsystem} from '@loomrealm/subsystem';
import {mountControls, runGameFlow} from '../../../shared/game-flow/base.mjs';
import {settingsRoutes} from './routes.mjs';

export const BASE_SUBSYSTEM_KEY = 'base';
export const BASE_CHILD_SUBSYSTEM_KEY = settingsRoutes.map;
export const BASE_CONTROLS_INPUT_KEY = 'game-controls-input';

export default defineSubsystem(scope => ({
  async frame(frame) {
    // installTravelSettings installs the third subsystem and launch flag together.
    if (frame.params?.settings === true) return runGameFlow(scope, frame, settingsRoutes);

    // Historical two-subsystem packages forward arbitrary input and outcome verbatim.
    const controls = mountControls(scope);
    try {
      return await frame.call(BASE_CHILD_SUBSYSTEM_KEY, frame.params);
    } finally {
      controls.close();
    }
  },
}));
