import { getRenderResourceService } from "../../../resources/render-resource-service.mjs";
import { DecodedResourceOwner } from "../../../resources/decoded-resource-owner.mjs";
import { SKILL_VISUAL_LIMITS } from "./limits.mjs";
import { damageGlyphFamily } from "./damage-number-contract.mjs";
import { isMobOrdinaryAuxResource } from "./validate.mjs";
import { permittedMobSkillImage } from "./mob-skill-permissions.mjs";

import { SKILL_PRELOAD_LIMITS } from "./skill-preload-policy.mjs";
export { SKILL_PRELOAD_LIMITS };
const skillResourceCaches = new WeakMap();

export function skillImage(frame) {
  return {resource: frame.resource, width: frame.pageWidth ?? frame.width, height: frame.pageHeight ?? frame.height};
}

export function skillResourceKey(frame) {
  const r = frame.resource;
  return `${r.namespace}\0${r.key}\0${r.contentVersion}`;
}

export function validateSkillResources(data) {
  if (!data || Object.keys(data).join() !== "resources" || !Array.isArray(data.resources)
    || data.resources.length > SKILL_PRELOAD_LIMITS.maxResources) throw new TypeError("invalid skill resource manifest");
  const unique = new Map();
  for (const frame of data.resources) {
    if (!frame || Object.keys(frame).sort().join() !== "height,resource,width"
      || !Number.isSafeInteger(frame.width) || frame.width < 1 || frame.width > SKILL_VISUAL_LIMITS.maxDimension
      || !Number.isSafeInteger(frame.height) || frame.height < 1 || frame.height > SKILL_VISUAL_LIMITS.maxDimension) {
      throw new TypeError("invalid skill resource dimensions");
    }
    const r = frame.resource;
    if (!r || (!["resource.Skill", "resource.Effect"].includes(r.namespace) && !isMobOrdinaryAuxResource(r) && !permittedMobSkillImage(frame))
      || typeof r.key !== "string" || !r.key || !/^sha256:[0-9a-f]{64}$/.test(r.contentVersion)) {
      throw new TypeError("invalid skill resource identity");
    }
    const key = skillResourceKey(frame), previous = unique.get(key);
    if (previous && (previous.width !== frame.width || previous.height !== frame.height)) {
      throw new TypeError("conflicting skill resource dimensions");
    }
    unique.set(key, frame);
  }
  if ([...unique.values()].reduce((bytes, frame) => bytes + frame.width * frame.height * 4, 0) > SKILL_PRELOAD_LIMITS.maxBytes) {
    throw new TypeError("skill resource decoded byte budget exceeded");
  }
  return unique;
}

export class SkillResourceCache {
  constructor(client, { decodeBitmap = (blob) => createImageBitmap(blob) } = {}) {
    this.leases = new Set();
    this.manifestIndex = null;
    this.service = getRenderResourceService(client);
    this.priorities = new Map();
    this.owner = new DecodedResourceOwner({
      isConnected: () => this.leases.size > 0,
      acquireResource: (frame) => this.service.acquire(frame.resource, {
        width: frame.width, height: frame.height, exactSize: true,
        priority: this.priorities.get(skillResourceKey(frame)) ?? true,
        decodeBitmap,
      }),
      maxEntries: SKILL_PRELOAD_LIMITS.maxResources,
      covers: (frame, bitmap) => frame.width === bitmap.width && frame.height === bitmap.height,
    });
  }

  get reads() {
    const counts = this.service.diagnostics().reads.byNamespace;
    return (counts["resource.Skill"] ?? 0) + (counts["resource.Effect"] ?? 0) + (counts["resource.Mob"] ?? 0) + (counts["resource.MobSkill"] ?? 0);
  }

  get decodes() {
    const counts = this.service.decodesByNamespace;
    return (counts["resource.Skill"] ?? 0) + (counts["resource.Effect"] ?? 0) + (counts["resource.Mob"] ?? 0) + (counts["resource.MobSkill"] ?? 0);
  }

  _retained(replacing, frames) {
    const all = new Map();
    for (const lease of this.leases) {
      for (const [key, frame] of lease === replacing ? frames : lease.frames) {
        const old = all.get(key);
        if (old && (old.width !== frame.width || old.height !== frame.height)) throw new TypeError("conflicting skill resource dimensions");
        all.set(key, frame);
      }
    }
    validateSkillResources({ resources: [...all.values()] });
    return all;
  }

