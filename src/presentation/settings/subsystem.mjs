import {cancelled, completed, defineSubsystem, failed} from '@loomrealm/subsystem';
import {createControlsConsumer} from '@loomrealm-game/common-controls/subsystem';

// A page prepares its render data and handles local actions. Only this host
// owns the Frame bindings, the window and the single terminal outcome.
export function createSettingsSubsystem({channel, pages}) {
  const registry = new Map(Object.entries(pages));
  return defineSubsystem(scope => {
    let serial = 0, active;
    function stop() {
      active?.abort();
    }

    async function frame(frame) {
      const {params} = frame;
      if (frame.signal.aborted || scope.signal?.aborted) return cancelled();
      const prepare = registry.get(params?.key);
      if (!prepare) return failed({code: 'UNKNOWN_SETTINGS_PAGE', message: 'Unknown settings page'});
      if (active) return failed({code: 'SETTINGS_BUSY', message: 'Settings already open'});

      const targetKey = 'settings-panel-' + ++serial;
      const controller = new AbortController();
      active = controller;
      const signal = AbortSignal.any([frame.signal, controller.signal, ...(scope.signal ? [scope.signal] : [])]);
      const outcome = Promise.withResolvers();
      let listener, controls, domain, done = false;
      function finish(result) {
        if (done) return;
        done = true;
        outcome.resolve(result);
      }
      const abort = () => finish(cancelled());
      const fail = error => finish(failed({code: 'SETTINGS_PAGE_FAILED', message: String(error)}));
      const emit = (name, data) => {
        if (!done && !signal.aborted) domain.emit({targetKey, name, data});
      };
      const complete = value => {
        if (!done && !signal.aborted) finish(completed(value));
      };
      function handle(action, event) {
        if (done) return;
        try {
          const result = action(event, emit);
          if (result !== undefined) complete(result);
        } catch (error) { fail(error); }
      }

      signal.addEventListener('abort', abort, {once: true});
      try {
        // Stop immediately even when a content provider ignores cancellation.
        const page = await Promise.race([prepare({params, content: scope.content, signal, complete}), outcome.promise]);
        if (done) return await outcome.promise;
        listener = scope.presentationEvents.createListener({frame, channels: [channel]});
        listener.on(channel, event => {
          const source = event.source;
          if (source?.subsystemKey !== 'game-settings' || source.targetKey !== targetKey) return;
          handle(page.onEvent, event);
        });
        domain = scope.createRenderDomain({zIndex: 10, roots: [
          {key: targetKey, tag: page.tag, attrs: {}, data: page.data, children: []},
        ]});
        if (!done) controls = createControlsConsumer(scope.presentationEvents, frame, {
          onEvent: event => handle(page.onInput, event),
          ...(page.onState && {onState: state => handle(page.onState, state)}),
        });
        return await outcome.promise;
      } catch (error) {
        fail(error);
        return await outcome.promise;
      } finally {
        signal.removeEventListener('abort', abort);
        controller.abort();
        controls?.close();
        listener?.close();
        domain?.close();
        active = undefined;
      }
    }

    return {frame, shutdown: stop, failed: stop};
  });
}
