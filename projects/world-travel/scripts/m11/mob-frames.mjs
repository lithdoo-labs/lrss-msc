/** Compact only the physical installation. FieldPlans and the image renderer
 * continue to identify individual, byte-exact Mob body PNGs. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {installMobFrameDirectory} from '../../systems/adventure-map/presentation/field/mob-frame-directory.mjs';

const directory = 'm11/mob-frames.browser.js';
const ref = {databasePath:'adventure', namespace:'Presentation', key:directory};
const groupNamespace = 'resource.MobFrames';
const mime = 'application/vnd.world-travel.mob-frames';
const scriptMime = 'text/javascript; charset=utf-8';
const prefix = '(' + installMobFrameDirectory.toString().replaceAll('\r\n','\n') + ')(';
const suffix = ');\n';
const digest = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const maxBytes = 240 * 1024, maxFrames = 32;
const bodyFrame = /^mob\/\d+\/[a-zA-Z0-9]+\/\d+$/u;
const isGroup = e => e.namespace === groupNamespace;
const isDirectory = e => e.namespace === 'resource.Presentation' && e.key === directory;
const resource = (namespace,key,mime,bytes) => ({databasePath:'adventure',kind:'resource',
  namespace,key,mime,encoding:'base64',body:bytes.toString('base64')});
function dimensions(bytes) {
  assert.ok(bytes.length >= 24 && bytes.toString('hex',0,8) === '89504e470d0a1a0a' &&
    bytes.toString('ascii',12,16) === 'IHDR','Invalid Mob PNG');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  assert.ok(width > 0 && height > 0);
  return [width,height];
}
function raw(e,expected) {
  assert.ok(e && e.databasePath === 'adventure' && e.kind === 'resource' &&
    e.mime === expected && e.encoding === 'base64','Invalid or missing Mob resource');
  return Buffer.from(e.body,'base64');
}
function order(a,b) {
  return a.namespace < b.namespace ? -1 : a.namespace > b.namespace ? 1 :
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

export function packMobFrames(payload) {
  const byAction = new Map(), physical = [], groups = [], seen = new Set();
  let frames = 0, frameBytes = 0, largestGroupBytes = 0;
  assert.ok(!payload.presentation.scripts.some(s=>s.key===directory),'Mob frames already packed');
  for (const [index,e] of payload.content.entries()) {
    assert.ok(!isDirectory(e) && !isGroup(e),'Reserved Mob resource');
    if (e.namespace !== 'resource.Mob' || !bodyFrame.test(e.key)) {
      physical.push(e);
      continue;
    }
    assert.ok(!seen.has(e.key),'Duplicate Mob frame ' + e.key);
    seen.add(e.key);
    const action = e.key.slice(0,e.key.lastIndexOf('/'));
    if (!byAction.has(action)) byAction.set(action,[]);
    byAction.get(action).push({index,e});
  }
  for (const [action,entries] of byAction) {
    let part = 0, size = 0, chunks = [], records = [];
    const flush = () => {
      const key = action + '/' + part++;
      const bytes = Buffer.concat(chunks);
      physical.push(resource(groupNamespace,key,mime,bytes));
      groups.push([key,digest(bytes),records]);
      largestGroupBytes = Math.max(largestGroupBytes,bytes.length);
      chunks = []; records = []; size = 0;
    };
    for (const {index,e} of entries) {
      const bytes = raw(e,'image/png');
      assert.ok(bytes.length <= maxBytes,'Oversized Mob frame ' + e.key);
      if (size + bytes.length > maxBytes || chunks.length === maxFrames) flush();
      chunks.push(bytes);
      records.push([index,e.key,bytes.length,digest(bytes),...dimensions(bytes)]);
      size += bytes.length;
      frameBytes += bytes.length;
      frames++;
    }
    if (size) flush();
  }
  assert.ok(groups.length,'Missing Mob body images');
  // Generated code is fixed. Only verified keys, digests and numeric metadata
  // are serialized as data. The offline verifier never evaluates this script.
  const script = Buffer.from(prefix + JSON.stringify(groups) + suffix);
  physical.push(resource('resource.Presentation',directory,scriptMime,script));
  const originalEntries = payload.content.length;
  payload.content = physical.sort(order);
  payload.presentation = {...payload.presentation,scripts:[...payload.presentation.scripts,{...ref}]};
  return {frames,groups:groups.length,frameBytes,largestGroupBytes,directoryBytes:script.length,
    originalEntries,contentCount:physical.length,savedEntries:originalEntries-physical.length};
}

export function expandMobFrames(payload) {
  const scripts = payload.presentation?.scripts ?? [];
  const references = scripts.filter(s=>s.key===directory);
  const directories = payload.content.filter(isDirectory);
  const packs = payload.content.filter(isGroup);
  if (!references.length && !directories.length && !packs.length) return payload;
  assert.deepEqual(references,[ref],'Invalid Mob directory reference');
  assert.equal(directories.length,1,'Missing or duplicate Mob directory');
  const text = raw(directories[0],scriptMime).toString('utf8');
  assert.ok(text.startsWith(prefix) && text.endsWith(suffix),'Unexpected Mob directory code');
  const groups = JSON.parse(text.slice(prefix.length,-suffix.length));
  assert.ok(Array.isArray(groups) && groups.length && groups.length === packs.length);
  const remaining = payload.content.filter(e=>!isGroup(e) && !isDirectory(e));
  const seen = new Set(remaining.filter(e=>e.namespace==='resource.Mob').map(e=>e.key));
  const entries = new Map(packs.map(e=>[e.key,e]));
  const content = new Array(remaining.length + groups.reduce((n,row)=>n+row[2].length,0));
  for (const [key,version,frames] of groups) {
    const bytes = raw(entries.get(key),mime);
    entries.delete(key);
    assert.equal(digest(bytes),version,'Mob group digest mismatch ' + key);
    assert.ok(bytes.length <= maxBytes && frames.length && frames.length <= maxFrames);
    let offset = 0;
    for (const [index,image,length,hash,width,height] of frames) {
      assert.ok(Number.isSafeInteger(index) && index>=0 && index<content.length && !content[index]);
      assert.ok(bodyFrame.test(image) && !seen.has(image),'Invalid or duplicate Mob frame ' + image);
      seen.add(image);
      assert.ok(Number.isSafeInteger(length) && length>0 && offset+length<=bytes.length);
      const png = bytes.subarray(offset,offset+length);
      assert.equal(digest(png),hash,'Mob frame digest mismatch ' + image);
      assert.deepEqual(dimensions(png),[width,height],'Mob frame size mismatch ' + image);
      content[index] = resource('resource.Mob',image,'image/png',png);
      offset += length;
    }
    assert.equal(offset,bytes.length,'Unreferenced Mob frame bytes');
  }
  assert.equal(entries.size,0);
  let next = 0;
  for (let i=0;i<content.length;i++) content[i] ??= remaining[next++];
  assert.equal(next,remaining.length);
  return {...payload,content,presentation:{...payload.presentation,scripts:scripts.filter(s=>s.key!==directory)}};
}
