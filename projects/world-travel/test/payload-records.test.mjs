import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {bundleJsonChunks, readPayload, writePayload} from '../../../tools/pwa/payload-records.mjs';

test('M11 binary blocks preserve exact v1 bytes and reject corrupt input', async t => {
  const root = await mkdtemp(join(tmpdir(), 'travel-records-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const file = join(root,'adventure-island-installation-bundle.json');
  const content = [3200000, 1050000, 0].map((size,i) => ({
    key:'a/' + i, body:Buffer.alloc(size, i).toString('base64'), encoding:'base64',
  }));
  const value = {name:'示例', content, executables:[{source:'"\\\n'}], presentation:{}};
  const manifest = await writePayload(file, value);
  assert.equal(manifest.blocks,2);
  assert.ok(manifest.bytes < 1024);
  const restored = await readPayload(file);
  assert.deepEqual(restored,value);
  assert.equal([...bundleJsonChunks(restored,true)].join(''), JSON.stringify(value)+'\n');
  const {blocks:[{hash,size}]} = JSON.parse(await readFile(file,'utf8'));
  await writeFile(join(root,'adventure-island-installation-bundle.objects',hash+'.bin'),Buffer.alloc(size, 1));
  await assert.rejects(readPayload(file), /block digest/);
  await writeFile(file, JSON.stringify({content:[]}));
  assert.deepEqual(await readPayload(file),{content:[]});
});
