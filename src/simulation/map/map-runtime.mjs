/**
 * One logical map state owner. The adapter defines the admitted state schema,
 * snapshot compatibility and Slot membership; LRSS owns candidate isolation and
 * execution ownership. It has no renderer, content loader or gameplay policy.
 */
export function createMapRuntimeRegistry(adapter) {
  const maps = new WeakMap();
  function get(runtime) {
    let map = maps.get(runtime);
    if (!map) {
      map = new MapRuntime(runtime, adapter, get);
      maps.set(runtime, map);
    }
    return map;
  }
  return get;
}

class MapRuntime {
  #adapter; #get; #executionOwner; #avatarAccess = null;
  constructor(runtime, adapter, get) {
    this.runtime = runtime;
    this.#adapter = adapter;
    this.#get = get;
    Object.freeze(this);
  }
  get executionOwner() { return this.#executionOwner; }
  set executionOwner(value) { this.#executionOwner = value; }
  get avatar() { return this.#avatarAccess?.active ? this.#avatarAccess : null; }
  // Handler residency calls this only at the trusted installation boundary.
  installAvatarAccess(access) { this.#avatarAccess = access; }
  // A committed-state view, never a second population or mutable Slot authority.
  get slots() {
    return Object.freeze(this.#adapter.slots(this.runtime).map(slot => Object.freeze(slot)));
  }
  prepare(work, options) {
    const runtime = this.runtime, adapter = this.#adapter;
    adapter.validate(runtime);
    const base = adapter.captureBase(runtime), owner = this.#executionOwner;
    const draft = adapter.fork(runtime), draftMap = this.#get(draft);
    if (owner) draftMap.executionOwner = { ...owner };
    const result = work(draft);
    adapter.validate(draft);
    const nextOwner = draftMap.executionOwner;
    // Allocate the install payload before publication; installation is synchronous.
    const install = adapter.prepareInstall(runtime, draft, options);
    adapter.freeze(draft);
    let consumed = false, status = 'prepared';
    const assertCurrent = () => adapter.assert(
      !consumed && this.#executionOwner === owner && adapter.matchesBase(runtime, base),
      'stale map business candidate');
    const commit = () => {
      consumed = true;
      try { install(); if (nextOwner) this.#executionOwner = nextOwner; status='committed'; }
      catch(error){status='installation-failed';throw error;}
    };
    return { runtime: draft, result, assertCurrent,get status(){return status;},
      commit() { assertCurrent(); commit(); },
      publish(publish) { assertCurrent();try{publish();}catch(error){status='publication-rejected';throw error;}commit(); } };
  }
}
