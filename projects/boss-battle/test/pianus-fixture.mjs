import assert from 'node:assert/strict';
import {installation,enterBattle} from './battle-fixture.mjs';
export {viewport} from './battle-fixture.mjs';

export const sides=['right','left'];
const packages=new Map();
export async function enterCave(side,job='dragon-knight',seed=42) {
  assert.ok(sides.includes(side));
  if (!packages.has(side)) {
    const bundle=new URL('../.work/pianus/'+side+'/installation-bundle.json',import.meta.url);
    packages.set(side,installation(bundle,'in04'));
  }
  const run=await enterBattle(await packages.get(side),job,seed);
  assert.equal(run.field.boss.event.side,side);
  return run;
}
