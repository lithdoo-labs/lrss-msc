import assert from 'node:assert/strict';
import {installationPath} from './installation-path.mjs';
import {installation,enterBattle} from './battle-fixture.mjs';
export {viewport} from './battle-fixture.mjs';

export const sides=['right','left'];
export const publicCave=process.env.BB_PIANUS_PUBLIC==='1';
const packages=new Map();
export async function enterCave(side,job='dragon-knight',seed=42) {
  assert.ok(sides.includes(side));
  const key=publicCave?'public':side;
  if (!packages.has(key)) {
    const path=publicCave?installationPath:new URL('../.work/pianus/'+side+'/installation-bundle.json',import.meta.url);
    packages.set(key,installation(path,'in04'));
  }
  const run=await enterBattle(await packages.get(key),job,seed,publicCave?{choices:{pianusMode:side}}:{});
  assert.equal(run.field.boss.event.side,side);
  return run;
}
