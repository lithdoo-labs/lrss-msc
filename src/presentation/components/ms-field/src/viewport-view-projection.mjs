import {decimalAttr} from './render-attribute.mjs';
/**
 * Viewport-bounded relayout for Back and reference Obj flow=2/3.
 * Camera counter-position and local Canvas geometry change; Content identity stays put.
 */
import { backViewAttrsForCamera, SUPPORTED_BACK_LAYOUT_TYPES } from "../../../projection/map-adapter/back-layout.mjs";
import { layoutObjFlowView, SUPPORTED_OBJ_FLOW_VALUES } from "../../../projection/map-adapter/obj-flow.mjs";
import { assertViewportRelayoutEnvelope } from "../../../projection/map-adapter/viewport-envelope.mjs";


function flowDependsOnViewport(layout) {
  if (!layout || typeof layout !== "object") return false;
  return layout.pinToViewportX === true || layout.pinToViewportY === true;
}

// Even an untiled Back uses the live viewport centre for parallax. Only
// repeated axes resize the surface. Keep the compiled registration and tile
// period (derived from the first source frame, possibly scaled) intact.
function resizeBackLayout(layout, viewport) {
  const viewportWidth = Math.ceil(viewport.width);
  const viewportHeight = Math.ceil(viewport.height);
  if (layout.viewportWidth === viewportWidth && layout.viewportHeight === viewportHeight) return layout;
  return Object.freeze({
    ...layout,
    viewportWidth,
    viewportHeight,
    canvasWidth: layout.tileHorizontal ? viewportWidth : layout.canvasWidth,
    canvasHeight: layout.tileVertical ? viewportHeight : layout.canvasHeight,
  });
}

function shallowLayoutChanged(before, after) {
  if (before === after) return false;
  if (!before || !after) return before !== after;
  return before.canvasWidth !== after.canvasWidth
    || before.canvasHeight !== after.canvasHeight
    || before.viewportWidth !== after.viewportWidth
    || before.viewportHeight !== after.viewportHeight
    || before.tileOriginX !== after.tileOriginX
    || before.tileOriginY !== after.tileOriginY
    || before.tileStepX !== after.tileStepX
    || before.tileStepY !== after.tileStepY;
}

/**
 * @param {ReadonlyArray<object>} children
 * @param {{ width: number, height: number }} viewport
 * @param {{ cameraX: number, cameraY: number }} camera
 * @returns {ReadonlyArray<{key: string, attrs?: { set: object }, data?: { set: object }}>}
 */
export function projectViewportRelayoutUpdates(children, viewport, camera) {
  if (!Array.isArray(children)) throw new TypeError("children must be an array");
  const hasViewportTargets = children.some((child) => (
    (child?.tag === "ms-map-back"
      && child.data?.layout
      && SUPPORTED_BACK_LAYOUT_TYPES.has(Number(child.data?.source?.type)))
    || (child?.tag === "ms-map-object"
      && flowDependsOnViewport(child.data?.layout)
      && SUPPORTED_OBJ_FLOW_VALUES.has(Number(child.data?.source?.flow)))
  ));
  if (!hasViewportTargets) return Object.freeze([]);
  assertViewportRelayoutEnvelope(viewport);
  const nodes = [];
  for (const child of children) {
    if (child?.tag === "ms-map-back") {
      const layout = child.data?.layout;
      if (!layout) continue;
      const type = Number(child.data?.source?.type);
      if (!SUPPORTED_BACK_LAYOUT_TYPES.has(type)) continue;
      const nextLayout = resizeBackLayout(layout, viewport);
      const nextView = backViewAttrsForCamera(nextLayout, camera.cameraX, camera.cameraY);
      const attrs = {};
      const currentX = Number(child.attrs?.["view-x"]);
      const currentY = Number(child.attrs?.["view-y"]);
      if (nextView.viewX !== currentX) attrs["view-x"] = decimalAttr(nextView.viewX);
      if (nextView.viewY !== currentY) attrs["view-y"] = decimalAttr(nextView.viewY);
      const layoutChanged = nextLayout !== layout;
      if (!layoutChanged && Object.keys(attrs).length === 0) continue;
      const patch = { key: child.key };
      if (layoutChanged) patch.data = Object.freeze({ set: Object.freeze({ layout: nextLayout }) });
      if (Object.keys(attrs).length > 0) {
        patch.attrs = Object.freeze({ set: Object.freeze(attrs) });
      }
      nodes.push(Object.freeze(patch));
      continue;
    }
    if (child?.tag === "ms-map-object") {
      const flow = Number(child.data?.source?.flow);
      if (!SUPPORTED_OBJ_FLOW_VALUES.has(flow)) continue;
      const layout = child.data?.layout;
      if (!flowDependsOnViewport(layout)) continue;
      const frames = child.data?.frames;
      const first = Array.isArray(frames) ? frames[0] : null;
      const frameWidth = layout.frameWidth ?? first?.image?.pageWidth ?? 0;
      const frameHeight = layout.frameHeight ?? first?.image?.pageHeight ?? 0;
      const laidOut = layoutObjFlowView({
        bounds: { x: layout.worldLeft, y: layout.worldTop },
        placement: child.data.source,
        frameWidth,
        frameHeight,
        anchorOffsetX: layout.anchorOffsetX,
        anchorOffsetY: layout.anchorOffsetY,
        cameraX: camera.cameraX,
        cameraY: camera.cameraY,
        viewport,
      });
      const attrs = {};
      const currentX = Number(child.attrs?.["world-x"]);
      const currentY = Number(child.attrs?.["world-y"]);
      if (laidOut.worldX !== currentX) attrs["world-x"] = decimalAttr(laidOut.worldX);
      if (laidOut.worldY !== currentY) attrs["world-y"] = decimalAttr(laidOut.worldY);
      const layoutChanged = shallowLayoutChanged(layout, laidOut.layout);
      if (!layoutChanged && Object.keys(attrs).length === 0) continue;
      const patch = { key: child.key };
      if (layoutChanged) patch.data = Object.freeze({ set: Object.freeze({ layout: laidOut.layout }) });
      if (Object.keys(attrs).length > 0) {
        patch.attrs = Object.freeze({ set: Object.freeze(attrs) });
      }
      nodes.push(Object.freeze(patch));
    }
  }
  return Object.freeze(nodes);
}
