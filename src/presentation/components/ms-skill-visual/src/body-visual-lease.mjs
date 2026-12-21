/**
 * Local body handoff. The world item owns the copy. A retired token cannot
 * bring an old snapshot back, and only a successful commit clears an error.
 */
export const BODY_DISPLAY_GRACE_MS = 2000;

export class BodyVisualLease {
  constructor() {
    this.token = 0;
    this.active = null;
    this.snapshot = null;
    this.waitStarted = null;
    this.error = false;
    this.hidden = false;
    this.sceneEpoch = null;
  }

  acquire(bodyKey, presentation) {
    if (this.error) return null;
    if (!presentation || presentation.bodyKey !== bodyKey) return null;
    if (this.sceneEpoch !== null && presentation.sceneEpoch !== this.sceneEpoch) {
      this.clearScene();
    }
    this.sceneEpoch = presentation.sceneEpoch;
    this.token += 1;
    this.active = { token: this.token, bodyKey, sceneEpoch: presentation.sceneEpoch, facing: null, committed: false };
    if (this.waitStarted === null) this.waitStarted = 0;
    return this.active.token;
  }

  noteTime(token, elapsedInWait) {
    if (!this.active || this.active.token !== token || this.hidden || this.error) return this.status(token);
    if (this.active.committed) return "ready";
    if (elapsedInWait >= BODY_DISPLAY_GRACE_MS) {
      this.error = true;
      this.snapshot = null;
      return "error";
    }
    return this.snapshot ? "handoff" : "loading";
  }

  committed(token) {
    // A late paint or a successful retry can recover the current body only.
    if (!this.active || this.active.token !== token) return false;
    this.active.committed = true;
    this.snapshot = null;
    this.waitStarted = null;
    this.error = false;
    return true;
  }

  release(token, snapshot) {
    const current = this.active;
    if (!current || current.token !== token) return "ignored";
    this.active = null;
    if (this.error || this.hidden || snapshot === null) return "cleared";
    if (current.sceneEpoch !== this.sceneEpoch) return "cleared";
    this.snapshot = snapshot;
    return "held";
  }

  clearScene() {
    this.active = null;
    this.snapshot = null;
    this.waitStarted = null;
    this.error = false;
    this.sceneEpoch = null;
    this.token += 1;
  }

  hide() {
    this.hidden = true;
    this.snapshot = null;
    this.waitStarted = null;
  }

  show() {
    this.hidden = false;
    this.waitStarted = 0;
    this.error = false;
  }

  status(token) {
    if (this.hidden) return "hidden";
    if (this.error) return "error";
    if (this.active?.token === token && this.active.committed) return "ready";
    if (this.snapshot) return "handoff";
    return "loading";
  }
}
