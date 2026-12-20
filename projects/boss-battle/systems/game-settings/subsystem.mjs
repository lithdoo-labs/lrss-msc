import {cancelled, completed, defineSubsystem} from '@loomrealm/subsystem';
import {createControlsConsumer} from '@loomrealm-game/common-controls/subsystem';
import {CHANNEL, fields, validSettings} from './settings.mjs';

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
      domain = scope.createRenderDomain({zIndex: 10, roots: [
        {key: targetKey, tag: 'bb-settings', attrs: {}, data: {...frame.params, fields}, children: []},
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
