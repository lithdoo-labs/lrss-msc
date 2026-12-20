import {publishSceneChanges} from '../../../../src/presentation/projection/scene-projection.mjs';
import {defineSubsystem, cancelled, failed} from '@loomrealm/subsystem';
import {createControlsConsumer} from '@loomrealm-game/common-controls/subsystem';
import {planSchedulerDrain} from '../../../../src/simulation/movement/simulation-scheduler.mjs';
import {movementIntentFromHeldForState} from '../../../../src/simulation/movement/movement-intent.mjs';
import {createScenePresentationGate, sceneEventFromOwnerPublication} from '../../../../src/presentation/components/ms-viewport/src/scene-presentation-gate.mjs';
import {createMapTransition} from '../../../../src/presentation/components/ms-viewport/src/map-transition.mjs';
import {SCENE_PRESENTATION_CHANNEL} from '../../../../src/presentation/components/ms-viewport/src/scene-presentation-contract.mjs';
import {wrapSceneWithViewportFrame, logicalViewportFromScreen, logicalViewportFromResolutionEvent, VIEWPORT_RESOLUTION_CHANNEL} from '../../../../src/presentation/components/ms-viewport/src/viewport-frame.mjs';
import {DEFAULT_VIEWPORT_RANGE, resolveViewportFrame} from '../../../../src/presentation/components/ms-viewport/src/layout.mjs';
import {entrance, prepareTravel, prepareMarketChange, restoreMarket} from './travel.mjs';
import {sceneAudio} from './audio.mjs';
import {preloadRoot, preloadPatch, matchesPreload, PRELOAD_CHANNEL} from '../../presentation/core-preload.mjs';
import {bossHudRoot, bossHudPatch, bossHudTransition} from '../../presentation/boss-hud.mjs';
import {createMapHost} from './runtime.mjs';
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

