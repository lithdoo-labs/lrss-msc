/** Shared candidate clock driver. Tick size, reduction order and state are adapter inputs. */
export class TickDriver {
  #revision = 0; #closed = false;
  get closed() { return this.#closed; }
  get revision() { return this.#revision; }
  invalidate() { this.#revision++; }
  close() { this.#closed = true; this.invalidate(); }

  prepareTicks(count, playerStep, afterTick, {
    assertActive, assert, maxTicks, prepare, readState, reduce, fingerprint, prepareState, install,
  }) {
    assertActive();
    assert(!this.#closed, 'combat runtime closed');
    assert(Number.isInteger(count) && count >= 1 && count <= maxTicks, 'invalid combat tick batch');
    const stamp = this.#revision, inputs = [];
    let executed = 0;
    const candidate = prepare(draft => {
      let result = readState();
      while (executed < count) {
        const args = playerStep(result, executed);
        inputs.push([args, fingerprint(args)]);
        const tick = reduce(draft, result, args);
        result = tick.result;
        executed++;
        if (afterTick?.(result, tick.runtime) === false) break;
      }
      return result;
    });
    const nextState = prepareState ? prepareState(candidate.result) : candidate.result;
    let consumed = false;
    const assertInputs = () => {
      assertActive();
      assert(!this.#closed, 'combat runtime closed');
      assert(!consumed && this.#revision === stamp && inputs.every(([args, base]) => fingerprint(args) === base),
        'stale combat tick');
    };
    const assertCurrent = () => { assertInputs(); candidate.assertCurrent(); };
    const publish = callback => {
      // The nested publisher checks its own base immediately before publication.
      assertInputs();
      candidate.publish(callback);
      install(nextState);
      this.invalidate();
      consumed = true;
      return { ...candidate.result, kind: 'committed' };
    };
    return { runtime: candidate.runtime, ...candidate.result, executed,
      prepareRender: candidate.prepareRender, assertCurrent, publish, commit: () => publish(() => {}) };
  }
}
