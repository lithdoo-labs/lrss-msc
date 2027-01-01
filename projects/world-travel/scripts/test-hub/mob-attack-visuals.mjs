import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {attackVisualSources} from '../../systems/adventure-map/combat/mob/mob-attack-visuals.mjs';

export async function prepareAttackVisuals(heliosRoot, wanted) {
  const rows = new Map();
  const needed = attackVisualSources.filter(r => wanted.has(r.templateId));
  if (!needed.length) return rows;
  const {attacks} = JSON.parse(await readFile(join(heliosRoot, 'prairie.json')));
  for (const expected of needed) {
    const {templateId, action} = expected;
    const source = attacks[templateId];
    const row = {templateId, action};
    if (expected.scatter) {
      // The importer retains the original variant on every flattened frame.
      const variants = [];
      for (const [index, frame] of source.clips.effect.entries()) {
        assert.equal(frame.frame, String(index));
        if (frame.variant === String(variants.length)) variants.push(0);
        assert.equal(frame.variant, String(variants.length - 1));
        variants[variants.length - 1]++;
      }
      row.scatter = {...source.meta.effect, variants};
    } else row.rotatePeriod = source.meta.ball.rotatePeriod;
    assert.deepEqual(row, expected, 'unreviewed mob attack visual ' + templateId);
    rows.set(templateId, row);
  }
  return rows;
}
