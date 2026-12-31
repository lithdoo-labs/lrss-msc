import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createIncomingHitState} from '../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactRandom} from '../../../src/simulation/contact/contact-random.mjs';
import {sha256} from '../scripts/content.mjs';
import {prepareTravel} from '../systems/boss-map/travel.mjs';
import {createSettings} from '../systems/game-settings/settings.mjs';

export const viewport = {width:1000,height:700};

export async function installation(bundle,gate) {
  const payload = JSON.parse(await readFile(bundle));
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
  const portal = market.portals.find(p=>p.name===gate);
  return {content,market,portal};
}

export async function enterBattle({content,market,portal},loadout,seed,{speed,patch,choices}={}) {
  const settings = {...createSettings(market.settings).active,loadout,...(speed && {speed}),...choices};
  const incoming = createIncomingHitState({admission:'ready',context:{
    playerId:market.player.nodeKey,playerSessionToken:'boss-battle-player',sceneEpoch:market.sceneEpoch,
    contextRevision:market.sceneEpoch},
    resultRandom:createContactRandom({id:'contact:result',seed}),
    jitterRandom:createContactRandom({id:'contact:jitter',seed:(seed^0x6733)>>>0})});
  const source = !patch ? content : {...content, async record(db,ns,key) {
    const row=await content.record(db,ns,key);
    if (key!=='map'+portal.targetMap) return row;
    const value=structuredClone(row.value);
    patch(value);
    return {value};
  }};
  const result = await prepareTravel(source,market,portal,'right',new AbortController().signal,incoming,settings);
  assert.equal(result.field.boss.event.kind,'sequence');
  result.host.state.boss.seed = seed;
  return result;
}