  // A transient sprite cannot change the budget or owner pins if other live
  // leases still cover both sides of the change. Never pool handoff epochs.
  _coveredByManifest(lease, next) {
    if (lease.manifest) return false;
    const {manifests, declared} = this._manifestIndex();
    if (!manifests.length || manifests.some(m => m.mapId !== undefined &&
      (manifests.length !== 1 || m.epoch !== lease.epoch))) return false;
    const covers = frames => {
      for (const [key, frame] of frames) {
        const page = declared.get(key);
        // Drops share one atlas outside the preload manifests. The first
        // user and the last release must still run the full transaction.
        if (!page && frames.size === 1) return this._sharedPage(lease, key, frame);
        if (!page || page.width !== frame.width || page.height !== frame.height) return false;
      }
      return true;
    };
    return covers(lease.frames) && (!next || covers(next));
  }

  _sharedPage(lease, key, frame) {
    for (const other of this.leases) {
      if (other === lease || other.closed || other.manifest || other.epoch !== lease.epoch) continue;
      const page = other.frames.get(key);
      if (page) return page.width === frame.width && page.height === frame.height;
    }
    return false;
  }

  // Only successfully admitted manifests declare pages and damage glyphs.
  // Transient leases never extend the set of allowed glyphs.
  _manifestIndex() {
    if (!this.manifestIndex) {
      const manifests = [...this.leases].filter(l => l.manifest && !l.closed);
      const declared = manifests.length === 1 ? manifests[0].frames : new Map(manifests.flatMap(l => [...l.frames]));
      this.manifestIndex = {manifests, declared, complete: new Set()};
    }
    return this.manifestIndex;
  }

  createLease({ manifest = false } = {}) {
    const cache = this;
    const lease = {
      manifest, frames: new Map(), closed: false, generation: 0,
      retain(frames) {
        if (this.closed) throw new Error("skill resource lease closed");
        const next = validateSkillResources({ resources: frames.map(skillImage) });
        const retained = cache._coveredByManifest(this, next) ? null : cache._retained(this, next);
        this.frames = next;
        if (manifest) cache.manifestIndex = null;
        this.generation += 1;
        if (retained) cache.owner.retain(new Set(retained.keys()));
      },
      assertDamageManifest(glyphs) {
        const family = damageGlyphFamily(glyphs[0]?.resource);
        if (glyphs.some(g => damageGlyphFamily(g.resource) !== family)) throw new TypeError('mixed damage glyph families');
        const {declared, complete} = cache._manifestIndex();
        if (!complete.has(family)) {
          const pattern = new RegExp(`^basic/${family}(?:[01]/[0-9]|0/Miss)$`);
          const names = new Set();
          for (const {resource} of declared.values()) {
            if (resource.namespace === 'resource.Effect' && pattern.test(resource.key)) names.add(resource.key);
          }
          if (names.size !== 21) throw new Error('damage glyph manifest must declare all 21 glyphs');
          complete.add(family);
        }
        for (const g of glyphs) {
          const d = declared.get(skillResourceKey(g));
          if (!d || d.width !== g.width || d.height !== g.height) throw new Error('damage glyph is outside the prepared manifest');
        }
      },
      acquire(frame, priority = true) {
        if (this.closed || !this.frames.has(skillResourceKey(frame))) throw new Error("skill resource is not retained");
        cache.priorities.set(skillResourceKey(frame), priority);
        try { return cache.owner.acquire(skillImage(frame)); }
        finally { cache.priorities.delete(skillResourceKey(frame)); }
      },
      unpin(entry) { cache.owner.unpin(entry); },
      async prepare() {
        const generation = this.generation, frames = [...this.frames.values()];
        let cursor = 0;
        const errors = [];
        const worker = async () => {
          while (!this.closed && generation === this.generation && cursor < frames.length) {
            const frame = frames[cursor++];
            let entry;
            try { entry = this.acquire(frame, false); await entry.promise; }
            catch (error) { errors.push(error); }
            finally { if (entry) this.unpin(entry); }
          }
        };
        await Promise.all(Array.from({ length: SKILL_PRELOAD_LIMITS.concurrency }, worker));
        if (this.closed || generation !== this.generation) throw new DOMException("skill preparation superseded", "AbortError");
        if (errors.length) throw errors[0];
      },
      close() {
        if (this.closed) return;
        this.closed = true;
        this.generation += 1;
        const covered = cache._coveredByManifest(this);
        cache.leases.delete(this);
        if (manifest) cache.manifestIndex = null;
        this.frames.clear();
        if (cache.leases.size === 0) cache.owner.dispose();
        else if (!covered) cache.owner.retain(new Set(cache._retained(null, null).keys()));
      },
      diagnostics() {
        return { ...cache.owner.stats(), reads: cache.reads, decodes: cache.decodes, leases: cache.leases.size };
      },
      owner: cache.owner,
    };
    this.leases.add(lease);
    if (manifest) this.manifestIndex = null;
    return lease;
  }
}

export function acquireSkillResourceLease(client, options) {
  let cache = skillResourceCaches.get(client);
  if (!cache) { cache = new SkillResourceCache(client); skillResourceCaches.set(client, cache); }
  return cache.createLease(options);
}
