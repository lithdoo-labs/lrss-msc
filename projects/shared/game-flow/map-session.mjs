import {cancelled, completed, failed} from '@loomrealm/subsystem';

// A map Frame owns its input bindings. The subsystem instance owns the world
// between a completed start and the next resume, including its cancellation signal.
export function createMapSession(scope, initialize, {invalidState, failureCode, legacyInitial = false}) {
  const lifetime = new AbortController();
  let phase = 'new', world, current, failure;

  function dispose() {
    if (phase === 'closed') return;
    phase = 'closed';
    scope.signal?.removeEventListener('abort', stop);
    lifetime.abort();
    world?.close();
    world = null;
  }

  function stop() {
    if (!current) return dispose();
    phase = 'closing';
    lifetime.abort();
    current.exit.resolve(cancelled());
    return current.done.promise;
  }

  const session = {
    signal: lifetime.signal,
    get frame() { return current?.frame; },
    get running() { return phase === 'running'; },
    pause(context) {
      if (phase !== 'running') return;
      const outcome = completed({key: 'start', context});
      phase = 'pausing';
      current.exit.resolve(outcome);
    },
    fail(error) {
      failure ??= failed(error);
      current?.exit.resolve(failure);
    },
  };

  async function run(frame) {
    const key = frame.params?.key;
    const initial = key === 'initial' || (legacyInitial && key === undefined);
    const resume = key === 'resume';
    const allowed = (initial && phase === 'new') || (resume && phase === 'paused');
    if (!allowed) {
      return failed({code: invalidState, message: 'Unexpected map call in ' + phase});
    }
    const binding = {frame, exit: Promise.withResolvers(), done: Promise.withResolvers()};
    current = binding;
    phase = 'binding';
    frame.signal.addEventListener('abort', stop, {once: true});
    let keepWorld = false;
    try {
      if (frame.signal.aborted || scope.signal?.aborted) return cancelled();
      if (initial) {
        scope.signal?.addEventListener('abort', stop, {once: true});
        const result = await initialize(session);
        if (result.type === 'failed' || result.type === 'cancelled') return result;
        world = result;
      }
      if (lifetime.signal.aborted) return cancelled();
      if (failure) return failure;
      // Finish applying a saved configuration before accepting any input.
      const attached = world.attach(frame, resume);
      if (attached) await attached;
      if (lifetime.signal.aborted) return cancelled();
      if (failure) return failure;
      phase = 'running';
      const outcome = await binding.exit.promise;
      if (lifetime.signal.aborted) return cancelled();
      if (failure) return failure;
      keepWorld = outcome.type === 'completed';
      return outcome;
    } catch (cause) {
      if (lifetime.signal.aborted) return cancelled();
      return failed({code: failureCode, message: String(cause)});
    } finally {
      frame.signal.removeEventListener('abort', stop);
      try {
        world?.detach(frame);
        if (keepWorld) phase = 'paused';
      } finally {
        current = null;
        binding.done.resolve();
        if (phase !== 'paused') dispose();
      }
    }
  }

  return {frame: run, shutdown: stop, failed: stop};
}
