import assert from 'node:assert/strict';
import {COVER_MS} from '../../../src/presentation/components/ms-viewport/src/scene-presentation-contract.mjs';
import {TickDriver} from '../../../src/simulation/map/tick-driver.mjs';
import {openContactGate} from './scene-presentation-harness.mjs';
import {replayRenderOps} from './render-replay.mjs';

export function controlledBusinessClock(t) {
  let now=0,serial=0;const callbacks=new Map();
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setInterval',(callback,ms)=>{assert.equal(ms,4);callbacks.set(++serial,callback);return serial;});
  t.mock.method(globalThis,'clearInterval',id=>callbacks.delete(id));
  // The status-effect fixtures need to isolate one monster release while other
  // actors keep moving. Restrict only combat admission for the selected timer.
  // Never emit scene loading to do that: real loading must stop the entire clock.
  const suppressed = new Set(), timers = new Map();
  const prepare = TickDriver.prototype.prepareTicks;
  function runWithoutIncoming(callback) {
    const mock = t.mock.method(TickDriver.prototype, 'prepareTicks', function(count, step, ...rest) {
      const withoutIncoming = (...args) => ({ ...step(...args), ready: false, ordinaryPrepared: false });
      return prepare.call(this, count, withoutIncoming, ...rest);
    });
    try { callback(); }
    finally { mock.mock.restore(); mock.mock.resetCalls(); }
  }
  return {
    get timers() { return callbacks.size; },
    // One wake at full black. M8.4 separately covers ticks during the fade.
    cover() { this.advance(COVER_MS, COVER_MS); },
    controlMobAdmission(h) {
      openContactGate(h);
      if (!timers.has(h)) {
        const claimed = new Set(timers.values());
        const fresh = [...callbacks.values()].filter(callback => !claimed.has(callback));
        assert.equal(fresh.length, 1, 'bind exactly one new map timer');
        timers.set(h, fresh[0]);
      }
      const callback = timers.get(h);
      const suspend = () => suppressed.add(callback);
      suspend.ready = () => suppressed.delete(callback);
      suspend.ready();
      return suspend;
    },
    advance(ms, batch = 20) {
      for (let rest = ms; rest > 0;) {
        const delta = Math.min(rest, batch);
        now += delta;
        rest -= delta;
        for (const callback of callbacks.values()) {
          if (suppressed.has(callback)) runWithoutIncoming(callback);
          else callback();
        }
      }
    },
  };
}

export function createDomainHarness({ failOnAttr = null, failReplace = false } = {}) {
  const domains = [];
  const createRenderDomain = (state) => {
    const keys=nodes=>new Set(nodes.flatMap(n=>[n.key,...keys(n.children ?? [])]));
    let liveKeys=keys(state.roots);const consumed=new Set();
    const domain = {
      initialState: state, state, patches: [],
      patch(patch) {
        assert.equal(domain.closed, false);
        const next = replayRenderOps(domain.state, patch.ops);
        const nextKeys = keys(next.roots);
        for (const key of nextKeys) assert.ok(liveKeys.has(key) || !consumed.has(key), 'consumed key ' + key);
        for (const key of liveKeys) if (!nextKeys.has(key)) consumed.add(key);
        liveKeys = nextKeys;
        domain.state = next;
        domain.patches.push(patch);
        domain.publications.push({patch});
      },
      updates: [],
      replacements: [],
      publications: [],
      closed: false,
      update(update) {
        if (domain.closed) throw new Error("update after close");
        if (failOnAttr !== null && update.nodes?.some(n => Object.hasOwn(n.attrs?.set ?? {}, failOnAttr))) {
          throw new Error(`projection failed while setting ${failOnAttr}`);
        }
        domain.state = replayRenderOps(domain.state, update.nodes ?? []);
        domain.updates.push(update);
        domain.publications.push({ update });
      },
      replace(state) {
        if (domain.closed) throw new Error("replace after close");
        if (failReplace) throw new Error("replace rejected");
        const nextKeys=keys(state.roots);
        for(const key of nextKeys)assert.ok(liveKeys.has(key)||!consumed.has(key),`consumed Render key reintroduced: ${key}`);
        for(const key of liveKeys)if(!nextKeys.has(key))consumed.add(key);
        liveKeys=nextKeys;
        domain.state = state;
        domain.replacements.push(state);
        domain.publications.push({ state });
      },
      emit() {},
      closeCount: 0,
      close() { domain.closed = true; domain.closeCount++; },
    };
    domains.push(domain);
    return domain;
  };
  return { domains, createRenderDomain };
}

export function createViewportHarness(initial = { width: 800, height: 600 }) {
  const listeners = new Set();
  const unsubscribed = [];
  const viewport = {
    current: initial,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        unsubscribed.push(true);
      };
    },
  };
  return {
    viewport,
    notify(value) {
      viewport.current = value;
      for (const listener of [...listeners]) listener(value);
    },
    get listenerCount() { return listeners.size; },
    get unsubscribeCount() { return unsubscribed.length; },
  };
}

/** Fake PresentationEventClient wired to the REAL pinned Controls consumer. */
export function createPresentationEventsHarness() {
  const listeners = [];
  const client = {
    createListener({ channels }) {
      const handlers = new Map();
      const listener = {
        channels: [...channels],
        handlers,
        closed: false,
        on(channel, handler) {
          handlers.set(channel, handler);
          return () => handlers.delete(channel);
        },
        setChannels(next) { listener.channels = [...next]; },
        close() {
          listener.closed = true;
          handlers.clear();
        },
      };
      listeners.push(listener);
      return listener;
    },
  };
  return {
    client,
    listeners,
    /** Dispatch one Presentation Event the way the projector would. */
    dispatch(channel, name, data, source = {}) {
      for (const listener of listeners) {
        if (listener.closed) continue;
        const handler = listener.handlers.get(channel);
        if (typeof handler === "function") handler({ channel, name, data, source });
      }
    },
  };
}

export function createFrame({ params = null, id = "test-frame" } = {}) {
  const controller = new AbortController();
  return {
    id,
    params,
    signal: controller.signal,
    abort: () => controller.abort(),
    call: async () => { throw new Error("unexpected frame.call"); },
  };
}

export async function waitFor(check, label, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`timed out waiting for ${label}`);
}

/** Press a direction through the REAL consumer: fresh state + down event. */
export function pressDirection(harness, button, held) {
  harness.eventsHarness.dispatch("controls.state", "input.state", { down: held ?? [button] });
  harness.eventsHarness.dispatch("controls.event", "input.event", { action: "down", button, repeat: false });
}
