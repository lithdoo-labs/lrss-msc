import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {resolveAdventureGameRoot} from '../../projects/world-travel/systems/adventure-map/content-build/resolve-game-root.mjs';
import {prepareNpcFieldPlan} from '../../projects/world-travel/systems/adventure-map/npc/npc-field-plan.mjs';
import {planSameMapPortalArrival, planCrossMapPortalArrival} from '../../projects/world-travel/systems/adventure-map/portal/logic/portal-logical-transaction.mjs';
import {planSameMapPortalCommit, planCrossMapPortalCommit} from '../../projects/world-travel/systems/adventure-map/portal/host/portal-transaction.mjs';
import {applyCrossMapPortalRenderReplace, PortalRenderPublicationError} from '../../projects/world-travel/systems/adventure-map/portal/host/portal-cross-map-commit.mjs';

const game = new URL('../../projects/world-travel/', import.meta.url);
const system = new URL('systems/adventure-map/', game);

test('World Travel keeps its two entrypoints and generated admission at the installation paths', async () => {
  const files = await readdir(system, {withFileTypes: true});
  const modules = files.filter(f => f.name.endsWith('.mjs')).map(f => f.name).sort();
  assert.deepEqual(modules, ['game-session.mjs', 'public-host.mjs', 'subsystem.mjs', 'test-hub-admission.mjs']);
  const root = resolve(fileURLToPath(game));
  assert.equal(resolveAdventureGameRoot(), root);
  assert.equal(resolveAdventureGameRoot(new URL('subsystem.mjs', system)), root);
  const generator = await readFile(new URL('scripts/test-hub/derive-mob.mjs', game), 'utf8');
  assert.match(generator, /systems\/adventure-map\/test-hub-admission\.mjs/);
});

async function loadFreeMarket() {
  const read = async name => JSON.parse(await readFile(new URL('content/test-hub/' + name, game), 'utf8'));
  const [field, npc] = await Promise.all([read('free-market-field.json'), read('free-market-plan.json')]);
  return prepareNpcFieldPlan(field, npc);
}

test('logical and rendered arrivals agree on the admitted Free Market field', async () => {
  const plan = await loadFreeMarket();
  // Exercise planning at an admitted spawn, independently of route selection.
  const targetPortal = plan.portalLogicalIndex.entries.find(p => p.type === 0);
  assert.ok(targetPortal);
  const logicalPlan = {...plan, get root() { throw new Error('logical arrival read the scene'); }};
  for (const facing of ['left', 'right']) {
    const input = {
      sourcePortal: {name: 'test'}, targetPortal, movementState: {facing}, fieldState: plan.fieldState,
      viewport: {width: 800, height: 600}, travelToken: 4, nextSceneEpoch: 9, sourcePlan: {mapId: '222000000'},
    };
    const same = planSameMapPortalCommit({...input, activePlan: plan});
    const cross = planCrossMapPortalCommit({...input, targetPlan: plan});
    assert.equal(same.renderReplace, false);
    assert.equal(cross.renderReplace, true);
    assert.equal(cross.sceneEpoch, input.nextSceneEpoch);
    for (const [rendered, logical] of [
      [same, planSameMapPortalArrival({...input, activePlan: logicalPlan})],
      [cross, planCrossMapPortalArrival({...input, targetPlan: logicalPlan})],
    ]) {
      const {camera, ...field} = rendered.fieldState;
      const {camera: previousCamera, ...logicalField} = logical.fieldState;
      assert.ok(camera);
      assert.equal(previousCamera, plan.fieldState.camera);
      assert.deepEqual(logicalField, field);
      assert.deepEqual(logical.movementState, rendered.movementState);
      assert.equal(logical.movementState.facing, facing);
      assert.equal(logical.sceneEpoch, rendered.sceneEpoch);
      assert.equal(logical.fieldState.portalTravel.activeToken, input.travelToken);
      assert.ok(!('renderRoot' in logical) && !('camera' in logical));
    }
    const failure = new Error('publication rejected');
    assert.throws(() => applyCrossMapPortalRenderReplace(cross, {replace() { throw failure; }}),
      error => error instanceof PortalRenderPublicationError && error.cause === failure);
  }
});
