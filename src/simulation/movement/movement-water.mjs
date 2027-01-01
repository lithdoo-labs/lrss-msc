/**
 * Airborne swim velocity, plus foothold attach/detach on a swim map.
 *
 * CMS079: 0x9BCDC2 keeps the ground step while a foothold is installed.
 * 0x9BE3BA runs only after that foothold is cleared. swimSpeedDec scales the
 * ground walk; it is not the water drag.
 * OPENMS-REFERENCE (reimplemented, not copied): buoyant velocity while airborne.
 * These maps have no fs, so the drag scale is 1 and the brake step is
 * floatDrag1 / 100 per second.
 * - No vertical key: vy is pushed toward +swimSpeed by swimForce / 100.
 * - Up: approach -0.3 * swimSpeed. Down: approach +1.5 * swimSpeed.
 *   Above the target the step is swimForce / 100; below it, half of that.
 *   The ±swimSpeed brake runs first, so a down-held speed above the cap is
 *   pulled back on the next tick and does not stay at 1.5 * swimSpeed.
 * - Horizontal: brake outside ±swimSpeed, accelerate with the key while held,
 *   and drag toward 0 when released.
 * - A jump writes vy = -(swimSpeed * 5), including the press that leaves a
 *   foothold, then this same tick integrates. Holding it repeats that impulse
 *   every 300ms while airborne. Landing while it is still held jumps again.
 * - Position uses the average of the pre- and post-integration velocities.
 * - Downward crossings install the highest crossed walkable segment.
 * - Avatar projection maps locomotion swim → fly. Grounded down with no
 *   horizontal key is prone, the same as land. Airborne down changes swim speed.
 * - After the step, X is clamped to the physical rectangle and horizontal
 *   speed is cleared at a side. Y stops only above the top. The bottom is
 *   not a floor. Spawn and arrival clamp Y into the rectangle once.
 */
import {
  HELD_BUOYANT_JUMP_MS,
  dropVerticalSpeed,
  integrateFoothold,
  jumpHorizontal,
  physicalBoundsFromFootholds,
  settleGroundTravel,
  sweepAirMotion,
} from "./movement-dynamics.mjs";
import { resolveSimulationTiming } from "../timing/simulation-timing.mjs";
import {
  findDropTarget,
  heldFootholdSupport,
  spacePlatformOf,
} from "./movement-sim.mjs";

export { physicalBoundsFromFootholds };

export const WATER_JUMP_SPEED_MULTIPLIER = 5;

function q(value) {
  return Math.round(value * 1000) / 1000;
}

function clipSwimBody(worldX, worldY, velocityX, velocityY, bounds, clampBottom) {
  if (!bounds) {
    return { worldX, worldY, velocityX, velocityY };
  }
  let x = worldX;
  let y = worldY;
  let vx = velocityX;
  let vy = velocityY;
  if (x < bounds.left) {
    x = bounds.left;
    vx = 0;
  } else if (x > bounds.right) {
    x = bounds.right;
    vx = 0;
  }
  if (y < bounds.top) {
    y = bounds.top;
    vy = 0;
  } else if (clampBottom && y > bounds.bottom) {
    y = bounds.bottom;
    vy = 0;
  }
  return {
    worldX: q(x),
    worldY: q(y),
    velocityX: q(vx),
    velocityY: q(vy),
  };
}

function horizontalDirection(intent) {
  const left = intent.left ? 1 : 0;
  const right = intent.right ? 1 : 0;
  return right - left;
}

function verticalDirection(intent) {
  const up = intent.up ? 1 : 0;
  const down = intent.down ? 1 : 0;
  return down - up;
}

function recoverPastLimit(speed, limit, step) {
  if (speed > limit) return Math.max(limit, speed - step);
  if (speed < -limit) return Math.min(-limit, speed + step);
  return speed;
}

function moveToward(speed, target, step) {
  if (speed > target) return Math.max(target, speed - step);
  return Math.min(target, speed + step);
}

function accelerateTowardLimit(speed, acceleration, limit, dt) {
  if (limit < 0) return speed;
  const delta = acceleration * dt;
  if (acceleration > 0 && speed < limit) return Math.min(limit, speed + delta);
  if (acceleration <= 0 && speed > -limit) return Math.max(-limit, speed + delta);
  return speed;
}

