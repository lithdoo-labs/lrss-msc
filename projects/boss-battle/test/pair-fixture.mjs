import assert from 'node:assert/strict';
import {installationPath} from './installation-path.mjs';
import {installation,enterBattle} from './battle-fixture.mjs';
export {viewport} from './battle-fixture.mjs';
export const ids=['8510000','8520000'];
let pending;
export async function pair(role='dragon-knight',seed=42,options) {
  pending??=installation(installationPath,'in04');
  const game=await enterBattle(await pending,role,seed,options);
  assert.deepEqual(game.field.boss.event.sequence,ids);
  assert.equal(game.field.boss.event.parallel,true);
  return game;
}

export function replies(boss,ready=true) {
  return new Map(boss.mobs.filter(m=>m.preparing).map(({preparing:{token}})=>[token,{token,ready}]));
}
