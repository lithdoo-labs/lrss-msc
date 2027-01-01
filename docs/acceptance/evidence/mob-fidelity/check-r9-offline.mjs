// #46 / P17. Read only local stages. Fake directory and locks are scoped to
// this module, never navigator, a real OPFS volume, the network or a release.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {loadRelease,readReleaseIndex} from '../../../../tools/pwa/offline-release.mjs';
import {digest,encode,packPath,indexPath,launchPath} from '../../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';

const root=fileURLToPath(new URL('../../../../',import.meta.url));
const {outputFiles:[module]}=await build({
  entryPoints:[join(root,'frameworks/loom-realm/apps/pwa/src/pack-store.ts')],
  format:'esm',platform:'node',bundle:true,write:false,define:{navigator:'probeHost'},
  banner:{js:'let probeHost; export function attach(host) { probeHost=host; }'},
});
const {openPackStore,verifyRange,attach}=await import('data:text/javascript;base64,'+
  Buffer.from(module.contents).toString('base64'));

function memoryHost(files) {
  const directory={
    getDirectoryHandle:async()=>directory,
    async getFileHandle(name,{create}={}) {
      if (!create && !files.has(name)) throw new DOMException(name,'NotFoundError');
      return {
        getFile:async()=>new File([await files.get(name)()],name),
        createWritable:async()=>{
          let staged;
          return {
            write:async bytes=>{staged=Buffer.from(bytes);},
            close:async()=>{files.set(name,()=>staged);},
            abort:async()=>{staged=undefined;},
          };
        }
      };
    },
  };
  return {storage:{getDirectory:async()=>directory},locks:{request:async(_,options,run)=>{
    options.signal.throwIfAborted();
    return run();
  }}};
}

function reader(product,round) {
  const dir=product==='bb' ? 'projects/boss-battle/.work/mob-candidate-r'+round+'/staging/boss-battle'
    : 'projects/world-travel/dist/mob-candidate-r'+round+'/'+product;
  return name=>readFile(join(root,dir,name));
}

const round=process.argv[2]==='--r10'?10:9;
async function probe(product) {
  const old=reader(product,round-1),fresh=reader(product,round);
  const [before,after]=await Promise.all([old,fresh].map(async read=>JSON.parse(await read(launchPath))));
  const {basePath,appId,release:expected,generation}=after.offlineRelease;
  assert.equal(before.offlineRelease.basePath,basePath);
  assert.equal(before.offlineRelease.appId,appId);
  assert.ok(expected>before.offlineRelease.release);
  // The PWA shell is allowed to stay identical when only game code/data change.
  const sameShell=generation===before.offlineRelease.generation;
  if(sameShell) assert.deepEqual(JSON.parse(await fresh('generation.json')),JSON.parse(await old('generation.json')));
  assert.notEqual(after.index.sha256,before.index.sha256);
  assert.notEqual(before.bundleId,after.bundleId);
  const verify=read=>loadRelease({read,basePath,appId,expected});
  const swap=(name,other)=>verify(path=>(path===name?other:fresh)(path));
  await assert.rejects(swap(launchPath,old),sameShell?/installation-index\.json/:/Invalid PWA index identity/);
  await assert.rejects(swap(indexPath,old),/installation-index\.json/);
  const other=reader(product==='wt'?'m11':'wt',round);
  await assert.rejects(swap(launchPath,other),product==='bb'?/Invalid offline release/:/installation-index\.json/);

  const files=new Map();
  attach(memoryHost(files));
  const pool='pool-'+await digest(encode(JSON.stringify([basePath,appId])));
  const store=await openPackStore(pool,new AbortController().signal);
  const previous=await readReleaseIndex(old), next=await readReleaseIndex(fresh);
  for (const pack of previous.packs) files.set(pack.hash+'.bin',()=>old(packPath(pack.hash)));
  const packs=new Map(next.packs.map(p=>[packPath(p.hash),p]));
  const download=async(p,writer)=>writer.write(await fresh(packPath(p.hash)));
  const missing=await store.missingBytes(next.packs);
  let reused=0,downloaded=0,bytes=0;
  const warm=await verify(async path=>{
    const pack=packs.get(path);
    if (!pack) return fresh(path);
    const result=await store.ensure(pack,download);
    if (result.origin==='resumed') reused++;
    else {downloaded++;bytes+=pack.size;}
    return Buffer.from(await result.file.arrayBuffer());
  });
  assert.equal(warm.launch.bundleId,after.bundleId);
  assert.ok(reused>0 && downloaded>0);
  assert.equal(reused+downloaded,next.packs.length);
  assert.equal(missing,bytes);
  const prior=new Set(previous.packs.map(p=>p.hash));
  const ref=next.content.find(c=>c.namespace==='resource.Mob' && prior.has(c.pack));
  assert.ok(ref);
  const name=ref.pack+'.bin',pack=packs.get(packPath(ref.pack));
  const broken=await old(packPath(ref.pack));
  broken[ref.offset]^=1;
  files.set(name,()=>broken);
  // missingBytes only estimates by length. ensure must detect a same-size error.
  assert.equal(await store.missingBytes([pack]),0);
  const repaired=await store.ensure(pack,download);
  assert.equal(repaired.origin,'downloaded');
  await verifyRange(repaired,ref);
  await assert.rejects(verifyRange(repaired,{...ref,contentVersion:'sha256:'+'0'.repeat(64)}),/object digest mismatch/);
  assert.equal((await store.ensure(pack,async()=>assert.fail('unexpected download'))).origin,'resumed');
  files.clear();
  assert.equal(await store.missingBytes(next.packs),after.packBytes);
  await assert.rejects(store.ensure(pack,async(_,writer)=>{
    await writer.write(broken.subarray(0,32));
    throw Error('interrupted transfer');
  }),/interrupted transfer/);
  assert.ok(!files.has(name));
  await assert.rejects(store.ensure(pack,async(_,writer)=>writer.write(broken)),/pack digest mismatch/);
  await verifyRange(await store.ensure(pack,download),ref);
  const cold=await verify(fresh);
  assert.deepEqual(cold.offline,warm.offline);
  assert.deepEqual(cold.distribution,warm.distribution);
  console.log(product,{reused,downloaded,bytes,total:after.packBytes,repair:ref.key});
}
for (const product of ['wt','m11','bb']) await probe(product);