export function integrateSwim(velocityX, velocityY, horizontal, vertical, config, dt, activeScale = 1) {
  const limit = config.swimSpeed;
  const force = config.swimForce / 100;
  const brake = (config.floatDrag1 / 100) * dt;
  let vx = recoverPastLimit(velocityX, horizontal ? limit * activeScale : limit, brake);
  if (horizontal === 0) vx = moveToward(vx, 0, brake);
  else vx = accelerateTowardLimit(vx, horizontal * force * activeScale, limit * activeScale, dt);

  let vy = recoverPastLimit(velocityY, limit, brake);
  if (vertical === 0) {
    vy = accelerateTowardLimit(vy, force, limit, dt);
    return { velocityX: vx, velocityY: vy };
  }
  const target = (vertical < 0 ? -limit * 0.3 : limit * 1.5) * activeScale;
  const rate = force * activeScale * (vy < target ? 0.5 : 1);
  vy = moveToward(vy, target, rate * dt);
  return { velocityX: vx, velocityY: vy };
}

function nextFacing(current, intent) {
  if (intent.facing === "left" || intent.facing === "right") return intent.facing;
  return current;
}

/**
 * @param {object} [params]
 */
export function createWaterMovementState({
  worldX,
  worldY,
  facing = "right",
  layer = 0,
  platform = 0,
} = {}) {
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) {
    throw new TypeError("worldX and worldY are required");
  }
  return Object.freeze({
    medium: "water",
    worldX: q(worldX),
    worldY: q(worldY),
    velocityX: 0,
    velocityY: 0,
    facing,
    mode: "swim",
    grounded: false,
    contact: null,
    tickIndex: 0,
    simulationTimeMs: 0,
    layer,
    platform,
    locomotion: "swim",
    ropeContact: null,
    jumpRepeatMs: 0,
    ignoredFootholdId: null,
  });
}

/**
 * @param {object} state prior movement state
 * @param {object} intent
 * @param {object} movementConfig validated FSDB physics constants
 * @param {{ jumpPressed?: boolean }} [edges]
 * @param {ReturnType<typeof resolveSimulationTiming>} [timing]
 */
export function stepWaterMovement(state, intent, movementConfig, edges = {}, timing) {
  const swimSpeed = movementConfig.swimSpeed;
  const swimForce = movementConfig.swimForce;
  const floatDrag1 = movementConfig.floatDrag1;
  for (const value of [swimSpeed, swimForce, floatDrag1]) {
    if (!Number.isFinite(value) || value <= 0) throw new TypeError("movementConfig swim fields are invalid");
  }
  const { fixedStepMs, fixedStepSeconds: dt } = resolveSimulationTiming(timing);
  const facing = nextFacing(state.facing, intent);
  let velocityX = state.velocityX;
  let velocityY = state.velocityY;
  let jumpRepeatMs = Math.max(0, (state.jumpRepeatMs ?? 0) - fixedStepMs);
  const jumpHeld = intent.jump === true;
  const repeatArmed = edges.jumpPressed === true || (state.jumpRepeatMs ?? 0) > 0;
  if (!jumpHeld) jumpRepeatMs = 0;
  else if (edges.jumpPressed === true || (repeatArmed && jumpRepeatMs === 0)) {
    velocityY = -swimSpeed * WATER_JUMP_SPEED_MULTIPLIER;
    jumpRepeatMs = HELD_BUOYANT_JUMP_MS;
  }
  const previousX = velocityX;
  const previousY = velocityY;
  const integrated = integrateSwim(
    velocityX,
    velocityY,
    horizontalDirection(intent),
    verticalDirection(intent),
    { swimSpeed, swimForce, floatDrag1 },
    dt,
    edges.activeMotionScale,
  );
  velocityX = integrated.velocityX;
  velocityY = integrated.velocityY;

  return Object.freeze({
    medium: "water",
    worldX: q(state.worldX + (previousX + velocityX) * dt * 0.5),
    worldY: q(state.worldY + (previousY + velocityY) * dt * 0.5),
    velocityX: q(velocityX),
    velocityY: q(velocityY),
    facing,
    mode: "swim",
    grounded: false,
    contact: null,
    tickIndex: state.tickIndex + 1,
    simulationTimeMs: state.simulationTimeMs + fixedStepMs,
    layer: state.layer,
    platform: state.platform,
    locomotion: "swim",
    ropeContact: null,
    jumpRepeatMs,
    ignoredFootholdId: state.ignoredFootholdId ?? null,
  });
}

function contactOf(support) {
  return Object.freeze({
    layer: support.layer,
    platform: support.platform,
    footholdId: support.footholdId,
  });
}

