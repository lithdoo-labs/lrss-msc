/** Handler-owned participation, never part of a map snapshot or population.
 * Maps receive a revocable read view, not the Avatar or a movement copy.
 */
export class AvatarResidency {
  #current = null; #revision = 0; #closed = false; #id; #movement;
  constructor(avatarId, readMovement) { this.#id = avatarId; this.#movement = readMovement; }
  get current() { return this.#current; }
  get revision() { return this.#revision; }
  // A live view must not share the ticket's closure over the previous map.
  #createAccess(map) {
    const owner = this;
    return Object.freeze({
      avatarId: this.#id, map,
      get active() { return owner.#current === this && !owner.#closed; },
      get movement() { return this.active ? owner.#movement() : null; },
    });
  }
  prepare(map) {
    if (this.#closed) throw new TypeError('Avatar residency closed');
    if (map !== null && typeof map?.installAvatarAccess !== 'function') throw new TypeError('Invalid residency map');
    if (map?.avatar && map.avatar !== this.#current) throw new TypeError('Map already has an Avatar');
    const source = this.#current, revision = this.#revision;
    const next = map === null ? null : source?.map === map ? source : this.#createAccess(map);
    return Object.freeze({ access: next,
      assertCurrent: () => {
        if (this.#closed || this.#revision !== revision ||
            (map?.avatar && map.avatar !== source)) throw new TypeError('Stale Avatar residency');
      },
      // Trusted installation only: all checks occur before external publication.
      install: () => {
        if (source?.map !== map) source?.map.installAvatarAccess(null);
        this.#current = next;
        map?.installAvatarAccess(next);
        this.#revision++;
      },
    });
  }
  close() {
    if (this.#closed) return;
    this.#closed = true; this.#current?.map.installAvatarAccess(null);
    this.#current = null; this.#revision++;
  }
}
