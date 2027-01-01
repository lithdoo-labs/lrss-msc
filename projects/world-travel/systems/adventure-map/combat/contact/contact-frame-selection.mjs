import {activeForm} from '../../avatar/form-skills.mjs';
import { mapLookups } from "../../map/map-simulation-plan.mjs";
import { mobPlacement } from "../mob/mob-placement.mjs";
/** Uses the existing business presentation selectors, before advancing a tick. */
import { mobActionFrame, mobFacing } from "../../map/map-runtime-state.mjs";
import { presentationPhase } from "../../presentation/combat/skill-presentation.mjs";
import { freezeDeep, isDeeplyFrozen, oneOf, requireMob } from "../mob/mob-contract.mjs";

const contactFrames = new WeakMap();
export function selectMobContactFrame(plan, mob) {
  const template = mapLookups(plan).templates.get(mob.templateId);
  const placement = mobPlacement(plan,mob);
  requireMob(template && placement, "missing contact template/placement");
  const facing = mobFacing(plan, mob);
  if (mob.combat.life !== "alive") return freezeDeep({ eligible: false, facing, action: mob.action,
    frameIndex: null, sourceFrame: null, bodyRectStatus: "source-absent", mainRect: null, contactRects: [] });
  const { frameIndex } = mobActionFrame(plan, mob);
  const source = template.contact.actions[mob.action][frameIndex];
  const eligible = template.contact.eligible && mob.action !== 'regen';
  const cached = contactFrames.get(source)?.[facing];
  if (cached && cached.action === mob.action && cached.frameIndex === frameIndex && cached.eligible === eligible) return cached;
  const frame = freezeDeep({eligible, facing, action: mob.action, frameIndex, ...source});
  if (isDeeplyFrozen(source)) {
    const views = contactFrames.get(source) ?? {};
    views[facing] = frame;
    contactFrames.set(source, views);
  }
  return frame;
}

export function selectPlayerContactFrame(state, { facing, ...context }) {
  oneOf(facing, ["left", "right"]);
  const phase = presentationPhase(state, context);
  const plan = activeForm(context.plan,state.activeBody)?.contact ?? context.plan?.contact;
  requireMob(plan, "missing player contact plan");
  const frame = phase.bodyKind === "morph" ? plan.morph[phase.action]?.[phase.frameIndex] : {
    sourceFrame: null, bodyRectStatus: "product-fixed",
    mainRect: phase.action === "prone" ? plan.ordinary.prone : plan.ordinary.standing, contactRects: [],
  };
  requireMob(frame, "missing player contact frame");
  return freezeDeep({ bodyKind: phase.bodyKind, action: phase.action, frameIndex: phase.frameIndex,
    facing: phase.facing ?? facing, ...frame });
}
