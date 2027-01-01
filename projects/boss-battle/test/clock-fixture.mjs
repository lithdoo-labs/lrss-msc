import assert from 'node:assert/strict';
import {installation,enterBattle,viewport} from './battle-fixture.mjs';
export {viewport};

import {installationPath} from './installation-path.mjs';
const stage = await installation(installationPath,'in03');

export async function enterTower(loadout='dragon-knight',seed=42,{orbY=-387,fuseMs,speed}={}) {
  const patch = orbY===-387 && !fuseMs ? null : value=>{
    value.boss.slots[0].y=orbY;
    if (fuseMs) for (const s of value.boss.slots) {
      if (s.capabilities.explosion) s.capabilities.explosion.delayMs=fuseMs;
    }
  };
  return enterBattle(stage,loadout,seed,{speed,patch});
}

export function climbToOrb(host) {
  function step(held=[],jumpPressed=false,ticks=1) {
    return host.publish({ticks,held,jumpPressed,viewport},()=>{}).movement;
  }
  let m = step([],false,8);
  for (let i=0;i<220 && !(m.mode==='climb' && m.worldY<=-665);i++) m=step(['right','up'],i===64);
  assert.equal(m.mode,'climb');
  m=step(['right','south'],true);
  for (let i=0;i<200 && !m.grounded;i++) m=step(['right']);
  for (let i=0;i<200 && m.grounded && m.worldX< -535;i++) m=step(['right']);
  step([],false,8);
  m=step([],false,2);
  assert.equal(m.contact.footholdId,6);
  assert.equal(Math.round(m.worldX*1000),-524335);
  return m;
}
