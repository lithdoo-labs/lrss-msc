import {createSceneProjection, publishSceneChanges} from '../../../../src/presentation/projection/scene-projection.mjs';
import {pickpocketStatus} from '../../../../src/presentation/settings/pickpocket.mjs';
import {defineSubsystem, cancelled, failed} from '@loomrealm/subsystem';
import {createControlsConsumer} from '@loomrealm-game/common-controls/subsystem';
import {planSchedulerDrain} from '../../../../src/simulation/movement/simulation-scheduler.mjs';
import {createMapInput} from './map-input.mjs';
import {createScenePresentationGate, sceneEventFromOwnerPublication} from '../../../../src/presentation/components/ms-viewport/src/scene-presentation-gate.mjs';
import {createMapTransition} from '../../../../src/presentation/components/ms-viewport/src/map-transition.mjs';
import {SCENE_PRESENTATION_CHANNEL} from '../../../../src/presentation/components/ms-viewport/src/scene-presentation-contract.mjs';
import {wrapSceneWithViewportFrame, logicalViewportFromScreen, logicalViewportFromResolutionEvent, VIEWPORT_RESOLUTION_CHANNEL} from '../../../../src/presentation/components/ms-viewport/src/viewport-frame.mjs';
import {DEFAULT_VIEWPORT_RANGE, resolveViewportFrame} from '../../../../src/presentation/components/ms-viewport/src/layout.mjs';
import {entrance, prepareTravel, prepareMarketChange, prepareStartup} from './travel.mjs';
import {createBossPlayer} from './skill/player.mjs';
import {sceneAudio,skillClips} from './audio.mjs';
import {preloadRoot, preloadPatch, matchesPreload, PRELOAD_CHANNEL} from '../../presentation/core-preload.mjs';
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
  return collectRenderResources([skillSet?.forms ?? {},skillSet?.blasts ?? []]);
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
  const preload = preloadRoot(field);
  if (preload) roots.push(preload);
  roots.push(viewport);
  const hud = bossHudRoot(field, boss);
  if (hud) roots.push(hud);
  return roots;
}

