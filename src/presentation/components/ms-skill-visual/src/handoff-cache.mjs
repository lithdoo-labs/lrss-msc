import { SkillResourceCache, SKILL_PRELOAD_LIMITS } from './skill-resource-cache.mjs';

export const HANDOFF_IMAGES = 320;
const clients = new WeakMap();

// The renderer binds v5
// manifest ownership to the map transaction and effect ownership to sceneEpoch.
export class HandoffCache extends SkillResourceCache {
  createLease({manifest = false, epoch, mapId, fromMapId} = {}) {
    const live = this._manifestIndex().manifests;
    if (!manifest && live.some(l => l.mapId !== undefined) && !live.some(l => l.epoch === epoch))
      throw new Error('unrelated resource lease during handoff');
    if (manifest && mapId !== undefined) {
      if (!/^\d{9}$/.test(mapId) || !Number.isSafeInteger(epoch) || epoch < 0)
        throw new TypeError('invalid handoff map identity');
      if (live.length && (live.length !== 1 || live[0].mapId !== fromMapId ||
        fromMapId === mapId || epoch <= live[0].epoch))
        throw new Error('invalid concurrent map handoff');
    }
    const lease = super.createLease({manifest});
    Object.assign(lease, {epoch, mapId, fromMapId});
    if (manifest && mapId !== undefined) {
      const close = lease.close.bind(lease);
      lease.close = () => {
        if (lease.closed) return;
        // A late render disconnect must not keep the retired scene's budget alive.
        for (const child of [...this.leases])
          if (!child.manifest && child.epoch === epoch) child.close();
        close();
      };
    }
    return lease;
  }

  _retained(replacing, frames) {
    const manifests = [...this.leases].filter(l => l.manifest && l.mapId !== undefined &&
      (l === replacing ? frames : l.frames).size);
    if (manifests.length !== 2) {
      const retained = super._retained(replacing, frames);
      this.owner.maxEntries = SKILL_PRELOAD_LIMITS.maxResources;
      return retained;
    }
    const [source, target] = manifests;
    if (source.mapId !== target.fromMapId || source.epoch >= target.epoch)
      throw new Error('unrelated resource domains');
    const byEpoch = new Map([[source.epoch, new Set()], [target.epoch, new Set()]]);
    const union = new Map();
    let bytes = 0;
    for (const lease of this.leases) {
      const resources = lease === replacing ? frames : lease.frames;
      if (!resources.size) continue;
      const group = byEpoch.get(lease.epoch);
      if (!group) throw new Error('unrelated resource lease during handoff');
      for (const [key, frame] of resources) {
        group.add(key);
        const prior = union.get(key);
        if (prior && (prior.width !== frame.width || prior.height !== frame.height))
          throw new TypeError('conflicting skill resource dimensions');
        if (!prior) bytes += frame.width * frame.height * 4;
        union.set(key, frame);
      }
      if (group.size > SKILL_PRELOAD_LIMITS.maxResources) throw new RangeError(`single scene exceeds ${SKILL_PRELOAD_LIMITS.maxResources} skill images`);
    }
    if (union.size > HANDOFF_IMAGES) throw new RangeError(`handoff exceeds ${HANDOFF_IMAGES} skill images`);
    if (bytes > SKILL_PRELOAD_LIMITS.maxBytes) throw new RangeError('skill resource decoded byte budget exceeded');
    this.owner.maxEntries = HANDOFF_IMAGES;
    return union;
  }
}

function cacheFor(client) {
  if (!clients.has(client)) clients.set(client, new HandoffCache(client));
  return clients.get(client);
}

export function acquireManifest(client, element) {
  const mapId = element.getAttribute('handoff-map');
  const token = element.getAttribute('handoff-token');
  const report = state => {
    if (token) element._context.emitCustomEvent('skill.handoff',{token,state},
      {broadcast:false,channel:'adventure.skill-handoff'});
  };
  let lease;
  try { lease = cacheFor(client).createLease(mapId === null ? {manifest:true} : {
    manifest:true, mapId, fromMapId:element.getAttribute('handoff-from'),
    epoch:Number(element.getAttribute('handoff-epoch')),
  }); } catch (error) { report('error'); throw error; }
  if (token) {
    const retain = lease.retain.bind(lease), prepare = lease.prepare.bind(lease);
    lease.retain = frames => {
      try { retain(frames); } catch (error) { report('error'); throw error; }
    };
    lease.prepare = async () => {
      try { await prepare(); } catch (error) { report('error'); throw error; }
      report('ready');
    };
  }
  return lease;
}

export function acquireSprite(client, prior, epoch) {
  if (prior && !prior.closed && prior.epoch === epoch) return prior;
  prior?.close();
  return cacheFor(client).createLease({epoch});
}
