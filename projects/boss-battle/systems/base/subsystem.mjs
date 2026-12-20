import {defineSubsystem} from '@loomrealm/subsystem';

export default defineSubsystem(scope => ({
  async frame(frame) {
    const controls = scope.createRenderDomain({zIndex: 0, roots: [
      {key: 'game-controls-input', tag: 'game-controls-input', attrs: {'initial-gamepad-press': 'emit'}, data: {}, children: []},
    ]});
    try { return await frame.call('boss-map', frame.params); }
    finally { controls.close(); }
  },
}));
