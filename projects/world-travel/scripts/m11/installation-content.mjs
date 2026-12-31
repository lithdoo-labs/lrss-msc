import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const simulation='struct.AdventureMapSimulationPlan';
const background=r=>r?.namespace==='resource.Map' && r.key.startsWith('back/');

// Retain one PNG for identical static or animated backgrounds. The frame,
// origin, delay, flip, parallax and all source attributes stay on the node.
export function backgroundPool(entries) {
  const keys=new Map(), redundant=[];
  for (const entry of entries) {
    if (!background(entry)) continue;
    assert.equal(entry.mime,'image/png');
    const bytes=Buffer.from(entry.body,'base64');
    const version='sha256:'+createHash('sha256').update(bytes).digest('hex');
    const other=keys.get(version);
    if (!other || entry.key < other) {
      if (other) redundant.push(other);
      keys.set(version,entry.key);
    } else redundant.push(entry.key);
  }
  function replace(key,value) {
    if (!background(value)) return value;
    const canonical=keys.get(value.contentVersion);
    assert.ok(canonical, 'Unresolved background '+value.key);
    return canonical===value.key ? value : {...value,key:canonical};
  }
  return {redundant, project:field=>JSON.parse(JSON.stringify(field,replace))};
}

// Runtime reads the collision and mob plan from the FieldPlan. Earlier
// builds also emitted a second, uncompressed copy for each map. Refuse to
// discard either copy if their decoded values ever differ.
export function compactInstallation(content,fields) {
  const pool=backgroundPool(content.values());
  let saved=0;
  for(const key of pool.redundant) {
    const id='resource.Map/'+key;
    saved+=Buffer.byteLength(content.get(id).body,'base64');
    content.delete(id);
  }
  const pngBytes=saved;
  for(const {mapId} of fields) {
    const id=simulation+'/map.'+mapId;
    const record=content.get(id);
    const decode=entry=>JSON.parse(Buffer.from(entry.body,'base64'));
    const field=decode(content.get('struct.AdventureFieldPlan/map'+mapId));
    assert.deepEqual(decode(record),field.mobPlan,'Standalone mob plan differs on '+mapId);
    saved+=Buffer.byteLength(record.body,'base64');
    content.delete(id);
  }
  for(const entry of content.values()) {
    assert.notEqual(entry.namespace,simulation);
    if(entry.namespace!=='struct.AdventureFieldPlan') continue;
    const field=JSON.parse(Buffer.from(entry.body,'base64'));
    entry.body=Buffer.from(JSON.stringify(pool.project(field))).toString('base64');
  }
  return {backgrounds:pool.redundant.length,pngBytes,duplicatePlans:fields.length,planBytes:saved-pngBytes};
}