function freezeSwimStep(state, fixedStepMs, fields) {
  return Object.freeze({
    medium: "water",
    worldX: q(fields.worldX),
    worldY: q(fields.worldY),
    velocityX: q(fields.velocityX),
    velocityY: q(fields.velocityY),
    facing: fields.facing,
    mode: fields.mode,
    grounded: fields.grounded,
    contact: fields.contact,
    tickIndex: state.tickIndex + 1,
    simulationTimeMs: state.simulationTimeMs + fixedStepMs,
    layer: fields.contact?.layer ?? state.layer,
    platform: fields.contact?.platform ?? state.platform,
    locomotion: fields.locomotion,
    ropeContact: null,
    jumpRepeatMs: fields.jumpRepeatMs,
    ignoredFootholdId: fields.ignoredFootholdId ?? null,
  });
}

/**
 * Swim-map step. Ground contact uses the land walk, scaled by swimSpeedDec.
 * Leaving the segment, or jumping, continues with the airborne swim equation
 * and can land again on a lower walkable segment.
 *
 * @param {object} state
 * @param {object} intent
 * @param {object} footholdCollisionPlan
 * @param {object} movementConfig
 * @param {{ jumpPressed?: boolean }} [edges]
 * @param {ReturnType<typeof resolveSimulationTiming>} [timing]
 */
