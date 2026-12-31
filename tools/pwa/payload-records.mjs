/** World Travel build inputs. The published installation still uses native PWA packs. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile, rename} from 'node:fs/promises';
import {parse, join} from 'node:path';

const format = 'world-travel-payload-v1';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const objects = file => join(parse(file).dir, parse(file).name + '.objects');

// Preserve JSON.stringify property order for existing v1 checksums, without
// ever materializing a single string containing all base64 resources.
export function* bundleJsonChunks(payload, newline = false) {
  let chunk = '{', separator = '';
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    chunk += separator + JSON.stringify(key) + ':';
    separator = ',';
    if (key === 'content' || key === 'executables') {
      chunk += '[';
      for (const [i, row] of value.entries()) {
        chunk += (i ? ',' : '') + JSON.stringify(row);
        if (chunk.length >= 1024 * 1024) {
          yield chunk;
          chunk = '';
        }
      }
      chunk += ']';
    } else {
      chunk += JSON.stringify(value);
    }
  }
  yield chunk + (newline ? '}\n' : '}');
}

// Store raw bodies in ordered, content-addressed blocks. Never split a record.
// A body length in the template retains both its position and its object key order.
export async function writePayload(file, payload) {
  const dir = objects(file);
  await mkdir(dir, {recursive:true});
  const blocks = [], content = [];
  let chunks = [], size = 0;
  async function flush() {
    if (!chunks.length) return;
    const bytes = Buffer.concat(chunks, size), hash = sha(bytes);
    await writeFile(join(dir, hash + '.bin'), bytes);
    blocks.push({hash, count:chunks.length, size});
    chunks = [];
    size = 0;
  }
  for (const row of payload.content) {
    assert.equal(row.encoding, 'base64');
    const bytes = Buffer.from(row.body, 'base64');
    if (size + bytes.length > 4 * 1024 * 1024) await flush();
    content.push({...row, body:bytes.length});
    chunks.push(bytes);
    size += bytes.length;
  }
  await flush();
  const manifest = JSON.stringify({format, blocks, payload:{...payload, content}});
  await writeFile(file + '.tmp', manifest);
  await rename(file + '.tmp', file);
  return {sha256:sha(manifest), bytes:Buffer.byteLength(manifest), blocks:blocks.length};
}

export async function readPayload(file, manifestBytes) {
  const input = JSON.parse(manifestBytes ?? await readFile(file, 'utf8'));
  if (input.format !== format) {
    assert.ok(Array.isArray(input.content), 'Unknown payload format');
    return input;
  }
  const {blocks, payload} = input;
  let index = 0;
  for (const {hash, count, size} of blocks) {
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(count) && count > 0 && index + count <= payload.content.length);
    const bytes = await readFile(join(objects(file), hash + '.bin'));
    assert.equal(bytes.length, size, 'Incorrect payload block length');
    assert.equal(sha(bytes), hash, 'Incorrect payload block digest');
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const row = payload.content[index++], end = offset + row.body;
      assert.ok(Number.isSafeInteger(row.body) && row.body >= 0 && end <= size);
      row.body = bytes.toString('base64', offset, end);
      offset = end;
    }
    assert.equal(offset, size);
  }
  assert.equal(index, payload.content.length, 'Missing payload records');
  return payload;
}
