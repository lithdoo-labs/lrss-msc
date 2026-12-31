import assert from 'node:assert/strict';
import {buildArrivalMovementState} from '../../../src/simulation/map/portal.mjs';
import {createMapHost} from '../systems/boss-map/runtime.mjs';
import {entrance, prepareTravel} from '../systems/boss-map/travel.mjs';

const up = {button: 'up', action: 'down'};

// Replay inputs through the same map host and 20 ms steps used by both loadouts.
function controls(host, viewport) {
  function step(held = [], jumpPressed = false, ticks = 1) {
    return host.publish({viewport, ticks, held, jumpPressed}, () => {}).movement;
  }
  function until(done, keys, budget) {
    let m = host.state.movement;
    for (let i = 0; !done(m) && i < budget; i++) m = step(keys(m));
    assert.ok(done(m), `route timed out at (${m.worldX}, ${m.worldY}), floor ${m.contact?.footholdId}`);
    return m;
  }
  function jump(held = [], steer = () => []) {
    const launch = step(held, true);
    assert.equal(launch.grounded, false);
    return until(m => m.grounded, steer, 60);
  }
  return {step, until, jump};
}

// Isolate platform reachability from random knockback. The portal trips below
// run on the original encounters, including the ship's movement restrictions.
function terrain(field, settings, viewport, point, verify) {
  const arrival = buildArrivalMovementState(point, field.footholdCollisionPlan,
    {mapEnvironment: field.mapEnvironment, facing: 'right'});
  const host = createMapHost({...field, boss: null}, arrival);
  try {
    host.setMovementSettings(settings);
    const inputs = controls(host, viewport);
    inputs.until(m => m.grounded, () => [], 30);
    verify(inputs);
  } finally { host.close(); }
}

function checkTerrain(field, settings, viewport) {
  const at = (point, verify) => terrain(field, settings, viewport, point, verify);
  switch (field.mapId) {
    case '200090010':
      at({x: -2, y: 46}, ({step, until, jump}) => {
        assert.equal(step().contact.footholdId, 16);
        assert.equal(step(['down', 'south'], true).ignoredFootholdId, 16);
        assert.equal(until(m => m.grounded, () => [], 60).contact.footholdId, 18);
        assert.equal(step(['down', 'south'], true).contact.footholdId, 18);
        // The upper deck is 120 px above the floor, beyond even a 123% jump.
        assert.equal(jump().contact.footholdId, 18);
      });
      break;
    case '280030000':
      at(field.portals[0], ({until, jump}) => {
        until(m => m.worldX >= -125 && m.grounded, () => ['right'], 160);
        const landing = jump(['right'], m => m.worldX < -35 ? ['right'] : []);
        assert.equal(landing.contact.footholdId, 167);
      });
      break;
    case '220080001':
      at({x: 118, y: -386}, ({jump}) => {
        assert.equal(jump().contact.footholdId, 14);
        // Brake in the air to avoid overshooting the upper ledge at full speed.
        const landing = jump(['left'], m => m.worldX > 80 ? ['left'] : m.velocityX < -10 ? ['right'] : []);
        assert.ok([12, 13].includes(landing.contact.footholdId));
        assert.equal(landing.worldY, -504);
      });
      break;
    case '230040420':
      at({x: 93, y: 168}, ({step, until}) => {
        const climbing = step(['up'], false, 7);
        assert.equal(climbing.mode, 'climb');
        assert.equal(entrance(field, climbing, up), null);
        const exit = until(m => m.grounded, () => ['up'], 60);
        assert.equal(exit.contact.footholdId, 20);
        assert.equal(entrance(field, exit, {...up, repeat: true}), null);
        assert.equal(entrance(field, exit, up).targetName, 'in04');
      });
      at({x: 93, y: 168}, ({step, until}) => {
        assert.equal(step(['up'], false, 7).mode, 'climb');
        const kick = step(['right', 'south'], true);
        assert.equal(kick.velocityX, settings.speed === 140 ? 227.5 : 162.5);
        assert.equal(kick.velocityY, settings.jump === 123 ? -164.795 : -126.5);
        assert.equal(until(m => m.grounded, () => [], 60).contact.footholdId, 30);
      });
      break;
    default: assert.fail('Missing movement route for ' + field.mapId);
  }
}

export async function checkMovementRoutes(content, market, settings, viewport, signal) {
  let current = market;
  async function travel(portal) {
    const {field, host} = current;
    const {movement, incoming, skills} = host.state;
    current = await prepareTravel(content, field, portal, movement.facing, signal, incoming, settings, skills);
    host.close();
    assert.equal(current.field.mapId, portal.targetMap);
    const {step, until} = controls(current.host, viewport);
    assert.equal(current.field.locomotionActions.stand, settings.loadout === 'dragon-knight' ? 'stand2' : 'stand1');
    step([], false, 8);
    const launch = step([], true);
    assert.equal(launch.velocityY, settings.jump === 123 ? -642.65 : -515, 'jump in ' + current.field.mapId);
    return until(m => m.grounded, () => [], 60);
  }
  try {
    for (const gate of market.field.portals) {
      const {step, until} = controls(current.host, viewport);
      until(m => m.worldX >= gate.x - 12, () => ['right'], 130);
      const entry = entrance(current.field, step([], false, 8), up);
      assert.equal(entry?.name, gate.name);
      const landed = await travel(entry);
      const exit = entrance(current.field, landed, up);
      assert.equal(exit?.name, gate.targetName);
      checkTerrain(current.field, settings, viewport);
      const back = await travel(exit);
      assert.equal(entrance(current.field, back, up)?.name, gate.name);
    }
  } finally { current.host.close(); }
}
