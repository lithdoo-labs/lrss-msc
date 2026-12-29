/** Resource dependencies from existing validated component input, never from DOM attributes. */
const renderDependencyCache = new WeakMap();
const atlasDependencyCache = new WeakMap();
export function collectRenderResources(data) {
  if (!data || typeof data !== "object") return [];
  const cached = renderDependencyCache.get(data);
  if (cached) return cached;
  const resources = new Map();
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    if (value.resource?.namespace && value.resource?.key && value.resource?.contentVersion) {
      const ref = value.resource;
      resources.set(`${ref.namespace}\0${ref.key}\0${ref.contentVersion}`, {
        resource: ref, width: value.pageWidth ?? value.width, height: value.pageHeight ?? value.height,
      });
    }
    for (const key of Object.keys(value)) if (key !== "resource") visit(value[key]);
  };
  visit(data);
  const result = [...resources.values()];
  // Projector payloads already own immutable refs. Freeze only our wrappers,
  // never a caller's mutable declarations or their resource references.
  if (Object.isFrozen(data) && result.every(d => Object.isFrozen(d.resource))) {
    for (const declared of result) Object.freeze(declared);
    Object.freeze(result);
  }
  renderDependencyCache.set(data, result);
  return result;
}

export function collectAtlasResources(data) {
  const pages = collectRenderResources(data);
  const cached = atlasDependencyCache.get(pages);
  if (cached) return cached;
  const extents = pages.map(d => ({...d, exactSize:false, minSize:true}));
  if (Object.isFrozen(pages)) {
    for (const extent of extents) Object.freeze(extent);
    atlasDependencyCache.set(pages, Object.freeze(extents));
  }
  return extents;
}

/** Called before any scene-owned read/paint, including nodes added during error. */
export function renderPreparationSuspended(node) {
  const root = node.closest?.("ms-scene-view");
  const status = node.closest?.("ms-viewport-frame")?.getScenePreparationStatus?.(root);
  if (status?.state === "error") {
    if (node._renderSuspension !== status.token) node.cancelRenderPreparation?.({ suspend: true, token: status.token });
    return true;
  }
  if (node._renderSuspension && node._renderSuspension !== status?.token) node._renderSuspension = null;
  return Boolean(node._renderSuspension);
}

/** Lower bound only: actual PNG size and other live owners remain service checks. */
export function preflightRenderResources(declarations, maxBytes) {
  const physical = new Map();
  for (const d of declarations) {
    const r = d.resource;
    if (!r || !Number.isSafeInteger(d.width) || d.width < 1 || !Number.isSafeInteger(d.height) || d.height < 1) throw new TypeError("invalid scene image declaration");
    const key = `${r.namespace}\0${r.key}\0${r.contentVersion}`;
    const prior = physical.get(key) ?? { width: 0, height: 0, exact: null };
    const exact = d.exactSize !== false;
    if (exact && prior.exact && (prior.exact.width !== d.width || prior.exact.height !== d.height)) throw new TypeError("conflicting scene image sizes");
    if (exact) prior.exact = d;
    prior.width = Math.max(prior.width, d.width); prior.height = Math.max(prior.height, d.height);
    if (prior.exact && (prior.width > prior.exact.width || prior.height > prior.exact.height)) throw new TypeError("scene image does not cover declared extent");
    physical.set(key, prior);
  }
  let bytes = 0;
  for (const d of physical.values()) bytes += d.width * d.height * 4;
  if (!Number.isSafeInteger(bytes) || bytes > maxBytes) throw new RangeError("RESOURCE_LIMIT scene image lower bound exceeds decoded budget");
  return { images: physical.size, bytes };
}
