// Test-only scene authoring. Start from each product's compiled, empty drop plan.
// The release payloads, saved games, and official preview servers are left untouched.
import assert from 'node:assert/strict';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildPwaBundle} from '../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs';
import {writeInstallShell,INSTALL_BASE_PATH} from '../../projects/world-travel/scripts/pwa/install-shell.mjs';
import {writeShell,BATTLE_SCOPE} from '../../projects/boss-battle/scripts/shell.mjs';
import {decodeEntry} from '../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {sealProduct} from '../pwa/offline-release.mjs';
import {previewServer} from '../pwa/preview.mjs';
import {dropLanding,DROP_ART} from '../../src/simulation/drops/field-drops.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
export const scenes = [
  {id:'world-travel',file:'adventure-island-installation-bundle.json',appId:'adventure-island',basePath:INSTALL_BASE_PATH,shell:writeInstallShell,port:4184},
  {id:'boss-battle',file:'installation-bundle.json',appId:'boss-battle',basePath:BATTLE_SCOPE,shell:writeShell,port:4185},
];

export function marketBatch(mapId, player, segments, {stress = false} = {}) {
  const source = {x:player.worldX, y:player.worldY};
  const arts = Object.keys(DROP_ART);
  // Reproduce a crowded deck in a quiet market. Keep all drops in the
  // viewport and stagger their animation phases independently of monster AI.
  const items = Array.from({length:stress ? 112 : arts.length},(_,i)=>{
    const art = arts[i % arts.length];
    const offset = stress ? (i*37)%168 : i*56;
    const ground = dropLanding(segments,{x:source.x + 20 + offset, y:source.y});
    assert.ok(ground && ground.y===source.y,'Test market floor changed');
    return stress ? {art,ground,delayMs:i*19} : {art,ground};
  });
  return stress ? {mapId,source,items,intervalMs:0} : {mapId,source,items};
}

export async function prepareDropScene({id,file,appId,basePath,shell,stress}, payloadPath = resolve(root,'projects',id,'dist',file)) {
  const payload = JSON.parse(await readFile(payloadPath,'utf8'));
  const travel = id === 'world-travel';
  const find = (namespace,key) => {
    const record = payload.content.find(e=>e.namespace===namespace && e.key===key);
    assert.ok(record,'Rebuild '+id+' first. Missing '+namespace+'/'+key);
    return record;
  };
  const boot = find(travel ? 'struct.AdventureFieldPlan' : 'struct.BossBattleField','bootstrap');
  const field = decodeEntry(boot);
  const record = travel ? find('struct.AdventureDropPlan','default') : boot;
  const data = travel ? decodeEntry(record) : field;
  const drops = travel ? data : field.drops;
  assert.ok(drops && !drops.batches, 'Expected the empty production drop plan for '+id);
  assert.equal(String(field.mapId),'910000000');
  for (const art of Object.keys(DROP_ART)) assert.equal(drops.clips[art].frames.length,4);
  drops.batches = [marketBatch(field.mapId,field.player ?? field.fieldState.player,field.footholdCollisionPlan.segments,{stress})];
  record.body = Buffer.from(JSON.stringify(data)).toString('base64');
  const work = resolve(root,'.work/drop-scenes',stress ? 'stress' : '.',id);
  const outputDir = resolve(work,'staging'), bundlePath = resolve(work,'scene.json');
  await mkdir(work,{recursive:true});
  await writeFile(bundlePath,JSON.stringify(payload));
  const product = await buildPwaBundle({bundlePath,outputDir,appId,basePath});
  await shell(outputDir,payload);
  await sealProduct(product);
  return outputDir;
}

export async function openDropScene(config, port = 0) {
  const dir = await prepareDropScene(config);
  const server = previewServer(dir,config.basePath);
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  return {server,url:'http://127.0.0.1:'+server.address().port+config.basePath};
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  for (const config of scenes) {
    const {url} = await openDropScene({...config,stress:process.argv.includes('--stress')},config.port);
    console.log(config.id,url);
  }
}
