// #46. Chromium integration of two storage modules. No game, installer, SW or network.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {launchChromium} from '../../../../src/presentation/components/cms-actor/test/harness.mjs';
import {readReleaseIndex} from '../../../../tools/pwa/offline-release.mjs';
import {digest,encode,packPath} from '../../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';

const root=fileURLToPath(new URL('../../../../',import.meta.url));
const origin='https://msc-r10.test/fixture/';
const {outputFiles:[module]}=await build({
  stdin:{contents:'export * from "./pack-store.ts";export * from "./installation-store.ts";',
    resolveDir:join(root,'frameworks/loom-realm/apps/pwa/src'),loader:'ts'},
  platform:'browser',format:'esm',bundle:true,write:false
});
async function fixture(product) {
  const files=new Map();
  const rows=[];
  for (const round of [9,10]) {
    const dir=product==='bb' ? 'projects/boss-battle/.work/mob-candidate-r'+round+'/staging/boss-battle'
      : 'projects/world-travel/dist/mob-candidate-r'+round+'/'+product;
    const read=name=>readFile(join(root,dir,name));
    const index=await readReleaseIndex(read);
    const code=index.executables.find(e=>e.logicalModule===(product==='bb'?'subsystems/boss-map.mjs':'subsystems/adventure-map.mjs'));
    const mob=index.content.find(c=>c.namespace==='resource.Mob' && c.mime==='image/png' &&
      (rows.length===0 || (c.key===rows[0].mob.key && c.pack===rows[0].mob.pack)));
    assert.ok(code && mob);
    const packs=[code,mob].map(ref=>index.packs.find(p=>p.hash===ref.pack));
    for(const {hash} of packs) files.set(origin+hash,()=>read(packPath(hash)));
    // The only synthetic objects are the launch fixtures for the two-entry subset.
    const manifest=encode(JSON.stringify({fixture:product,round}));
    const hash=await digest(manifest);
    const meta={owner:'/fixture/',installationId:product+'-'+round,generation:'fixture-'+round,
      rootId:'pool-'+await digest(encode(product)),state:'staging',createdAt:round,persistence:'unavailable',
      packHashes:[code.pack,mob.pack,hash]};
    files.set(origin+hash,async()=>Buffer.from(manifest));
    rows.push({code,mob,meta,packs,manifest:{hash,size:manifest.byteLength}});
  }
  assert.notEqual(rows[0].code.pack,rows[1].code.pack);
  return {rows,files};
}

async function exercise({rows,reopen}) {
  const db=await import('./storage.mjs');
  const [old,next]=rows, {rootId}=old.meta;
  const check=(condition,message)=>{if (!condition) throw Error(message);};
  const reader=await db.openInstallationReader();
  const store=await db.openPackStore(rootId,new AbortController().signal);
  const fetchPack=async({hash},writer)=>{
    const response=await fetch('./'+hash);
    check(response.ok,'fixture missing');
    await writer.write(await response.arrayBuffer());
  };
  const read=async row=>reader.read(row.meta.installationId,[row.mob]);
  async function publication(row) {
    const {meta,manifest,code,mob}=row;
    const {file}=await store.ensure(manifest,fetchPack);
    const json=await file.text();
    const ref={pack:manifest.hash,offset:0,contentVersion:'sha256:'+manifest.hash,size:manifest.size,mime:'application/json'};
    return {...meta,state:'complete',presentation:{},gameEntryText:json,launchManifestText:json,gameEntry:ref,launchManifest:ref,
      contentIndex:[{kind:'manifest',...ref},mob],executableIndex:[code]};
  }
  async function verify(row) {
    const result=await read(row);
    check(result.entries?.[0]?.contentVersion===row.mob.contentVersion,'lost resource index');
    const launch=await db.getInstallation(row.meta.installationId);
    check(launch?.executableIndex[0].contentVersion===row.code.contentVersion,'mixed executable');
    for(const [i,ref] of [row.code,row.mob].entries()) {
      const stored=await store.ensure(row.packs[i],async()=>{throw Error('unexpected transfer');});
      await db.verifyRange(stored,ref);
    }
    const bitmap=await createImageBitmap(await db.readInstallationBlob(rootId,result.entries[0]));
    check(bitmap.width>0 && bitmap.height>0,'invalid mob PNG');
    bitmap.close();
  }
  try {
    if(!reopen) {
      await db.stageInstallation(old.meta);
      const locks=await Promise.all([0,1].map(()=>store.ensure(old.packs[1],fetchPack)));
      check(locks.map(f=>f.origin).sort().join(',')==='downloaded,resumed','duplicate writer');
      await store.ensure(old.packs[0],fetchPack);
      await db.publishInstallation(await publication(old));
      await db.stageInstallation(next.meta);
      let interrupted=false;
      try {
        await store.ensure(next.packs[0],async(_,writer)=>{
          await writer.write(new Uint8Array(32));
          throw Error('interrupted transfer');
        });
      } catch(e){if(e.message!=='interrupted transfer') throw e; interrupted=true;}
      check(interrupted && (await read(next)).entries===null,'staging became visible');
      check(await store.missingBytes(next.packs)===next.packs[0].size,'wrong restart size');
      await verify(old);
      await db.verifyRange(await store.ensure(next.packs[0],fetchPack),next.code);
      const pending=await publication(next);
      let fenced=false;
      try {await db.publishInstallation({...pending,generation:'stale'});}
      catch(e){if(!/ownership changed/.test(e.message)) throw e; fenced=true;}
      check(fenced && (await read(next)).entries===null,'stale publication');
      await db.publishInstallation(pending);
      await verify(next);
      return;
    }
    await verify(old);
    await verify(next);
    await db.discardInstallation({...old.meta,state:'complete'});
    check(!(await db.getInstallationMetadata(old.meta.installationId)),'obsolete record');
    check(await store.missingBytes(old.packs)===old.packs[0].size,'unused pack retained or shared pack lost');
    await verify(next);
    const dir=await db.objectsDirectory(rootId);
    await dir.removeEntry(db.packName(next.mob.pack));
    let damaged=false;
    try {await db.readInstallationBlob(rootId,next.mob);}
    catch(e){if(!db.isStoredObjectDamage(e)) throw e; damaged=true;}
    check(damaged,'lost file undetected');
    check((await store.ensure(next.packs[1],fetchPack)).origin==='downloaded','repair omitted');
    await verify(next);
  } finally { reader.close(); }
}

const browser=await launchChromium();
try {
  for (const product of ['wt','m11','bb']) {
    const {rows,files}=await fixture(product);
    const ctx=await browser.newContext({serviceWorkers:'block'});
    try {
      await ctx.route('**/*',async route=>{
        const url=route.request().url();
        if(url===origin) return route.fulfill({contentType:'text/html',body:'<!doctype html><title>storage</title>'});
        if(url===origin+'storage.mjs') return route.fulfill({contentType:'text/javascript',body:module.text});
        if(!files.has(url)) return route.abort();
        return route.fulfill({contentType:'application/octet-stream',body:await files.get(url)()});
      });
      for(const reopen of [false,true]) {
        const page=await ctx.newPage();
        await page.goto(origin);
        await page.evaluate(exercise,{rows,reopen});
        await page.close();
      }
      console.log(product,browser.version(),rows[1].mob.key,'lock interrupt retry reopen retire repair OK');
    } finally { await ctx.close(); }
  }
} finally { await browser.close(); }
