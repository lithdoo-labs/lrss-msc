import { hasOrdinaryCombat } from "../../combat/mob/mob-skill-content.mjs";
/** Pure business -> Mob subtree projection. Rank decisions belong to DR-05. */
import {mobAppearance} from '../appearance-definitions.mjs';
import {mobLabelAttrs} from '../../combat/mob/mob-display.mjs';
import { FIELD_INPUT_LIMITS } from "../../../../../../src/presentation/components/ms-field/src/limits.mjs";
import { validateWorldItemTree } from "../../../../../../src/presentation/components/ms-field/src/validate.mjs";
import { validateMobData, validateMobAttrs } from "../../../../../../src/presentation/components/ms-mob/src/validate.mjs";
import { freezeDeep, id, number, record, requireMob } from "../../combat/mob/mob-contract.mjs";
import { copyMapRuntimeSnapshot, validateMapRuntime, mobActionFrame, mobPosition, mobFacing, activeMobs, mobOpacity } from "../../map/map-runtime-state.mjs";
import { validateMapSimulationPlan } from "../../map/map-simulation-plan.mjs";
import { applySceneEpochToRenderRoot } from "./portal-scene-epoch.mjs";
import { crossMapBodyRoot } from "../combat/skill-presentation.mjs";

/** Preserve numeric precision while expanding exponent notation for field attrs. */
export function mobDecimalAttr(value) {
  requireMob(Number.isFinite(value), "nonfinite projection attribute");
  if (Object.is(value, -0)) return "0";
  const text = String(value);
  if (!/[eE]/u.test(text)) return text;
  const [coefficient, power] = text.toLowerCase().split("e");
  const sign = coefficient.startsWith("-") ? "-" : "";
  const [whole, fraction = ""] = coefficient.replace("-", "").split(".");
  const digits = whole + fraction, point = whole.length + Number(power);
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  if (point >= digits.length) return sign + digits + "0".repeat(point - digits.length);
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

function validateBindings(snapshot, bindings, ranks, sceneEpoch) {
  const ids = activeMobs(snapshot).map((mob) => mob.instanceId);
  record(bindings, ids); record(ranks, ids);
  const keys = new Set(), actors = new Set(), seenRanks = new Set();
  for (const instanceId of ids) {
    const binding = bindings[instanceId];
    record(binding, ["hostKey", "bodyKey", "sceneEpoch", "actorVisualId"]);
    for (const key of [binding.hostKey, binding.bodyKey]) {
      id(key); requireMob(!keys.has(key), "duplicate visual key"); keys.add(key);
    }
    id(binding.actorVisualId); requireMob(!actors.has(binding.actorVisualId), "duplicate actor visual identity"); actors.add(binding.actorVisualId);
    requireMob(binding.sceneEpoch === sceneEpoch, "binding belongs to another scene");
    const rank = number(ranks[instanceId], 1, FIELD_INPUT_LIMITS.stackRankMax, true);
    requireMob(!seenRanks.has(rank), "duplicate Mob stack rank"); seenRanks.add(rank);
  }
}

/** Input snapshot may be from current simulation or a validated cache restoration. */
export function buildMobProjection({ plan: inputPlan, snapshot: inputSnapshot, runtime, sceneEpoch, bindings, ranks, mobSpeech }) {
  const plan = validateMapSimulationPlan(inputPlan);
  const snapshot = runtime ? validateMapRuntime(runtime) : copyMapRuntimeSnapshot(plan, inputSnapshot);
  requireMob(!runtime || runtime.plan.compatibilityStamp === plan.compatibilityStamp, 'foreign live projection plan');
  requireMob(!runtime || !hasOrdinaryCombat(plan) || runtime.combatContext?.sceneEpoch === sceneEpoch, 'foreign live projection scene');
  number(sceneEpoch, 0, Number.MAX_SAFE_INTEGER, true); validateBindings(snapshot, bindings, ranks, sceneEpoch);
  const templates = new Map(plan.templates.map((t) => [t.templateId, t]));
  const ownedBindings = freezeDeep(structuredClone(bindings));
  const nodes = activeMobs(snapshot).map(mob => {
    const template = templates.get(mob.templateId);
    const binding = ownedBindings[mob.instanceId], presentation = Object.freeze({ sceneEpoch, bodyKey: binding.bodyKey });
    const position = mobPosition(plan, mob), timing = mobActionFrame(plan, mob);
    const facing = mobFacing(plan, mob);
    const body = { key: binding.bodyKey, tag: "ms-mob",
      attrs: { action: mob.action, facing, "frame-index": String(timing.frameIndex), "elapsed-ms": mobDecimalAttr(timing.elapsedMs), opacity: String(mobOpacity(plan, mob, timing)), ...mobLabelAttrs(template,mob,plan,snapshot.simulationTimeMs,sceneEpoch,mobSpeech) },
      data: { presentation, mirroring: template.mirroring, actions: mobAppearance(template).actions,
        ...(template.skillBindings?.length ? {skillTemplate:template.templateId} : {}),
        ...(hasOrdinaryCombat(plan) ? { auxiliaryResources: template.auxiliaryResources } : {}) }, children: [] };
    validateMobData(body.data); validateMobAttrs(body.attrs, body.data);
    const node = freezeDeep({ key: binding.hostKey, tag: "ms-world-item",
      attrs: { "world-x": mobDecimalAttr(position.worldX), "world-y": mobDecimalAttr(position.worldY),
        "stack-rank": String(ranks[mob.instanceId]), visible: "true" },
      data: { actorVisualId: binding.actorVisualId, anchor: "origin", presentation }, children: [body] });
    const validated = validateWorldItemTree(node);
    requireMob(validated.ok, `invalid Mob projection: ${validated.detail ?? ""}`);
    return node;
  });
  return freezeDeep({ sceneEpoch, bindings: ownedBindings, nodes });
}

/** Only fresh static/player source trees enter the generic epoch transform. */
export function prepareMobSceneBase(root, { sceneEpoch, livePlayerBodyKey }) {
  number(sceneEpoch, 0, Number.MAX_SAFE_INTEGER, true); id(livePlayerBodyKey);
  function assertBase(node) {
    requireMob(node?.tag !== "ms-mob", "base scene must not contain retired Mob subtrees");
    for (const child of node.children ?? []) assertBase(child);
  }
  assertBase(root);
  const base = crossMapBodyRoot(applySceneEpochToRenderRoot(root, sceneEpoch), livePlayerBodyKey, sceneEpoch);
  const children = base.children.map((node) => {
    if (node.key !== "player:adventure") return node;
    const body = node.children[0]; requireMob(body, "player base body missing");
    // The existing player helper returns early when its body key is retained.
    // Bind both sides to the target epoch even in that case.
    const presentation = { sceneEpoch, bodyKey: body.key };
    return { ...node, data: { ...node.data, presentation }, children: [{ ...body, data: { ...body.data, presentation } }] };
  });
  // Do not freeze or alter any caller-owned source tree descendants.
  return freezeDeep(structuredClone({ ...base, children }));
}
