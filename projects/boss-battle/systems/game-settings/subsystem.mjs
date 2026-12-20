import {cancelled, completed, defineSubsystem} from '@loomrealm/subsystem';
import {createControlsConsumer} from '@loomrealm-game/common-controls/subsystem';
import {CHANNEL, panelFields, validSettings} from './settings.mjs';

const targetKey = 'settings-panel';

export default defineSubsystem(scope => ({
  async frame(frame) {
    let listener, controls, domain, finish;
    const outcome = new Promise(resolve => { finish = resolve; });
    const abort = () => finish(cancelled());
    try {
      if (frame.signal.aborted) return cancelled();
      frame.signal.addEventListener('abort', abort, {once: true});
      listener = scope.presentationEvents.createListener({frame, channels: [CHANNEL]});
      listener.on(CHANNEL, ({name, source, data}) => {
        if (source.subsystemKey !== 'game-settings' || source.targetKey !== targetKey) return;
        if (name === 'settings.cancel') abort();
        if (name === 'settings.save' && validSettings(data.values)) finish(completed(data.values));
      });
      const {zakum, ...panel} = frame.params;
      let loadouts = null;
      try {
        const record = await scope.content.record('adventure', 'struct.BossBattleLoadouts', 'preview',
          {signal: frame.signal});
        loadouts = record.value;
      } catch (error) {
        if (!frame.signal.aborted) console.warn('Loadout preview unavailable', error);
      }
      if (frame.signal.aborted) return cancelled();
      domain = scope.createRenderDomain({zIndex: 10, roots: [
        {key: targetKey, tag: 'bb-settings', attrs: {}, data: {...panel, fields: panelFields(zakum), loadouts}, children: []},
      ]});
      controls = createControlsConsumer(scope.presentationEvents, frame, {
        onEvent({button, action, repeat}) {
          if (action === 'down' && !repeat && ['up', 'down', 'left', 'right', 'start'].includes(button)) {
            domain.emit({targetKey, name: 'navigate', data: {button}});
          }
        },
      });
      return await outcome;
    } finally {
      frame.signal.removeEventListener('abort', abort);
      controls?.close();
      listener?.close();
      domain?.close();
    }
  },
}));
