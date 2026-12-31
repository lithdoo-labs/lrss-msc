// Retained manifests reserve their full decoded size before any reads begin.
// Unlike a per-effect LRU, completing one effect cannot evict the next cast.
export const SKILL_PRELOAD_LIMITS = Object.freeze({ maxResources: 320, maxBytes: 32 * 1024 * 1024, concurrency: 2 });
