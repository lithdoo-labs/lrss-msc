import assert from 'node:assert/strict';
import {projectionHash} from '../../../../src/content/identity/hash.mjs';
import {prepareMobMotion} from './mob-motion.mjs';
import {prepareAreaBuff} from './mob-area-buff.mjs';
import {prepareVisualSlots} from './mob-visual-slots.mjs';
import {prepareAttackVisuals} from './mob-attack-visuals.mjs';
import {visualSlotStamps} from '../../systems/adventure-map/combat/mob/mob-visual-slot-stamps.mjs';
import {areaBuffMaps} from '../../systems/adventure-map/combat/mob/mob-area-buff.mjs';
import {prepareMobSuccessors} from '../mob-successors/build.mjs';
import {groundAttackIds} from '../../systems/adventure-map/combat/mob/ground-attack.mjs';
import {removalRows} from '../../systems/adventure-map/combat/mob/mob-removal.mjs';

// Keep the sealed regional plans untouched. The new fields are independently
// verified when the map is prepared, including on installations with packed PNGs.
export async function prepareMobAdditions({gameRoot, heliosRoot, victoriaRoot, fields, content}) {
  const wanted = new Set(fields.flatMap(f => f.mobPlan.templates.map(t => t.templateId)));
  const motion = await prepareMobMotion(gameRoot, heliosRoot, wanted, victoriaRoot);
  const attacks = await prepareAttackVisuals(heliosRoot, wanted);
  const successors = await prepareMobSuccessors({gameRoot, heliosRoot, fields, content});
  const poison = content.has('struct.AdventureMobSkillPlan/m10.deep-combat');
  const buff = heliosRoot && fields.some(f => areaBuffMaps.includes(f.mapId)) ? await prepareAreaBuff(heliosRoot) : null;
  const slots = heliosRoot && Object.keys(visualSlotStamps).some(id => wanted.has(id))
    ? await prepareVisualSlots(heliosRoot, content) : null;
  const resources = [...motion.resources, ...successors.resources, ...(buff?.resources ?? []), ...(slots?.resources ?? [])];
  return {
    resources,
    apply(field) {
      const ids = field.mobPlan.templates.map(t => t.templateId).sort();
      const changed = {};
      const visuals = ids.filter(id => attacks.has(id)).map(id => attacks.get(id));
      if (visuals.length) changed.mobAttackVisuals = visuals;
      if (slots) {
        const rows = ids.filter(id => slots.byTemplate.has(id)).map(id => slots.byTemplate.get(id));
        if (rows.length) changed.mobVisualSlots = rows;
      }
      if (buff && areaBuffMaps.includes(field.mapId)) changed.mobAreaBuff = buff.row;
      const mobMotion = ids.filter(id => motion.byTemplate.has(id)).map(id => motion.byTemplate.get(id));
      const mobFirstAttack = ids.filter(id => motion.proactive.has(id));
      const parents = new Set(field.mobPlan.placements.map(p => p.templateId));
      const mobSuccessors = ids.filter(id => parents.has(id) && successors.byTemplate.has(id)).map(id => successors.byTemplate.get(id));
      if (mobMotion.length) changed.mobMotion = mobMotion;
      if (mobFirstAttack.length) changed.mobFirstAttack = mobFirstAttack;
      if (mobSuccessors.length) changed.mobSuccessors = mobSuccessors;
      const mobGroundAttacks = groundAttackIds([...field.mobPlan.templates, ...mobSuccessors.flatMap(s => s.templates)]);
      if (mobGroundAttacks.length) changed.mobGroundAttacks = mobGroundAttacks;
      if (field.mobPlan.formatVersion === 5 && ids.length) {
        changed.mobDisplay = 2;
        if (field.mobPlan.placements.length) changed.mobPursuit = 2;
        const removal = removalRows(ids);
        if (removal.length) changed.mobRemoval = removal;
      }
      if (poison && ids.includes('4230201')) changed.mobPoison = '125/1';
      if (!Object.keys(changed).length) return field;
      assert.equal(field.mobPlan.formatVersion, 5, 'Mob additions require a reviewed skill map');
      return {...field, ...changed, hash:projectionHash({sourceFieldHash:field.hash, ...changed})};
    },
  };
}