export default defineSubsystem(scope => ({
  async frame(frame) {
    let host, domain, controls, subscription, unsubscribe, timer, stopped = false, abort;
    const gate = createScenePresentationGate();
    const player = createBossPlayer(scope.content);
    let settings;
    let launcher, menuEvents, status, paused = false;
    let accumulator = 0, last = performance.now();
    let viewport = logicalViewportFromScreen(scope.viewport.current) ?? {width: 1000, height: 700};
    let rejectFatal;
    const fatal = new Promise((_, reject) => { rejectFatal = reject; });
    // Install the rejection handler before asynchronous content/preparation work.
    fatal.catch(() => {});
    const guarded = work => { if (!stopped) try { work(); } catch (error) { stopped = true; rejectFatal(error); } };
    const input = createMapInput();
    let readyAction = null;
    const project = ticks => host.publish({ticks, held: input.held, presses: input.presses, jumpPressed: input.jump, viewport, readyAction}, (nodes, root, boss, edits) => {
      const hud = bossHudPatch(field, host.state.boss, boss);
      if (hud) nodes.push(hud);
      if (host.state.boss?.phase === 'waiting' && boss.phase !== 'waiting') {
        nodes.push({key: 'audio:bgm:e' + field.sceneEpoch, data: {set: {track: field.boss.event.music}}});
      }
      const preload = preloadPatch(field, host.state.boss, boss);
      if (preload) nodes.push(preload);
      publishSceneChanges(domain, {nodes, edits});
    }, sound => domain.emit(sound));
    let field;
    function activeSettings() {
      const {equipment, attributes} = player.handler.avatar.configuration;
      return {...settings.active, loadout: equipment.id, ...attributes};
    }
    function resetClock() {
      last = performance.now();
      accumulator = 0;
      input.clear();
    }
    async function openSettings() {
      if (paused || stopped || !transition.playable || frame.signal.aborted) return;
      paused = true;
      input.pause();
      resetClock();
      try {
        const result = await frame.call('game-settings', {...settings.panel(field.mapId), active: activeSettings()});
        if (stopped || frame.signal.aborted) return;
        if (result.type === 'completed') {
          const previous = settings.saved;
          settings.remember(result.value);
          if (Object.keys(previous).some(key => previous[key] !== settings.saved[key])) {
            launcher.emit({targetKey: 'settings-launcher', name: 'settings.persist', data: {values: settings.saved}});
          }
          if (field.mapId === MARKET) {
            const active = activeSettings(), {saved} = settings;
            if (active.loadout !== saved.loadout) await travel(null);
            else {
              if (active.speed !== saved.speed || active.jump !== saved.jump) host.setMovementSettings(saved);
              settings.arrived(field.mapId);
            }
          }
        }
        if (result.type === 'failed') console.warn('Settings failed', result.error);
      } catch (error) {
        if (!frame.signal.aborted) console.warn('Cannot open settings', error);
      } finally {
        // State precedes edges. Ignore inherited holds until a release or a fresh press.
        resetClock();
        paused = false;
      }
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
      return !paused && !stopped && transition.data === null && (gate.ready || gate.diagnostics().state === 'loading');
    }
    async function travel(portal) {
      const operation = portal ? transition.begin() : null;
      let next;
      try {
        if ((operation && !await operation.delay) || stopped || frame.signal.aborted) return;
        const choices = !portal || portal.targetMap === MARKET ? settings.saved : activeSettings();
        next = portal ? await prepareTravel(scope.content, field, portal, host.state.movement.facing, frame.signal,
          host.state.incoming, choices, host.state.skills, player)
          : await prepareMarketChange(scope.content, field, host.state, frame.signal, choices, player);
        if (stopped || frame.signal.aborted || !gate.ready) return;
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
        readyAction = null;
        field = next.field;
        host = next.host;
        status(field.skillSet.pickpocket,host.state.skills.pickpocketMs);
        settings.arrived(field.mapId);
        previous.close();
      } catch (error) {
        // Keep the published scene playable. A fresh Up press retries preparation.
        if (!stopped && !frame.signal.aborted) {
          console.warn('Boss Battle portal failed', error);
          if (!portal || portal.targetMap === MARKET) launcher.emit({targetKey: 'settings-launcher',
            name: 'settings.retry', data: {market: !portal}});
        }
      } finally {
        if (next && next.host !== host) next.host.close();
        guarded(() => operation?.finish());
      }
    }
    try {
      field = (await scope.content.record('adventure', 'struct.BossBattleField', 'bootstrap', {signal: frame.signal})).value;
      // Read preferences before publishing the first player. Never apply a late reply to a live fight.
      const restored = Promise.withResolvers();
      menuEvents = scope.presentationEvents.createListener({frame, channels: [CHANNEL]});
      menuEvents.on(CHANNEL, ({name, source, data}) => {
        if (source.subsystemKey !== 'boss-map' || source.targetKey !== 'settings-launcher') return;
        if (name === 'settings.loaded') restored.resolve(data.values);
        if (name === 'settings.open' && acceptsInput()) input.open();
      });
      launcher = scope.createRenderDomain({zIndex: 5, roots: [
        {key: 'settings-launcher', tag: 'bb-settings-launcher', attrs: {}, data: {}, children: []},
      ]});
      status = pickpocketStatus(launcher);
      const fallback = () => restored.resolve({});
      const timeout = setTimeout(fallback, 5000);
      frame.signal.addEventListener('abort', fallback, {once: true});
      settings = createSettings(field.settings, await restored.promise);
      clearTimeout(timeout);
      frame.signal.removeEventListener('abort', fallback);
      if (frame.signal.aborted) return cancelled();
      let startup, restoredPreset = true;
      try {
        startup = await prepareStartup(scope.content, field, settings.saved, frame.signal, player);
      } catch (error) {
        if (frame.signal.aborted) return cancelled();
        if (settings.saved.loadout === settings.active.loadout) throw error;
        console.warn('Saved loadout unavailable', error);
        restoredPreset = false;
        startup = await prepareStartup(scope.content, field, settings.active, frame.signal, player);
        launcher.emit({targetKey: 'settings-launcher', name: 'settings.retry', data: {market: true}});
      }
      ({field, host} = startup);
      gate.commit(gate.prepare(field.root.key, field.sceneEpoch));
      subscription = await scope.events.subscribe([SCENE_PRESENTATION_CHANNEL, VIEWPORT_RESOLUTION_CHANNEL, PRELOAD_CHANNEL], event => guarded(() => {
        if (event.channel === PRELOAD_CHANNEL) {
          const message = sceneEventFromOwnerPublication(event, 'boss-map');
          if (matchesPreload(message, field, host.state.boss, gate.diagnostics().domainId)) {
            readyAction = message.data.ready === true ? message.data.token : null;
            if (!readyAction) console.warn('Boss Battle skipped unavailable attack', message.data.token);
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
      host.publish({viewport}, (_, root) => { domain = scope.createRenderDomain({zIndex: 0, roots: sceneRoots(field, wrapSceneWithViewportFrame(root, gate.binding, transition.data))}); });
      if (restoredPreset) settings.arrived(field.mapId);
      controls = createControlsConsumer(scope.presentationEvents, frame, {
        onState(state) {
          if (!paused) input.state(state.down, acceptsInput());
        },
        onEvent(event) {
          if (paused || stopped || event.action !== 'down' || event.repeat) return;
          input.press(event, acceptsInput(), field.skillSet?.buttons[event.button] ||
            (event.button === 'west' && (field.drops || field.boss?.event.kind === 'altar')));
        },
      });
      unsubscribe = scope.viewport.subscribe(() => guarded(() => {
        const next = sceneLayout(field, scope.viewport.current).viewport;
        if (next) { viewport = next; project(0); }
      }));
      last = performance.now();
      timer = setInterval(() => guarded(() => {
        const now = performance.now(), elapsed = Math.max(0, now - last); last = now;
        if (paused || !transition.running) { accumulator = 0; return; }
        if (transition.playable && input.start) { void openSettings(); return; }
        if (transition.playable && input.portal &&
            !(field.skillSet?.teleport && (input.held.includes('east') || input.presses.includes('east')))) {
          const portal = entrance(field, host.state.movement, input.portal);
          if (portal) {
            input.clear();
            void travel(portal).catch(rejectFatal);
            return;
          }
        }
        const drain = planSchedulerDrain(elapsed, accumulator);
        if (drain.ticksToRun) {
          project(drain.ticksToRun);
          status(field.skillSet.pickpocket,host.state.skills.pickpocketMs);
          input.clear();
        }
        accumulator = drain.nextAccumulatorMs;
      }), 4);
      const aborted = new Promise(resolve => { abort = resolve; frame.signal.addEventListener('abort', abort, {once: true}); if (frame.signal.aborted) resolve(); });
      await Promise.race([aborted, fatal]);
      return cancelled();
    } catch (error) {
      return frame.signal.aborted ? cancelled() : failed({code: 'BOSS_BATTLE_MAP_FAILED', message: String(error?.stack ?? error)});
    } finally {
      stopped = true; clearInterval(timer); frame.signal.removeEventListener('abort', abort);
      menuEvents?.close(); launcher?.close();
      controls?.close(); unsubscribe?.(); subscription?.close(); transition.close(); gate.close(); domain?.close(); host?.close(); player.close();
    }
  },
}));
