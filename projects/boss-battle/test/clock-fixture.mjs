import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createIncomingHitState} from '../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactRandom} from '../../../src/simulation/contact/contact-random.mjs';
import {sha256} from '../scripts/content.mjs';
import {prepareTravel} from '../systems/boss-map/travel.mjs';
import {createSettings} from '../systems/game-settings/settings.mjs';

const payload = JSON.parse(await readFile(new URL('../dist/installation-bundle.json',import.meta.url)));
const records = new Map(), resources = new Map();
for (const e of payload.content) {
  const bytes = Buffer.from(e.body,'base64');
  const key = e.namespace+'/'+e.key;
  if (e.kind==='resource') resources.set(key,{contentVersion:'sha256:'+sha256(bytes)});
  else records.set(key,JSON.parse(bytes));
}
const content = {
  async record(db,namespace,key) { return {value:records.get(namespace+'/'+key)}; },
  async resource(db,namespace,key) { return resources.get(namespace+'/'+key); },
};
const market = records.get('struct.BossBattleField/bootstrap');
const portal = market.portals.find(p=>p.name==='in03');

export async function enterTower(loadout='dragon-knight',seed=42,{orbY=-387,fuseMs,speed}={}) {
  const settings = {...createSettings(market.settings).active,loadout,...(speed && {speed})};
  const incoming = createIncomingHitState({admission:'ready',context:{
    playerId:market.player.nodeKey,playerSessionToken:'boss-battle-player',sceneEpoch:market.sceneEpoch,
    contextRevision:market.sceneEpoch},
    resultRandom:createContactRandom({id:'contact:result',seed}),
    jitterRandom:createContactRandom({id:'contact:jitter',seed:(seed^0x6733)>>>0})});
  const source = orbY===-387 && !fuseMs ? content : {...content,async record(db,ns,key) {
    const row=await content.record(db,ns,key);
    if (key!=='map220080001') return row;
    const value=structuredClone(row.value);
    value.boss.slots[0].y=orbY;
    if (fuseMs) for (const s of value.boss.slots) {
      if (s.capabilities.explosion) s.capabilities.explosion.delayMs=fuseMs;
    }
    return {value};
  }};
  const result = await prepareTravel(source,market,portal,'right',new AbortController().signal,incoming,settings);
  assert.equal(result.field.boss.event.kind,'sequence');
  result.host.state.boss.seed = seed;
  return result;
}

export const viewport = {width:1000,height:700};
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
