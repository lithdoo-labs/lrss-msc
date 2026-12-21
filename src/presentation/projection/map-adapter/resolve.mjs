/** Compose the content resolver with the renderer's Back and Obj layout rules. */
import { resolveMapSceneWithLayout } from "../../../content/map/resolve.mjs";
import {
  backLayoutUnsupportedMessage,
  backPresentation,
} from "./back-layout.mjs";
import { objFlowUnsupportedMessage } from "./obj-flow.mjs";
import { OBJ_FLOW_POLICY, objRepeatBounds } from "./obj-flow-geometry.mjs";

export { portalImageVariant, hiddenPortalClipSources } from "../../../content/map/resolve.mjs";

const layout = Object.freeze({
  backLayoutUnsupportedMessage, backPresentation,
  objFlowUnsupportedMessage, OBJ_FLOW_POLICY, objRepeatBounds,
});

export function resolveMapScene(facts, options) {
  return resolveMapSceneWithLayout(facts, layout, options);
}
