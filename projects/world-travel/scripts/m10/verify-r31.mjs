import {readProduct} from './read-product.mjs';
/** Simulate R31 with directional input and jump/drop edges. Collision and
 * portal plans come from staging. This is a movement test, without combat. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeEntry } from '../test-hub/field-codec.mjs';
import { selectPortalTriggerCandidate } from '../../systems/adventure-map/portal/logic/portal-trigger.mjs';
import { buildArrivalMovementState } from '../../../../src/simulation/map/portal.mjs';
import {
  stepMovementForMap,
  createMovementStateForMap,
} from '../../../../src/simulation/movement/movement-step.mjs';

const rows = (
  await readFile(new URL('../../design/references/M10-PLAYTEST-ROUTES.csv', import.meta.url), 'utf8')
)
  .split(/\r?\n/u)
  .filter((r) => r.startsWith('M10.3,R31,'))
  .map((r) => r.split(','));
const ids = new Set(['910000000', ...rows.map((r) => r[3])]);
const payload = await readProduct(process.argv[2]);
const maps = new Map(
  payload.content
    .filter((e) => e.namespace === 'struct.AdventureFieldPlan' && ids.has(e.key.slice(3)))
    .map((e) => [e.key.slice(3), decodeEntry(e)]),
);
assert.equal(rows.length, 54);
assert.equal(maps.size, 27);

let field = maps.get('910000000'),
  ticks = 0;
let state = createMovementStateForMap({
  ...field.fieldState.player,
  segments: field.footholdCollisionPlan.segments,
  mapEnvironment: field.mapEnvironment,
});
function step(intent = {}, edges = {}) {
  ticks++;
  state = stepMovementForMap(
    state,
    intent,
    field.footholdCollisionPlan,
    field.ropeCollisionPlan,
    field.movementConfig,
    field.mapEnvironment,
    {
      ...edges,
      portalEntries: field.portalLogicalIndex.entries,
      fieldLimit: field.mapEnvironment.fieldLimit,
    },
  );
}
function rest() {
  for (let i = 0; i < 250; i++) {
    step();
    if (state.grounded && !state.velocityX) return;
  }
  throw Error('not at rest');
}
function walk(x) {
  for (let i = 0; i < 2400; i++) {
    const d = x - state.worldX;
    if (Math.abs(d) < 3 && state.grounded) {
      rest();
      return;
    }
    step({ left: d < 0, right: d > 0 });
  }
  throw Error('walk ' + x);
}
function jump(direction = 0) {
  const intent = { left: direction < 0, right: direction > 0 };
  step(intent, { jumpPressed: true });
  for (let i = 0; i < 100 && !state.grounded; i++) step();
  rest();
}
function down() {
  step({ down: true }, { dropPressed: true });
  rest();
}
function climb(x) {
  walk(x);
  grab();
}
function grab(left = false) {
  step({ up: true, left }, { jumpPressed: true });
  let attached = false;
  for (let i = 0; i < 400; i++) {
    step({ up: true });
    if (state.mode === 'climb') attached = true;
    if (state.grounded) break;
  }
  assert.ok(attached, 'failed to catch ladder');
  rest();
}
function use(name) {
  const p = selectPortalTriggerCandidate(field.portalLogicalIndex, state, true);
  assert.ok(p?.enabled && p.name === name, 'expected ' + name + ' got ' + p?.name);
  field = maps.get(String(p.targetMap));
  const dest = field.portalLogicalIndex.entries.find((q) => q.name === p.targetName);
  state = buildArrivalMovementState(dest, field.footholdCollisionPlan, {
    mapEnvironment: field.mapEnvironment,
  });
  rest();
  return dest.name;
}
const position = () => [state.worldX, state.worldY, state.mode];
// Flat crossings only need the final walk to the source gate. On stacked
// platforms, walk to the takeoff point before jumping or catching a ladder.
function approach(n) {
  switch (n) {
    case 1:
      walk(-96);
      down();
      break;
    case 2:
      walk(-50);
      break;
    case 26:
      walk(132);
      jump();
      jump();
      break;
    case 27:
      walk(60);
      break;
    case 30:
      walk(-170);
      walk(480);
      down();
      break;
    case 33:
      climb(-116);
      walk(-145);
      jump();
      jump(-1);
      walk(-232);
      jump();
      jump();
      walk(-217);
      jump(1);
      break;
    case 37:
      walk(-360);
      break;
    // Engine room return, from the lower belt to the top-left exit.
    case 43:
      walk(-375);
      jump();
      jump();
      jump(-1);
      walk(-539);
      climb(-556);
      climb(-603);
      walk(-497);
      jump();
      climb(-497);
      break;
    case 46:
      walk(-149);
      jump();
      break;
    case 47:
      walk(-45);
      break;
    // Jump left from the right platform to catch the high ladder.
    case 50:
      climb(-424);
      walk(270);
      jump();
      climb(284);
      walk(202);
      grab(true);
      break;
    case 53:
      walk(56);
      jump();
      jump();
      jump();
      walk(86);
      jump(1);
      walk(140);
      use('h000');
      break;
    case 54:
      walk(-148);
      for (let i = 0; i < 8; i++) jump();
      break;
  }
}
walk(1025);
assert.equal(use('in04'), 'market00');
for (const [i, r] of rows.entries()) {
  const n = Number(r[2]);
  try {
    assert.equal(n, i + 1);
    assert.equal(field.mapId, r[3]);
    approach(n);
    walk(Number(r[7]));
    assert.equal(use(r[5]), r[11]);
    assert.equal(field.mapId, r[9]);
  } catch (error) {
    console.error('R31', n, field.mapId, position(), error.message);
    throw error;
  }
}
assert.equal(field.mapId, '220000000');
// Climb back to the market gate without resetting the character.
climb(-815);
walk(-827);
jump(-1);
walk(-1102);
jump(-1);
walk(-1166);
jump();
jump();
grab(true);
walk(-1064);
assert.equal(use('market00'), 'in04');
assert.equal(field.mapId, '910000000');
console.log({ route: 'R31', steps: rows.length, ticks, arrival: position() });
