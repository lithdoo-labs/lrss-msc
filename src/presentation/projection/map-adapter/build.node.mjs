/**
 * M2 map content closure + pure Adapter/Projection pipeline.
 *
 * FSDB → MapFacts → ResolvedMapScene → OrderedDrawable[] → PaintUnitPlan[] → RenderNode candidate
 *
 * Offline composition. Browser code imports the pure content or projection modules directly.
 */
import { planPaintUnits } from "./batch-planner.mjs";
import { withReactors } from "./reactor.mjs";
import { readMapFacts } from "../../../content/node.mjs";
import { orderDrawables, assertStrictlyIncreasingOrder } from "../../../content/map/order.mjs";
import { projectRenderTree } from "./project.mjs";
import { resolveMapScene } from "./resolve.mjs";
import { validateContentClosure } from "../../../content/index.mjs";

export {
  readMapFacts,
  resolveMapScene,
  orderDrawables,
  planPaintUnits,
  projectRenderTree,
  validateContentClosure,
  assertStrictlyIncreasingOrder,
};

export {
  tileSortKey,
  objSortKey,
  avatarSortKey,
  backSortKey,
  portalVisualSortKey,
  compareDrawOrder,
  DEPTH_BASE,
} from "../../../content/map/depth.mjs";

export {
  SOURCE_PRESENT,
  SOURCE_EMPTY,
  SOURCE_ABSENT,
  RESOURCE_MISSING,
  NO_VISUAL_PORTAL,
  VISUAL_PORTAL,
  UNSUPPORTED,
  portalVisualName,
} from "../../../content/index.mjs";

export { projectionHash, contentVersionOf } from "../../../content/node.mjs";
export { canonicalJson } from "../../../content/index.mjs";
export { DEFAULT_BUDGET } from "./batch-planner.mjs";

/**
 * End-to-end offline projection for one mapId.
 */
export async function buildMapProjection({
  mapId,
  fsdbRoot,
  gameRoot,
  budget,
  cameraX = 0,
  cameraY = 0,
  viewport,
  worldInsertionKeys,
  portalLayers,
  reactors,
} = {}) {
  const facts = await readMapFacts({ mapId, fsdbRoot, gameRoot });
  const scene = withReactors(resolveMapScene(facts, { portalLayers }), reactors);
  const ordered = orderDrawables(scene);
  assertStrictlyIncreasingOrder(ordered);
  const paintUnits = planPaintUnits(ordered, scene, budget, { worldInsertionKeys });
  const projection = projectRenderTree(scene, paintUnits, { cameraX, cameraY, viewport });
  const closure = validateContentClosure(scene);
  return Object.freeze({
    facts,
    scene,
    ordered,
    paintUnits,
    projection,
    closure,
  });
}
