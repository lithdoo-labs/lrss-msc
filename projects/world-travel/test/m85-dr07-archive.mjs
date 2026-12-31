/** Read-only DR-07 evidence. The v1 files predate pack indexes and the v3 identity. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {bundleJsonChunks} from '../../../tools/pwa/payload-records.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const review = new URL('../design/references/M8.5-DR07-VALIDATION.json', import.meta.url);

export async function readM85Archive(directory) {
  // Never accept hashes or a replacement identity supplied by the archive itself.
  const report = JSON.parse(await readFile(review));
  return verifyDr07Files(name => readFile(join(directory, name)), report);
}

export async function verifyDr07Files(read, {id, publication, artifacts}) {
  assert.equal(id, 'M85-DR-07');
  const {generation, appId, basePath, artifact, bundleId, payloadSha256} = publication;
  const digest = name => artifacts['dist/m85-dr07/' + name];
  async function checked(name) {
    const bytes = await read(name);
    assert.equal(sha(bytes), digest(name), 'DR-07 archive mismatch: ' + name);
    return bytes;
  }
  const header = JSON.parse(await checked('generation.json'));
  assert.deepEqual(header, {version: 1, generation, appId, basePath});
  assert.match(generation, /^pwa-v1-[a-f0-9]{32}$/u);
  assert.equal(artifact.bundleId, bundleId);
  assert.equal(artifact.sha256, digest('installation-bundle.json'));
  assert.equal(payloadSha256, digest('installation-payload.json'));
  assert.equal(payloadSha256, digest('reassembled.json'));

  const bytes = await checked('installation-bundle.json');
  assert.equal(bytes.length, artifact.bytes);
  const installed = JSON.parse(bytes);
  assert.equal(installed.bundleId, bundleId);
  const {bundleId: originalId, ...payload} = installed;
  assert.equal(payload.formatVersion, 1);
  assert.equal(payload.content.length, publication.contentCount);
  assert.equal(payload.executables.length, publication.executableCount);
  for (const executable of payload.executables) {
    assert.equal(executable.contentVersion, 'sha256:' + sha(executable.source), executable.logicalModule);
  }

  // v1 hashed the compact payload without its file's trailing LF. Re-serialize
  // the frozen scripts and records in order, without loading today's scripts.
  const archived = await checked('installation-payload.json');
  const identity = createHash('sha256').update(generation).update('\0');
  let offset = 0;
  for (const chunk of bundleJsonChunks(payload)) {
    const data = Buffer.from(chunk);
    assert.ok(data.equals(archived.subarray(offset, offset + data.length)), 'DR-07 installed payload differs');
    identity.update(data);
    offset += data.length;
  }
  assert.equal(archived.length, offset + 1);
  assert.equal(archived[offset], 10);
  assert.equal(originalId, 'loomrealm-pwa-sha256-' + identity.digest('hex'));
  return {installed, artifact, payloadSha256};
}
