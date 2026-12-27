/** Internal, browser-safe content operations. Files and synchronous hashes stay in Node. */
export { canonicalJson } from "./identity/canonical-json.mjs";
export { cameraRectFromFootholds, isClientVrInset, resolveBounds } from "./map/bounds.mjs";
export {
  GROUP_NAMES, NO_VISUAL_PORTAL, PORTAL_VISUAL_BY_PT, RESOURCE_MISSING,
  SOURCE_ABSENT, SOURCE_EMPTY, SOURCE_PRESENT, UNSUPPORTED, VISUAL_PORTAL,
  diagnose, portalVisualName,
} from "./map/status.mjs";
export {
  assertTraceable, listDiagnosticsByCode, summarizeGroupStatus, validateContentClosure,
} from "./validation/validate.mjs";
export {
  DEPTH_BASE, avatarSortKey, backSortKey, compareDrawOrder, objSortKey,
  portalVisualSortKey, tileSortKey,
} from "./map/depth.mjs";
export {
  attachedEffectOrderKey, compareWorldOrder, damageNumberWorldOrderKey, dropWorldOrderKey,
  mobWorldOrderKey, npcWorldOrderKey, playerWorldOrderKey, projectedEffectOrderKey,
  staticWorldOrderKey, validateWorldOrderKey,
} from "./map/world-order.mjs";
export { assertStrictlyIncreasingOrder, orderDrawables } from "./map/order.mjs";
export { hiddenPortalClipSources, portalImageVariant, resolveMapSceneWithLayout } from "./map/resolve.mjs";
