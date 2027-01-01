import {createSceneProjection, publishSceneChanges} from '../../../../src/presentation/projection/scene-projection.mjs';
import {pickpocketStatus} from '../../../../src/presentation/settings/pickpocket.mjs';
import {createControlsConsumer} from '@loomrealm-game/common-controls/subsystem';
import {planSchedulerDrain} from '../../../../src/simulation/movement/simulation-scheduler.mjs';
import {resolveSimulationTiming} from '../../../../src/simulation/timing/simulation-timing.mjs';
import {createMapInput} from './map-input.mjs';
import {createScenePresentationGate, sceneEventFromOwnerPublication} from '../../../../src/presentation/components/ms-viewport/src/scene-presentation-gate.mjs';
import {createMapTransition} from '../../../../src/presentation/components/ms-viewport/src/map-transition.mjs';
import {SCENE_PRESENTATION_CHANNEL} from '../../../../src/presentation/components/ms-viewport/src/scene-presentation-contract.mjs';
import {wrapSceneWithViewportFrame, logicalViewportFromScreen, logicalViewportFromResolutionEvent, VIEWPORT_RESOLUTION_CHANNEL} from '../../../../src/presentation/components/ms-viewport/src/viewport-frame.mjs';
import {DEFAULT_VIEWPORT_RANGE, resolveViewportFrame} from '../../../../src/presentation/components/ms-viewport/src/layout.mjs';
import {entrance, prepareTravel, prepareMarketChange, prepareStartup} from './travel.mjs';
import {createBossPlayer} from './skill/player.mjs';
import {chargeSound, sceneAudio, skillClips} from './audio.mjs';
import {preloadRoots, preloadPatches, matchesPreload, PRELOAD_CHANNEL} from '../../presentation/core-preload.mjs';
import {bossHudRoot, bossHudPatch, bossHudTransition} from '../../presentation/boss-hud.mjs';
import {CHANNEL, MARKET, createSettings} from '../game-settings/settings.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';

// Keep short arenas inside their source VR even on large displays.
function sceneLayout(field, screen) {
  const {left, right, top, bottom} = field.root.data.bounds.sourceBounds;
  const range = {...DEFAULT_VIEWPORT_RANGE, maxWidth: Math.min(DEFAULT_VIEWPORT_RANGE.maxWidth, right - left),
    maxHeight: Math.min(DEFAULT_VIEWPORT_RANGE.maxHeight, bottom - top)};
  const size = resolveViewportFrame(screen.width, screen.height, range);
  return {attrs: {'max-width': String(range.maxWidth), 'max-height': String(range.maxHeight)},
    viewport: size && {width: size.width, height: size.height}};
}

function skillResources({skillSet}) {
  return collectRenderResources([skillSet?.forms ?? {}, skillSet?.blasts ?? []]);
}

function sceneRoots(field, viewport, boss) {
  const roots = [sceneAudio(field)];
  const suffix = ':e' + field.sceneEpoch;
  if (field.skillSet?.forms || field.skillSet?.blasts || field.mapId === MARKET) {
    const resources = skillResources(field);
    roots.push({key: 'forms' + suffix, tag: 'ms-skill-resources', attrs: {}, data: {resources}, children: []});
  }
  if (field.boss?.glyphs) {
    const resources = [...field.boss.glyphs, ...field.boss.incomingGlyphs].map(({width, height, resource}) => ({width, height, resource}));
    roots.push({key: 'numbers' + suffix, tag: 'ms-skill-resources', attrs: {}, data: {resources}, children: []});
  }
  roots.push(...preloadRoots(field));
  roots.push(viewport);
  const hud = bossHudRoot(field, boss);
  if (hud) roots.push(hud);
  return roots;
}

