/** Count metadata in local WT installations. No gameplay or map preparation. */
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';

for (const directory of process.argv.slice(2)) {
  const {bundleId, content} = await readInstalledBundle(directory);
  const maps = new Set(), changed = new Set(), frames = new Set();
  const features = new Map();
  function add(map, name, template) {
    changed.add(map);
    if (!features.has(name)) features.set(name, {maps: new Set(), templates: new Set()});
    const row = features.get(name);
    row.maps.add(map);
    if (template) row.templates.add(template);
  }
  for (const entry of content) {
    if (entry.namespace !== 'struct.AdventureFieldPlan' || entry.key === 'bootstrap') continue;
    const field = decodeEntry(entry), id = field.mapId;
    maps.add(id);
    for (const row of field.mobMotion ?? []) {
      add(id, row.action, row.templateId);
      for (const frame of row.clip.frames) frames.add(frame.resource.key);
    }
    for (const key of ['mobFirstAttack', 'mobGroundAttacks']) {
      for (const template of field[key] ?? []) add(id, key, template);
    }
    for (const row of field.mobVisualSlots ?? []) {
      for (const binding of row.bindings) add(id, 'mobVisualSlots', row.templateId + '/' + binding.sourceIndex);
    }
    for (const key of ['mobSuccessors', 'mobAreaBuff', 'mobPoison']) {
      if (field[key]) add(id, key);
    }
  }
  console.log({bundleId, entries: content.length, maps: maps.size, changed: changed.size, frames: frames.size});
  for (const [key, row] of features) console.log(key, row.maps.size, 'maps', [...row.templates].sort().join(','));
}
