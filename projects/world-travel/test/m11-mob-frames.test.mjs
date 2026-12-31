import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {Script} from 'node:vm';
import {packMobFrames,expandMobFrames} from '../scripts/m11/mob-frames.mjs';
import {readSharedResource,resourceReadDiagnostics} from '../../../src/presentation/resources/resource-read-pool.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const version = bytes => 'sha256:'+createHash('sha256').update(bytes).digest('hex');
const image = (key,bytes=png) => ({databasePath:'adventure',kind:'resource',namespace:'resource.Mob',
  key:'mob/0100100/'+key,mime:'image/png',encoding:'base64',body:bytes.toString('base64')});
function fixture(){
  return {presentation:{scripts:[],styles:[],formatVersion:1},content:[
    image('stand/0'), image('attack1/hit/0'), image('stand/1'), image('move/0'),
  ]};
}
const directory = p => p.content.find(e=>e.namespace==='resource.Presentation');
const pack = p => p.content.find(e=>e.namespace==='resource.MobFrames' && e.key.endsWith('/stand/0'));

test('physical frame groups preserve logical order, bytes and auxiliary keys',()=>{
  const original=fixture(), p=fixture();
  assert.equal(expandMobFrames(original),original);
  const stats=packMobFrames(p);
  assert.equal(stats.frames,3);
  assert.equal(stats.groups,2);
  assert.deepEqual(p.content.filter(e=>e.namespace==='resource.Mob'),[original.content[1]]);
  assert.deepEqual(expandMobFrames(p),original);
  const copy=fixture();
  packMobFrames(copy);
  assert.deepEqual(p,copy);
  assert.throws(()=>packMobFrames(p),/already packed/);
  pack(p).body=png.toString('base64');
  assert.throws(()=>expandMobFrames(p),/digest mismatch/);
  directory(copy).body=Buffer.from('throw new Error("must never be evaluated");').toString('base64');
  assert.throws(()=>expandMobFrames(copy),/directory code/);
});

test('both frame count and byte budget split an action',()=>{
  const p=fixture();
  const padded=Buffer.concat([png,Buffer.alloc(126*1024)]);
  p.content=[...Array.from({length:33},(_,i)=>image('move/'+i)),image('fly/0',padded),image('fly/1',padded)];
  const original=structuredClone(p);
  const stats=packMobFrames(p);
  assert.equal(stats.groups,4);
  assert.deepEqual(expandMobFrames(p),original);
});

test('only the installing product coalesces physical reads and cancellation remains per client',async()=>{
  const p=fixture();
  const original=p.content;
  const read=(client,index,signal)=>readSharedResource(client,'resource.Mob',original[index].key,version(png),signal);
  const legacy={resource:async(db,ns,key)=>({db,ns,key})};
  assert.deepEqual(await read(legacy,0),{db:'adventure',ns:'resource.Mob',key:original[0].key});
  packMobFrames(p);
  const group=pack(p), bytes=Buffer.from(group.body,'base64');
  const code=Buffer.from(directory(p).body,'base64').toString();
  // Like the actual PWA, this test process loads the product script once.
  new Script(code).runInThisContext();
  const results=[];
  const client={resource(db,ns,key,hash,{signal}){
    assert.deepEqual([db,ns,key,hash],['adventure',group.namespace,group.key,version(bytes)]);
    return new Promise(resolve=>results.push({resolve,signal}));
  }};
  const a=new AbortController(), b=new AbortController();
  const first=read(client,0,a.signal), other=read(client,2,b.signal);
  assert.equal(results.length,1);
  a.abort();
  await assert.rejects(first,{name:'AbortError'});
  assert.equal(results[0].signal.aborted,false);
  results[0].resolve({bytes,mime:group.mime,contentVersion:version(bytes)});
  const picture=await other;
  assert.equal(picture.mime,'image/png');
  assert.equal(picture.contentVersion,version(png));
  assert.deepEqual(Buffer.from(picture.bytes),png);
  assert.equal(picture.bytes.buffer.byteLength,png.length);
  assert.equal(resourceReadDiagnostics(client).bytes,bytes.length);
  assert.deepEqual(await read(client,0),picture);
  assert.equal(results.length,1);
  const stop=new AbortController();
  const separate=read({...client},0,stop.signal);
  assert.equal(results.length,2);
  stop.abort();
  await assert.rejects(separate,{name:'AbortError'});
  assert.ok(results[1].signal.aborted);
  const bad=read({...client},2);
  const broken=Buffer.from(bytes);
  broken[broken.length-1]^=1;
  results[2].resolve({bytes:broken,mime:group.mime,contentVersion:version(bytes)});
  await assert.rejects(bad,/digest mismatch/);
});