// Scene resources and subscriptions survive every Settings call. Only input
// listeners and the simulation timer belong to the currently running Frame.
export async function createBossWorld(scope, session) {
  const {signal} = session;
  const timing = resolveSimulationTiming(session.frame.params?.simulation);
  let host, domain, controls, subscription, unsubscribe, timer, stopped = false;
  const gate = createScenePresentationGate();
  const player = createBossPlayer(scope.content, timing);
  let settings;
  let launcher, menuEvents, status;
  let accumulator = 0, last;
  let viewport = logicalViewportFromScreen(scope.viewport.current) ?? {width: 1000, height: 700};
  function fatal(error) {
    stopped = true;
    session.fail({code: 'BOSS_BATTLE_MAP_FAILED', message: String(error?.stack ?? error)});
  }
  function guarded(work) {
    if (stopped || signal.aborted) return;
    try { work(); } catch (error) { fatal(error); }
  }
  const input = createMapInput();
  let cancelCharge = false;
  const replies = new Map();
  const notify = work => {
    try { work(); } catch (error) { console.warn('Boss Battle notification failed',error); }
  };
  function interruptCharge() {
    cancelCharge = Boolean(host?.state.skills?.activeCast?.chargeMs !== undefined ||
      host?.state.skills?.magnet || input.presses.includes('east'));
    const stop = chargeSound(field,host?.state.skills,true);
    if (stop) notify(()=>domain.emit(stop));
  }
  const project = ticks => {
    const previousMusic = host.state.boss?.musicIntent;
    const readyAction = field.boss?.event.parallel ? replies : replies.values().next().value;
    const state = host.publish({ticks, held: input.held, presses: input.presses, releases:input.releases,
      northReleased: input.northReleased, northPending: input.northPending, northCancelled: input.northCancelled,
      eastReleased: input.eastReleased, eastPending:input.eastPending, cancelCharge:cancelCharge || input.eastCancelled,
      jumpPressed: input.jump, viewport, readyAction}, (nodes, root, boss, edits) => {
      const hud = bossHudPatch(field, host.state.boss, boss);
      if (hud) nodes.push(hud);
      if (field.boss?.event.kind === 'altar' && host.state.boss?.phase === 'waiting' && boss.phase !== 'waiting' && field.boss.event.music) {
        nodes.push({key: 'audio:bgm:e' + field.sceneEpoch, data: {set: {track: field.boss.event.music}}});
      }
      nodes.push(...preloadPatches(field,host.state.boss,boss));
      publishSceneChanges(domain, {nodes, edits});
    }, sound => notify(()=>domain.emit(sound)));
    if (ticks) cancelCharge = false;
    // Consume only after publication. Zero-tick and paused scenes keep their replies.
    if (ticks && field.boss?.event.parallel && replies.size) {
      for (const token of replies.keys()) {
        if (!state.boss?.mobs.some(m=>m.preparing?.token===token)) replies.delete(token);
      }
    }
    const intent = state.boss?.musicIntent;
    if (intent && intent.serial !== previousMusic?.serial) {
      notify(()=>domain.update({nodes:[{key:'audio:bgm:e'+field.sceneEpoch,data:{set:{track:intent.track}}}]}));
    }
  };
  let field;
  function projectStatus() {
    const {skills} = host.state, set = field.skillSet;
    if (set.energy) return status(set.energy,0,{energy:!!skills.energy});
    if (set.hero) return status(set.hero,skills.stanceMs,skills.combo,null,skills.finalAttack);
    status(set.enchant ?? set.combo ?? set.shadowPartner ?? set.pickpocket,
      skills.pickpocketMs,
      skills.combo ?? {partner:skills.partner?.active,phoenix:skills.summon?.id==='3221005'},
      skills.enchant);
  }
  function activeSettings() {
    const {equipment, attributes} = player.handler.avatar.configuration;
    return {...settings.active, loadout: equipment.id, ...attributes};
  }
  function resetClock() {
    last = performance.now();
    accumulator = 0;
    input.clear();
  }
  function pause() {
    session.pause({
      mapId: field.mapId,
      settings: {...settings.panel(field.mapId), active: activeSettings()},
      ...(input.launcher ? {entry: 'launcher'} : {}),
    });
  }

  async function applySettings(change) {
    const previous = settings.saved;
    settings.remember(change?.values);
    const {saved} = settings;
    if (Object.keys(previous).some(key => previous[key] !== saved[key])) {
      launcher.emit({targetKey: 'settings-launcher', name: 'settings.persist', data: {values: saved}});
    }
    if (field.mapId !== MARKET) return;
    // Retry a previously failed outfit even when the saved values are identical.
    const active = activeSettings();
    if (active.loadout !== saved.loadout) return travel(null);
    if (active.speed !== saved.speed || active.jump !== saved.jump) host.setMovementSettings(saved);
    settings.arrived(field.mapId);
  }

  const transition = createMapTransition(gate, patch => {
    // The HUD is a sibling of the viewport. Cover it in the same publication
    // and restore it on reveal, including a failed portal preparation.
    const hud = bossHudTransition(field, patch.nodes[0].data.set.transition !== null);
    domain.update(hud ? {...patch, nodes: [...patch.nodes, hud]} : patch);
  }, resetClock);
  // Startup and portal transitions have an explicit cover. Resource updates
  // inside the current scene only suspend simulation, not input collection.
  function acceptsInput() {
    return session.running && !stopped && transition.data === null && (gate.ready || gate.diagnostics().state === 'loading');
  }
  async function travel(portal) {
    const operation = portal ? transition.begin() : null;
    let next;
    try {
      if ((operation && !await operation.delay) || stopped || signal.aborted) return;
      const choices = !portal || portal.targetMap === MARKET ? settings.saved : activeSettings();
      next = portal ? await prepareTravel(scope.content, field, portal, host.state.movement.facing, signal,
        host.state.incoming, choices, host.state.skills, player)
        : await prepareMarketChange(scope.content, field, host.state, signal, choices, player);
      if (stopped || signal.aborted || !gate.ready) return;
      const binding = portal && gate.prepare(next.field.root.key, next.field.sceneEpoch);
      const layout = sceneLayout(next.field, scope.viewport.current);
      const size = layout.viewport ?? viewport;
      next.host.publish({viewport: size}, (_, root, boss) => {
        if (!portal) {
          const previous = host.state.root;
          const batch = createSceneProjection(previous).prepare({children:root.children,
            updates:[{key:root.key, attrs:{set:root.attrs}}]});
          const resources = skillResources(next.field);
          batch.nodes.push({key:'forms:e' + field.sceneEpoch, data:{set:{resources}}});
          batch.nodes.push({key:'audio:skill:e' + field.sceneEpoch, data:{set:{clips:skillClips(next.field)}}});
          publishSceneChanges(domain, batch);
          return;
        }
        const wrapped = wrapSceneWithViewportFrame(root, binding, transition.data);
        domain.replace({zIndex: 0, roots: sceneRoots(next.field, {...wrapped, attrs: layout.attrs}, boss)});
      });
      if (binding) gate.commit(binding);
      const previous = host;
      viewport = size;
      replies.clear();
      field = next.field;
      host = next.host;
      cancelCharge = false;
      projectStatus();
      settings.arrived(field.mapId);
      previous.close();
    } catch (error) {
      // Keep the published scene playable. A fresh Up press retries preparation.
      if (!stopped && !signal.aborted) {
        console.warn('Boss Battle portal failed', error);
        if (!portal || portal.targetMap === MARKET) launcher.emit({targetKey: 'settings-launcher',
          name: 'settings.retry', data: {market: !portal}});
      }
    } finally {
      if (next && next.host !== host) next.host.close();
      guarded(() => operation?.finish());
    }
  }
  const restored = Promise.withResolvers();
  function bindLauncher(frame) {
    menuEvents = scope.presentationEvents.createListener({frame, channels: [CHANNEL]});
    menuEvents.on(CHANNEL, ({name, source, data}) => {
      if (session.frame !== frame || signal.aborted) return;
      if (source.subsystemKey !== 'boss-map' || source.targetKey !== 'settings-launcher') return;
      if (name === 'settings.loaded' && !settings) restored.resolve(data.values);
      if (name === 'settings.open' && acceptsInput()) input.open();
      if (name === 'settings.cancelCharge') interruptCharge();
    });
  }

  async function initialize() {
    field = (await scope.content.record('adventure', 'struct.BossBattleField', 'bootstrap', {signal})).value;
    if (signal.aborted) return;
    // Read preferences once, before publishing the first player.
    bindLauncher(session.frame);
    launcher = scope.createRenderDomain({zIndex: 5, roots: [
      {key: 'settings-launcher', tag: 'bb-settings-launcher', attrs: {}, data: {}, children: []},
    ]});
    const updateStatus = pickpocketStatus(launcher);
    status = (...args)=>notify(()=>updateStatus(...args));
    const fallback = () => restored.resolve({});
    const timeout = setTimeout(fallback, 5000);
    signal.addEventListener('abort', fallback, {once: true});
    try {
      if (signal.aborted) return;
      settings = createSettings(field.settings, await restored.promise);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', fallback);
    }
    if (signal.aborted) return;
    let startup, restoredPreset = true;
    try {
      startup = await prepareStartup(scope.content, field, settings.saved, signal, player);
    } catch (error) {
      if (signal.aborted) return;
      if (settings.saved.loadout === settings.active.loadout) throw error;
      console.warn('Saved loadout unavailable', error);
      restoredPreset = false;
      startup = await prepareStartup(scope.content, field, settings.active, signal, player);
      launcher.emit({targetKey: 'settings-launcher', name: 'settings.retry', data: {market: true}});
    }
    ({field, host} = startup);
    if (signal.aborted) return;
    gate.commit(gate.prepare(field.root.key, field.sceneEpoch));
    subscription = await scope.events.subscribe([SCENE_PRESENTATION_CHANNEL, VIEWPORT_RESOLUTION_CHANNEL, PRELOAD_CHANNEL], event => guarded(() => {
      if (event.channel === PRELOAD_CHANNEL) {
        const message = sceneEventFromOwnerPublication(event, 'boss-map');
        if (matchesPreload(message, field, host.state.boss, gate.diagnostics().domainId) &&
            !replies.has(message.data.token)) {
          // Keep the first terminal reply through pause, zero-tick draws and a rejected publication.
          // The committed plan token, never the callback, determines whether it can start.
          if (!field.boss.event.parallel) replies.clear();
          replies.set(message.data.token,{token:message.data.token,ready:message.data.ready});
          if (!message.data.ready) console.warn('Boss Battle skipped unavailable attack', message.data.token);
        }
      } else if (event.channel === SCENE_PRESENTATION_CHANNEL) {
        gate.receive(sceneEventFromOwnerPublication(event, 'boss-map'), binding => domain.update({nodes: [{key: 'viewport:frame', data: {set: {presentation: binding}}}]}));
        transition.sync();
        if (!gate.ready && !acceptsInput()) input.clear();
      } else {
        const next = logicalViewportFromResolutionEvent(event);
        if (next) { viewport = next; if (domain) project(0); }
      }
    }));
    if (signal.aborted) return;
    host.publish({viewport}, (_, root) => { domain = scope.createRenderDomain({zIndex: 0, roots: sceneRoots(field, wrapSceneWithViewportFrame(root, gate.binding, transition.data))}); });
    if (restoredPreset) settings.arrived(field.mapId);
    unsubscribe = scope.viewport.subscribe(() => guarded(() => {
      const next = sceneLayout(field, scope.viewport.current).viewport;
      if (next) { viewport = next; project(0); }
    }));
  }

  async function attach(frame, resume) {
    if (resume) {
      if (frame.params.settings !== undefined) await applySettings(frame.params.settings);
      if (signal.aborted || stopped) return;
      bindLauncher(frame);
    }
    controls = createControlsConsumer(scope.presentationEvents, frame, {
      onState(state) {
        if (session.running && session.frame === frame) input.state(state.down, acceptsInput());
      },
      onEvent(event) {
        if (!session.running || session.frame !== frame) return;
        input.press(event, acceptsInput(), field.skillSet?.buttons[event.button] ||
          (event.button === 'west' && (field.drops || field.boss?.event.cleanseDelayMs != null)));
      },
    });
    resetClock();
    timer = setInterval(() => guarded(() => {
      const now = performance.now(), elapsed = Math.max(0, now - last); last = now;
      // Sequence fights freeze as soon as departure is accepted, even during the cover fade.
      if (!session.running || !transition.running ||
          (field.boss?.event.kind === 'sequence' && !transition.playable)) { accumulator = 0; return; }
      if (transition.playable && input.start) { pause(); return; }
      if (transition.playable && input.portal &&
          !(field.skillSet?.teleport && (input.held.includes('east') || input.presses.includes('east')))) {
        const portal = entrance(field, host.state.movement, input.portal);
        if (portal) {
          interruptCharge();
          input.clear();
          void travel(portal).catch(fatal);
          return;
        }
      }
      const drain = planSchedulerDrain(elapsed, accumulator, timing);
      if (drain.ticksToRun) {
        project(drain.ticksToRun);
        projectStatus();
        input.consume(host.state.skills);
      }
      accumulator = drain.nextAccumulatorMs;
    }), 4);
  }

  function detach() {
    clearInterval(timer);
    timer = undefined;
    controls?.close();
    controls = null;
    menuEvents?.close();
    menuEvents = null;
    interruptCharge();
    input.pause();
  }

  function close() {
    stopped = true;
    unsubscribe?.();
    subscription?.close();
    transition.close();
    gate.close();
    domain?.close();
    launcher?.close();
    host?.close();
    player.close();
  }

  try {
    await initialize();
    return {attach, detach, close, get state() { return host.state; }};
  } catch (error) {
    detach();
    close();
    throw error;
  }
}