export function stepSwimMapMovement(state, intent, footholdCollisionPlan, movementConfig, edges = {}, timing) {
  const segments = footholdCollisionPlan?.segments;
  if (!Array.isArray(segments)) throw new TypeError("footholdCollisionPlan.segments is required");
  const walkSpeed = movementConfig.walkSpeed * movementConfig.swimSpeedDec;
  if (!Number.isFinite(walkSpeed) || walkSpeed <= 0) {
    throw new TypeError("movementConfig ground fields are invalid");
  }
  const clock = resolveSimulationTiming(timing);
  const { fixedStepMs, fixedStepSeconds: dt } = clock;
  const bounds = physicalBoundsFromFootholds(segments);
  const spacePlatform = state.spacePlatform ?? spacePlatformOf(segments);
  const facing = nextFacing(state.facing, intent);
  const dir = horizontalDirection(intent);
  let worldX = state.worldX;
  let worldY = state.worldY;
  let velocityX = state.velocityX;
  let velocityY = state.velocityY;
  let grounded = state.grounded === true && state.contact !== null;
  let contact = grounded ? state.contact : null;
  let horizontalIntegrated = false;
  let ignoredFootholdId = state.ignoredFootholdId ?? null;
  let leaveForJump = false;
  let prone = false;

  if (grounded) {
    const support = heldFootholdSupport(segments, contact, worldX);
    if (support === null) {
      grounded = false;
      contact = null;
      velocityY = Math.max(velocityY, 0);
    } else {
      worldY = support.surfaceY;
      contact = contactOf(support);
      const dropBlocked = (Number(edges.fieldLimit) & 0x20000) !== 0
        || support.segment.forbidFallDown === true;
      const dropTarget = edges.dropPressed === true && !dropBlocked
        ? findDropTarget(worldX, worldY, segments, contact.footholdId)
        : null;
      if (dropTarget) {
        ignoredFootholdId = contact.footholdId;
        worldY = Math.floor(worldY - 1);
        velocityX = 0;
        velocityY = dropVerticalSpeed(movementConfig.jumpSpeed);
        grounded = false;
        contact = null;
      } else if ((edges.jumpPressed === true || edges.jumpHeld === true) && !intent.down) {
        velocityX = jumpHorizontal(velocityX, dir, walkSpeed);
        grounded = false;
        contact = null;
        ignoredFootholdId = null;
        leaveForJump = true;
      } else if (intent.down && dir === 0) {
        velocityX = 0;
        velocityY = 0;
        prone = true;
      } else {
        const moved = integrateFoothold(
          worldX,
          worldY,
          velocityX,
          velocityY,
          support.segment,
          dir,
          movementConfig,
          dt,
          true,
          edges.activeMotionScale,
        );
        const settled = settleGroundTravel(moved, support.segment, segments, dt, bounds);
        worldX = settled.worldX;
        worldY = settled.worldY;
        velocityX = settled.velocityX;
        velocityY = settled.velocityY;
        horizontalIntegrated = true;
        if (!settled.on) {
          const swept = sweepAirMotion({
            x0: settled.entryX,
            y0: settled.entryY,
            x1: worldX,
            y1: worldY,
            velocityX0: velocityX,
            velocityY0: velocityY,
            velocityX1: velocityX,
            velocityY1: velocityY,
            remainingMs: settled.remainingMs ?? 0,
            segments,
            contactPlatform: support.platform,
            spacePlatform,
            ignoredFootholdId,
            horizontalInput: dir,
            bounds,
            secondary: true,
          });
          worldX = swept.worldX;
          worldY = swept.worldY;
          velocityX = swept.velocityX;
          velocityY = swept.velocityY;
          if (swept.grounded && swept.segment) {
            grounded = true;
            contact = contactOf({
              layer: swept.segment.layer,
              platform: swept.segment.platform,
              footholdId: swept.segment.id,
            });
            ignoredFootholdId = null;
          } else {
            grounded = false;
            contact = null;
          }
        } else {
          contact = contactOf({
            layer: settled.segment.layer,
            platform: settled.segment.platform,
            footholdId: settled.segment.id,
          });
        }
      }
    }
  }

  if (grounded) {
    const mode = prone ? "prone" : (dir !== 0 ? "walk" : "stand");
    const clipped = clipSwimBody(
      worldX,
      worldY,
      prone ? 0 : velocityX,
      prone ? 0 : velocityY,
      bounds,
      false,
    );
    return freezeSwimStep(state, fixedStepMs, {
      worldX: clipped.worldX,
      worldY: clipped.worldY,
      velocityX: clipped.velocityX,
      velocityY: clipped.velocityY,
      facing,
      mode,
      grounded: true,
      contact,
      locomotion: mode,
      jumpRepeatMs: 0,
      ignoredFootholdId: null,
    });
  }

  const swimOriginX = worldX;
  const swimOriginY = worldY;
  const swimOriginVx = velocityX;
  const swimOriginVy = velocityY;
  const swam = stepWaterMovement(
    {
      ...state,
      worldX,
      worldY,
      velocityX,
      velocityY,
      facing,
      grounded: false,
      contact: null,
      mode: "swim",
      locomotion: "swim",
      jumpRepeatMs: leaveForJump ? 0 : (state.jumpRepeatMs ?? 0),
      ignoredFootholdId,
      medium: "water",
    },
    intent,
    movementConfig,
    leaveForJump ? { ...edges, jumpPressed: true } : edges,
    clock,
  );
  const resolvedX = horizontalIntegrated ? swimOriginX : swam.worldX;
  const resolvedY = swam.worldY;
  const swept = sweepAirMotion({
    x0: swimOriginX,
    y0: swimOriginY,
    x1: resolvedX,
    y1: resolvedY,
    velocityX0: swimOriginVx,
    velocityY0: swimOriginVy,
    velocityX1: swam.velocityX,
    velocityY1: swam.velocityY,
    remainingMs: fixedStepMs,
    segments,
    contactPlatform: contact?.platform ?? state.platform,
    spacePlatform,
    ignoredFootholdId,
    horizontalInput: dir,
    bounds,
    secondary: false,
  });
  const clippedMove = clipSwimBody(swept.worldX, swept.worldY, swept.velocityX, swept.velocityY, bounds, false);
  if (swept.grounded && swept.segment) {
    const landedProne = intent.down === true && dir === 0;
    const mode = landedProne ? "prone" : (dir !== 0 ? "walk" : "stand");
    const clippedLand = clipSwimBody(
      clippedMove.worldX,
      swept.worldY,
      landedProne ? 0 : clippedMove.velocityX,
      landedProne ? 0 : clippedMove.velocityY,
      bounds,
      false,
    );
    return freezeSwimStep(state, fixedStepMs, {
      worldX: clippedLand.worldX,
      worldY: clippedLand.worldY,
      velocityX: clippedLand.velocityX,
      velocityY: clippedLand.velocityY,
      facing: swam.facing,
      mode,
      grounded: true,
      contact: contactOf({
        layer: swept.segment.layer,
        platform: swept.segment.platform,
        footholdId: swept.segment.id,
      }),
      locomotion: mode,
      jumpRepeatMs: 0,
      ignoredFootholdId: null,
    });
  }
  if (
    clippedMove.worldX === swam.worldX
    && clippedMove.worldY === swam.worldY
    && clippedMove.velocityX === swam.velocityX
    && clippedMove.velocityY === swam.velocityY
    && !horizontalIntegrated
  ) {
    return swam;
  }
  return Object.freeze({
    ...swam,
    worldX: clippedMove.worldX,
    worldY: clippedMove.worldY,
    velocityX: clippedMove.velocityX,
    velocityY: clippedMove.velocityY,
  });
}
