import {MARKET} from '../../../../src/presentation/settings/avatar-settings.mjs';
import {createSettings, settings} from './settings.mjs';

import {pickpocketStatus} from '../../../../src/presentation/settings/pickpocket.mjs';

const targetKey = 'settings-launcher';

export function mountTravelSettings(scope, frame, handler, {mapId, canOpen, resetInput, loadoutFor, install}) {
  const restored = Promise.withResolvers();
  const listener = scope.presentationEvents.createListener({frame, channels: [settings.channel]});
  let state, paused = false, closed = false;
  const fallback = () => restored.resolve({});
  const timeout = setTimeout(fallback, 5000);
  function stopRestore() {
    clearTimeout(timeout);
    frame.signal.removeEventListener('abort', fallback);
  }
  frame.signal.addEventListener('abort', fallback, {once: true});
  listener.on(settings.channel, ({name, source, data}) => {
    if (source.subsystemKey !== 'adventure-map' || source.targetKey !== targetKey) return;
    if (name === 'settings.loaded') restored.resolve(data.values);
    if (name === 'settings.open') void open();
  });

  function close() {
    closed = true;
    stopRestore();
    fallback();
    listener.close();
    launcher?.close();
  }

  let launcher;
  try {
    launcher = scope.createRenderDomain({zIndex: 5, roots: [
      {key: targetKey, tag: settings.tag + '-launcher', attrs: {}, data: {}, children: []},
    ]});
  } catch (error) {
    close();
    throw error;
  }

  // Call only after a successful arrival, once the new map owns the Avatar.
  function arrived() {
    if (mapId() !== MARKET) return;
    const {loadout, speed, jump} = state.saved;
    const role = loadoutFor(loadout);
    const active = handler.avatar.configuration;
    const changed = active.equipment?.id !== role.equipment.id;
    if (changed || speed !== active.attributes.speed || jump !== active.attributes.jump) {
      const {equipment, skills} = role;
      handler.prepareAvatarConfiguration({equipment, skills, attributes:{speed, jump}})
        .publish(() => { if (changed) install(role); });
    }
    state.arrived(MARKET);
  }

  async function open() {
    if (!state || closed || paused || frame.signal.aborted || !canOpen()) return;
    paused = true;
    resetInput();
    try {
      const params = state.panel(mapId());
      const result = await frame.call('game-settings', {...params,
        active: {...params.active, ...handler.avatar.configuration.attributes}});
      if (closed || frame.signal.aborted) return;
      if (result.type === 'failed') console.warn('Settings failed', result.error);
      if (result.type !== 'completed') return;
      state.remember(result.value);
      if (Object.keys(state.saved).some(key => params.values[key] !== state.saved[key])) {
        launcher.emit({targetKey, name: 'settings.persist', data: {values: state.saved}});
      }
      arrived();
    } catch (error) {
      if (!closed && !frame.signal.aborted) console.warn('Cannot apply settings', error);
    } finally {
      resetInput();
      paused = false;
    }
  }

  return {
    get paused() { return paused; },
    status:pickpocketStatus(launcher),
    async restore() {
      const values = await restored.promise;
      stopRestore();
      if (!closed && !frame.signal.aborted) state = createSettings(values);
    },
    arrived, open, close,
  };
}