function sceneRoots(field, viewport, boss) {
  const roots = [sceneAudio(field)];
  const suffix = ':e' + field.sceneEpoch;
  if (field.skillSet?.forms) {
    const resources = collectRenderResources(field.skillSet.forms);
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
    let settings;
    let launcher, menuEvents, paused = false, masked = new Set();
    let held = [], jump = false, accumulator = 0, last = performance.now();
    let viewport = logicalViewportFromScreen(scope.viewport.current) ?? {width: 1000, height: 700};
    let rejectFatal;
    const fatal = new Promise((_, reject) => { rejectFatal = reject; });
    // Install the rejection handler before asynchronous content/preparation work.
    fatal.catch(() => {});
    const guarded = work => { if (!stopped) try { work(); } catch (error) { stopped = true; rejectFatal(error); } };
    const presses = [];
    let readyAction = null;
    const project = ticks => host.publish({ticks, held, presses, jumpPressed: jump, viewport, readyAction}, (nodes, root, boss, edits) => {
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
    function resetClock() {
      last = performance.now();
      accumulator = 0;
      presses.length = 0;
      jump = false;
    }
    async function openSettings() {
      if (paused || stopped || !transition.playable || frame.signal.aborted) return;
      paused = true;
      held = [];
      resetClock();
      try {
        const result = await frame.call('game-settings', settings.panel(field.mapId));
        if (stopped || frame.signal.aborted) return;
        if (result.type === 'completed') {
          const previous = settings.saved;
          settings.remember(result.value);
          if (Object.keys(previous).some(key => previous[key] !== settings.saved[key])) {
            launcher.emit({targetKey: 'settings-launcher', name: 'settings.persist', data: {values: settings.saved}});
          }
          if (field.mapId === MARKET && settings.active.loadout !== settings.saved.loadout) await travel(null);
          else settings.arrived(field.mapId);
        }
        if (result.type === 'failed') console.warn('Settings failed', result.error);
      } catch (error) {
        if (!frame.signal.aborted) console.warn('Cannot open settings', error);
      } finally {
        // State precedes edges. Ignore inherited holds until a release or a fresh press.
        masked = null;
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
    async function travel(portal) {
      const operation = transition.begin();
      let next;
      try {
        if (!await operation.delay || stopped || frame.signal.aborted) return;
        const choices = !portal || portal.targetMap === MARKET ? settings.saved : settings.active;
        next = portal ? await prepareTravel(scope.content, field, portal, host.state.movement.facing, frame.signal,
          host.state.incoming, choices, host.state.skills)
          : await prepareMarketChange(scope.content, field, host.state, frame.signal, choices);
        if (stopped || frame.signal.aborted || !gate.ready) return;
        const binding = gate.prepare(next.field.root.key, next.field.sceneEpoch);
        const layout = sceneLayout(next.field, scope.viewport.current);
        const size = layout.viewport ?? viewport;
        next.host.publish({viewport: size}, (_, root, boss) => {
          const wrapped = wrapSceneWithViewportFrame(root, binding, transition.data);
          domain.replace({zIndex: 0, roots: sceneRoots(next.field, {...wrapped, attrs: layout.attrs}, boss)});
        });
        gate.commit(binding);
        const previous = host;
        viewport = size;
        readyAction = null;
        field = next.field;
        host = next.host;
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
        guarded(() => operation.finish());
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
        if (name === 'settings.open') void openSettings();
      });
      launcher = scope.createRenderDomain({zIndex: 5, roots: [
        {key: 'settings-launcher', tag: 'bb-settings-launcher', attrs: {}, data: {}, children: []},
      ]});
      const fallback = () => restored.resolve({});
      const timeout = setTimeout(fallback, 5000);
      frame.signal.addEventListener('abort', fallback, {once: true});
      settings = createSettings(field.settings, await restored.promise);
      clearTimeout(timeout);
      frame.signal.removeEventListener('abort', fallback);
      if (frame.signal.aborted) return cancelled();
      try {
        field = await restoreMarket(scope.content, field, settings, frame.signal);
      } catch (error) {
        if (frame.signal.aborted) return cancelled();
        console.warn('Saved loadout unavailable', error);
        launcher.emit({targetKey: 'settings-launcher', name: 'settings.retry', data: {market: true}});
      }
      host = createMapHost(field);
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
        } else {
          const next = logicalViewportFromResolutionEvent(event);
          if (next) { viewport = next; if (domain) project(0); }
        }
      }));
      host.publish({viewport}, (_, root) => { domain = scope.createRenderDomain({zIndex: 0, roots: sceneRoots(field, wrapSceneWithViewportFrame(root, gate.binding, transition.data))}); });
      function updateHeld(next) {
        if (transition.playable && movementIntentFromHeldForState(next).jump && !movementIntentFromHeldForState(held).jump) jump = true;
        held = next;
      }
      controls = createControlsConsumer(scope.presentationEvents, frame, {
        onState(state) {
          if (paused) return;
          masked ??= new Set(state.down);
          for (const key of masked) if (!state.down.includes(key)) masked.delete(key);
          updateHeld(state.down.filter(key => !masked.has(key)));
        },
        onEvent(event) {
          if (paused || stopped) return;
          if (event.action === 'down' && !event.repeat && masked?.delete(event.button)) updateHeld([...held, event.button]);
          if (!transition.playable) return;
          if (event.button === 'start' && event.action === 'down' && !event.repeat) {
            void openSettings();
            return;
          }
          if (event.action === 'down' && !event.repeat && (field.skillSet?.buttons[event.button] ||
              (field.boss?.event.kind === 'altar' && event.button === 'west'))) {
            presses.push(event.button);
          }
          const portal = entrance(field, host.state.movement, event);
          if (portal) void travel(portal).catch(rejectFatal);
        },
      });
      unsubscribe = scope.viewport.subscribe(() => guarded(() => {
        const next = sceneLayout(field, scope.viewport.current).viewport;
        if (next) { viewport = next; project(0); }
      }));
      last = performance.now();
      timer = setInterval(() => guarded(() => {
        const now = performance.now(), elapsed = Math.max(0, now - last); last = now;
        if (paused || !transition.running) { accumulator = 0; jump = false; presses.length = 0; return; }
        const drain = planSchedulerDrain(elapsed, accumulator);
        if (drain.ticksToRun) { project(drain.ticksToRun); jump = false; presses.length = 0; }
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
      controls?.close(); unsubscribe?.(); subscription?.close(); transition.close(); gate.close(); domain?.close(); host?.close();
    }
  },
}));
