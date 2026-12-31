import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {verifyDr07Files} from './m85-dr07-archive.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => Buffer.from(JSON.stringify(value) + '\n');
const review = JSON.parse(await readFile(new URL('../design/references/M8.5-DR07-VALIDATION.json',import.meta.url)));

// A tiny v1 fixture tests both byte comparisons without loading 122 scenes.
function fixture({version=1,wrongId=false,differentPayload=false}={}) {
  const {generation,appId,basePath} = review.publication;
  const source = 'export const answer = 42;';
  const payload = {formatVersion:1,gameEntryText:'{}',launchManifestText:'{}',presentation:{scripts:[]},
    executables:[{logicalModule:'base.mjs',source,contentVersion:'sha256:'+sha(source)}],
    content:[{kind:'record',namespace:'struct.Example',key:'example',body:'e30='}]};
  const id = sha(generation+'\0'+JSON.stringify(payload));
  const bundleId = 'loomrealm-pwa-sha256-' + (wrongId ? '0'.repeat(64) : id);
  const files = {
    'generation.json':json({version,generation,appId,basePath}),
    'installation-bundle.json':json({bundleId,...payload}),
    'installation-payload.json':json(differentPayload ? {...payload,content:[]} : payload),
  };
  const bytes = files['installation-bundle.json'];
  const payloadSha256 = sha(files['installation-payload.json']);
  const artifacts = Object.fromEntries(Object.entries(files).map(([k,b])=>['dist/m85-dr07/'+k,sha(b)]));
  artifacts['dist/m85-dr07/reassembled.json'] = payloadSha256;
  const publication = {generation,appId,basePath,bundleId,payloadSha256,contentCount:1,executableCount:1,
    artifact:{bundleId,sha256:sha(bytes),bytes:bytes.length}};
  return {files,publication,verify:()=>verifyDr07Files(name=>files[name],{id:review.id,artifacts,publication})};
}

test('DR-07 accepts the original generation bytes and a consistent v1 fixture',async()=>{
  const {files,publication,verify}=fixture();
  assert.equal(sha(files['generation.json']),review.artifacts['dist/m85-dr07/generation.json']);
  const {installed,payloadSha256}=await verify();
  assert.equal(installed.bundleId,publication.bundleId);
  assert.equal(payloadSha256,publication.payloadSha256);
});

test('DR-07 rejects any change to the three frozen files before interpreting them',async()=>{
  for(const name of Object.keys(fixture().files)){
    const {files,verify}=fixture();
    files[name][0]^=1;
    await assert.rejects(verify(),e=>e instanceof assert.AssertionError &&
      e.message.split('\n')[0]==='DR-07 archive mismatch: '+name);
  }
});

test('DR-07 checks v1 generation, installation identity and payload agreement independently of file digests',async()=>{
  await assert.rejects(fixture({version:3}).verify(),assert.AssertionError);
  await assert.rejects(fixture({wrongId:true}).verify(),assert.AssertionError);
  await assert.rejects(fixture({differentPayload:true}).verify(),/DR-07 installed payload differs/);
});
