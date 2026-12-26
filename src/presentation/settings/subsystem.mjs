import {cancelled, completed, defineSubsystem} from '@loomrealm/subsystem';
import {createControlsConsumer} from '@loomrealm-game/common-controls/subsystem';

const targetKey = 'settings-panel';

export function createSettingsSubsystem({tag, channel, namespace, validSettings, fields}, panelFields = () => fields,
  {save = completed, cancel = cancelled} = {}) {
  return defineSubsystem(scope => ({
    async frame(frame) {
      let listener, controls, domain, finish;
      const outcome = new Promise(resolve => { finish = resolve; });
      const abort = () => finish(cancelled());
      try {
        if (frame.signal.aborted) return cancelled();
        frame.signal.addEventListener('abort', abort, {once: true});
        listener = scope.presentationEvents.createListener({frame, channels: [channel]});
        listener.on(channel, ({name, source, data}) => {
          if (source.subsystemKey !== 'game-settings' || source.targetKey !== targetKey) return;
          if (name === 'settings.cancel') finish(cancel());
          if (name === 'settings.save' && validSettings(data?.values)) finish(save(data.values));
        });
        const {market, values, active} = frame.params;
        let loadouts = null;
        try {
          const record = await scope.content.record('adventure', namespace, 'preview',
            {signal: frame.signal});
          loadouts = record.value;
        } catch (error) {
          if (!frame.signal.aborted) console.warn('Loadout preview unavailable', error);
        }
        if (frame.signal.aborted) return cancelled();
        domain = scope.createRenderDomain({zIndex: 10, roots: [
          {key: targetKey, tag, attrs: {}, data: {market, values, active, fields: panelFields(frame.params), loadouts}, children: []},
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
}
