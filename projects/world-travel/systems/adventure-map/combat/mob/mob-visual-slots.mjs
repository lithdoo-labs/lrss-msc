import {canonicalJson} from '../../../../../../src/content/identity/canonical-json.mjs';
import {validateMobAppearance} from '../../../../../../src/presentation/components/ms-mob/src/validate.mjs';
import {permittedMobSkillImage} from '../../../../../../src/presentation/components/ms-skill-visual/src/mob-skill-permissions.mjs';
import {list, requireMob} from './mob-contract.mjs';
import {ordinaryBodyAppearance} from './mob-ordinary-attack-plan.mjs';
import {visualSlotStamps} from './mob-visual-slot-stamps.mjs';

const same = (a, b) => canonicalJson(a) === canonicalJson(b);
const imageKey = image => image.namespace + '/' + image.key;

function bind(template, row, catalog, images) {
  const {templateId, bindings, contact, alpha} = row;
  const skills = new Map(template.skillResources.map(image => [imageKey(image), image]));
  const body = ordinaryBodyAppearance(bindings[0].clips.body);
  for (const binding of bindings) {
    const {sourceIndex, skillId, level, clips} = binding;
    const ref = catalog.activeReferences.find(r => r.templateId === templateId && Number(r.sourceIndex) === sourceIndex);
    const def = catalog.definitions.find(d => d.skillId === skillId && d.level === level);
    // The frozen M8.6 catalog still excludes numerical settlement. Verify that
    // each approved visual belongs to this exact template, slot and level.
    requireMob(ref?.status === 'DISABLE' && ref.skillId === skillId && ref.level === level &&
      ref.action === binding.action && ref.sourceEffectAfter === binding.sourceEffectAfter &&
      ref.bodyDurationMs === binding.bodyDurationMs && def?.status === 'DISABLE' &&
      same(def.sourceFields, binding.sourceFields), 'visual slot differs from source catalog');
    requireMob(same(body, ordinaryBodyAppearance(clips.body)), 'conflicting skill1 bodies');
    for (const [name, clip] of Object.entries(clips)) for (const frame of clip.frames) {
      const {resource, width, height} = frame;
      const key = imageKey(resource), descriptor = {...resource, width, height};
      requireMob(!images.has(key) || same(images.get(key), descriptor), 'conflicting visual slot image');
      images.set(key, descriptor);
      if (name !== 'body') {
        requireMob(permittedMobSkillImage(frame), 'unreviewed visual slot effect');
        skills.set(key, descriptor);
      }
    }
  }
  // The other slot of both sharks and the butterfly already owns skill1.
  // Shared poses must never overwrite a different contact or targeting frame.
  if (template.actions.skill1) {
    requireMob(same(ordinaryBodyAppearance(template.actions.skill1), body) &&
      same(template.contact.actions.skill1, contact) && same(template.attack.alpha.skill1, alpha),
    'visual slot conflicts with original skill1');
  }
  const actions = {...template.actions, skill1:body};
  validateMobAppearance({mirroring:template.mirroring,
    actions:Object.fromEntries(Object.entries(actions).map(([k, a]) => [k, ordinaryBodyAppearance(a)]))},
  {ordinary:true, skillTemplate:templateId});
  const skillBindings = [...template.skillBindings, ...bindings].sort((a,b) => a.sourceIndex - b.sourceIndex);
  requireMob(skillBindings.every((b,i) => Number(b.sourceIndex) === i), 'invalid visual slot rotation');
  return {...template, actions, skillBindings, skillResources:[...skills.values()],
    contact:{...template.contact, actions:{...template.contact.actions, skill1:contact}},
    attack:{...template.attack, alpha:{...template.attack.alpha, skill1:alpha}}};
}

export async function withVisualSlots(plan, field, catalog, digest) {
  if (field.mobVisualSlots === undefined) return plan;
  const ids = plan.templates.map(t => t.templateId).filter(id => Object.hasOwn(visualSlotStamps, id)).sort();
  const rows = structuredClone(list(field.mobVisualSlots, ids.length));
  requireMob(ids.length && rows.length === ids.length && Array.isArray(catalog.activeReferences),
    'incomplete visual slots');
  const templates = [...plan.templates];
  const images = new Map(plan.preparedImages.map(image => [imageKey(image), image]));
  for (const [i, row] of rows.entries()) {
    const id = ids[i];
    requireMob(row?.templateId === id && await digest(row) === visualSlotStamps[id], 'unreviewed visual slot');
    const index = templates.findIndex(t => t.templateId === id);
    templates[index] = bind(templates[index], row, catalog, images);
  }
  return {...plan, templates, preparedImages:[...images.values()]};
}
