import {MARKET} from '../../../shared/game-settings/avatar-settings.mjs';
import {createSettings, settings} from './settings.mjs';

import {pickpocketStatus} from '../../../../src/presentation/settings/pickpocket.mjs';

const targetKey = 'settings-launcher';

export function mountTravelSettings(scope, initialFrame, handler, {mapId, loadoutFor, install, requestMenu, cancelCharge, signal}) {
  const restored = Promise.withResolvers();
  let binding;
  let state, closed = false;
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
    binding = listener;
    listener.on(settings.channel, ({name, source, data}) => {
      if (binding !== listener || frame.signal.aborted) return;
      if (source.subsystemKey !== 'adventure-map' || source.targetKey !== targetKey) return;
      if (name === 'settings.loaded' && !state) restored.resolve(data.values);
      if (name === 'settings.open' && state) requestMenu('launcher');
      if (name === 'settings.cancelCharge' && state) cancelCharge?.();
    });
  }

  function unbind() {
    const previous = binding;
    binding = null;
    previous?.close();
  }

  function close() {
    if (closed) return;
    closed = true;
    stopRestore();
    fallback();
    unbind();
    launcher?.close();
  }

  let launcher, cleanseVisible = false;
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

  function resume(frame) {
    bind(frame);
    const change = frame.params.settings;
    if (change === undefined) return;
    const values = change?.values;
    if (!values || !settings.validSettings(values)) throw new TypeError('Invalid saved settings');
    const changed = Object.keys(state.saved).some(key => values[key] !== state.saved[key]);
    if (changed) {
      state.remember(values);
      launcher.emit({targetKey, name: 'settings.persist', data: {values: state.saved}});
    }
    // Retry a failed market installation on the next save, even if values match.
    try { arrived(); }
    catch (error) {
      console.warn('Cannot apply settings', error);
      launcher.emit({targetKey, name: 'settings.retry', data: {market: true}});
    }
  }

  return {
    status:pickpocketStatus(launcher),
    cleanse(visible) {
      if (closed || visible === cleanseVisible) return;
      launcher.update({nodes: [{key: targetKey, data: {set: {cleanse: visible}}}]});
      cleanseVisible = visible;
    },
    async restore() {
      const values = await restored.promise;
      stopRestore();
      if (!closed && !signal.aborted) state = createSettings(values);
    },
    arrived, resume, close, unbind, snapshot,
    travelFailed() {
      if (!closed && binding) launcher.emit({targetKey, name: 'settings.travel-failed', data: {}});
    },
  };
}
