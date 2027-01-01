import {createProjectionProbe} from '../../../../../src/presentation/projection/projection-probe.mjs';

// A bounded per-scene trace, read by CDP only after the measurement. Do not
// retain gameplay objects or introduce messages on the renderer's data port.
// Keep the full 17 s Cloud Park battle, including the opening volleys.
export function createWorkerFrameTiming(clock = performance, capacity = 2048) {
  let projection, sceneEpoch, log, count, revision, step, publications;
  let current, started, stepStart, encoder;
  // Separate opt-in pass only. JSON size at the MSC domain boundary excludes
  // any transport envelope and must not add serialization to a timing sample.
  function measurePayloadBytes(enabled) {
    encoder = enabled === true ? new TextEncoder() : null;
  }
  function payloadBytes(edits, nodes) {
    if (!encoder) return -1;
    try {
      const payload = edits.length ? {ops:[...edits,...nodes.map(node=>({op:'update',...node}))]} : {nodes};
      return encoder.encode(JSON.stringify(payload)).byteLength;
    } catch { return -1; }
  }
  function scene(epoch) {
    const probe = createProjectionProbe(capacity);
    projection = probe;
    sceneEpoch = epoch;
    log = new Array(capacity);
    count = revision = step = publications = 0;
    return {record(root, next, edits, nodes) {
      if (probe !== projection) return;
      probe.record(root, next, edits, nodes);
      revision = next;
      // Empty commits advance the business revision without a renderer write.
      if (edits.length || nodes.length) {
        publications++;
        probe.published(next, {step:step + (current?.ticks.length ?? 0), workerTime:clock.now(), bytes:payloadBytes(edits,nodes)});
      }
    }};
  }
  function drain(plan, run) {
    const sample = current = {
      sceneEpoch, t:clock.now(), requested:plan.ticksToRun, discarded:plan.discardedTicks,
      accumulatorMs:plan.nextAccumulatorMs, before:publications, revBefore:revision,
      ticks:[], executed:0, prepareMs:0, stageMs:0, publishMs:0, commitMs:0,
      shots:0, shotNodes:0, numbers:0, hits:0, damage:[], rankChanges:0, rankReasons:{}, success:false,
    };
    try {
      run(plan.ticksToRun);
      sample.success = sample.executed === sample.requested;
    } finally {
      current = null;
      // Failed publications are retried by the game. A prepared step is not
      // committed time and must not also be counted on the successful retry.
      sample.attempted = sample.ticks.length;
      sample.ticks.length = sample.executed;
      sample.damage.length = sample.hits;
      if (sample.sceneEpoch === sceneEpoch) {
        step += sample.executed;
        sample.duration = clock.now() - sample.t;
        sample.after = publications;
        sample.revAfter = revision;
        log[count++ % capacity] = sample;
      }
    }
  }
  function snapshot() {
    const n = Math.min(count ?? 0, capacity);
    return {origin:clock.timeOrigin, sceneEpoch, overwritten:(count ?? 0) - n,
      log:Array.from({length:n}, (_, i) => log[(count - n + i) % capacity]),
      projection:projection?.snapshot() ?? []};
  }
  return {
    scene, drain, snapshot, measurePayloadBytes,
    startStep() { if (current) stepStart = clock.now(); },
    endStep(outcomes) {
      if (!current) return;
      current.ticks.push([step + current.ticks.length + 1, stepStart, clock.now() - stepStart]);
      if (outcomes) for (const outcome of outcomes) {
        if (outcome.kind === 'damage') current.damage.push([
          step + current.ticks.length, outcome.skillId, outcome.castSerial, outcome.eventId,
        ]);
      }
    },
    startPrepare() { started = clock.now(); },
    prepared() {
      const now = clock.now();
      current.prepareMs += now - started;
      current.shotNodes = 0;
      started = now;
    },
    projectiles(nodeCount) {
      if (current) current.shotNodes = nodeCount;
    },
    layout(fast, reason = 'unknown') {
      if (current && !fast) {
        current.rankChanges++;
        current.rankReasons[reason] = (current.rankReasons[reason] ?? 0) + 1;
      }
    },
    staged(feedback) {
      const now = clock.now();
      current.stageMs += now - started;
      current.shots = feedback?.volleys?.shots?.length ?? 0;
      current.numbers = feedback?.numbers?.length ?? 0;
      started = now;
    },
    published() {
      const now = clock.now();
      current.publishMs += now - started;
      started = now;
    },
    committed() {
      current.commitMs += clock.now() - started;
      current.executed = current.ticks.length;
      current.hits = current.damage.length;
    },
  };
}

// Only a separately built diagnostic Worker defines this constant as true.
export const frameTiming = import.meta.wtFrameTiming ? createWorkerFrameTiming() : null;
if (import.meta.wtFrameTiming) globalThis.__wtFrameTiming = Object.freeze({
  snapshot:frameTiming.snapshot, measurePayloadBytes:frameTiming.measurePayloadBytes,
});
