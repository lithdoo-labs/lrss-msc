import {MARKET} from '../../../../src/presentation/settings/avatar-settings.mjs';
import {createSettings, settings} from './settings.mjs';

const targetKey = 'settings-launcher';

export function mountTravelSettings(scope, initialFrame, handler, {mapId, canOpen, resetInput, loadoutFor, install, requestMenu, signal = initialFrame.signal}) {
  const restored = Promise.withResolvers();
  let binding;
  let state, paused = false, closed = false;
  const fallback = () => restored.resolve({});
  const timeout = setTimeout(fallback, 5000);
  function stopRestore() {
    clearTimeout(timeout);
    signal.removeEventListener('abort', fallback);
  }
  signal.addEventListener('abort', fallback, {once: true});

  function bind(frame) {
    if (closed || binding) throw new Error('Invalid settings binding');
    const listener = scope.presentationEvents.createListener({frame, channels: [settings.channel]});
    binding = {frame, listener};
    listener.on(settings.channel, ({name, source, data}) => {
      if (binding?.listener !== listener || frame.signal.aborted) return;
      if (source.subsystemKey !== 'adventure-map' || source.targetKey !== targetKey) return;
      if (name === 'settings.loaded' && !state) restored.resolve(data.values);
      if (name === 'settings.open') {
        if (requestMenu) requestMenu('launcher');
        else void open();
      }
    });
  }

  function unbind() {
    const previous = binding;
    binding = null;
    previous?.listener.close();
  }

  function close() {
    if (closed) return;
    closed = true;
    stopRestore();
    fallback();
    unbind();
    launcher?.close();
  }

  let launcher;
  try {
    bind(initialFrame);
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

  function snapshot() {
    const params = state.panel(mapId());
    return {...params, active: {...params.active, ...handler.avatar.configuration.attributes}};
  }

  async function open() {
    const frame = binding?.frame;
    if (!state || !frame || closed || paused || frame.signal.aborted || !canOpen()) return;
    paused = true;
    resetInput();
    try {
      const params = snapshot();
      const result = await frame.call('game-settings', params);
      if (binding?.frame !== frame || frame.signal.aborted) return;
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
    async restore() {
      const values = await restored.promise;
      stopRestore();
      if (!closed && !signal.aborted) state = createSettings(values);
    },
    arrived, open, close, bind, unbind, snapshot,
  };
}
