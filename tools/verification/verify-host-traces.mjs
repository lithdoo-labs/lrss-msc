// Run after all three deterministic World Travel logical hosts.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
for (const file of ['lrss-mainchain/host-run.json', 'lrss-transfer/host-roundtrip.json', 'lrss-portal-logical/host-portals.json']) {
  const [current, frozen] = await Promise.all([
    read('.work/' + file), read('lrss-msc/evidence/delivery-20261212/comparisons/' + file),
  ]);
  for (const field of ['mapId', 'ticks', 'admission', 'transfers', 'checkpoints']) {
    assert.deepEqual(current[field], frozen[field], file + ' ' + field);
  }
  assert.equal(current.legacyTraceSha256, frozen.traceSha256, file + ' legacy trace');
  assert.equal(current.traceSha256, ({
    'lrss-mainchain/host-run.json': '23a6b4679c4b63faf519bfaa8d26bffe073178b8c2861e5502b9665786394ee4',
    'lrss-transfer/host-roundtrip.json': 'f2ee716004b14e5cf67c96d1e81f5fa52620289757dc0d0a9585cdbc71a02d1c',
  })[file] ?? frozen.traceSha256, file + ' MSC2 trace');
  console.log(file, current.ticks, 'ticks', current.traceSha256);
}
