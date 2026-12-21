import {equipmentGeometry} from '../../simulation/avatar/avatar-equipment.mjs';
import {requireContract} from '../../simulation/contracts/definitions.mjs';
import {freezeDeep} from '../../simulation/contact/mob-contract.mjs';
import {validateAvatarRenderData, validateMsActionData} from '../components/ms-avatar/src/avatar-render-data.mjs';
import {AVATAR_RENDER_LIMITS} from '../components/ms-avatar/src/limits.mjs';
import {prepareAvatarVisual} from '../projection/contact/body-visual-plan.mjs';
import {verifyRenderResources} from '../rendering/verify-render-resources.mjs';

/** Compile a full ms-avatar template, before any map turns it into host-catalog references. */
export function prepareEquippedAvatar(avatar, locomotionActions) {
  // World Travel's original locomotion table omits the explicit sit alias.
  const {node, locomotion} = structuredClone({node: avatar, locomotion: {sit: 'sit', ...locomotionActions}});
  requireContract(node?.tag === 'ms-avatar' && typeof node.key === 'string' && node.key.length &&
    Array.isArray(node.children) && node.children.length <= AVATAR_RENDER_LIMITS.maxActionChildren,
    'INVALID_EQUIPMENT_AVATAR');
  const {appearance, sprites, expressions} = validateAvatarRenderData(node.data);
  const keys = new Set([node.key]);
  const actions = Object.create(null);
  for (const child of node.children) {
    const name = child.attrs?.name;
    requireContract(child.tag === 'ms-action' && child.children?.length === 0 &&
      typeof child.key === 'string' && child.key.length && !keys.has(child.key) &&
      typeof name === 'string' && name.length && name.length <= AVATAR_RENDER_LIMITS.maxIdentifierLength &&
      Object.keys(child.attrs).length === 1 &&
      !Object.hasOwn(actions, name), 'INVALID_EQUIPMENT_ACTION');
    keys.add(child.key);
    actions[name] = validateMsActionData(child.data, appearance.zOrder, sprites.items).clip;
  }
  const geometry = equipmentGeometry(actions, locomotion);
  requireContract(Object.hasOwn(actions, 'alert') && Object.hasOwn(expressions, 'hit'), 'MISSING_CONTACT_FEEDBACK');
  // Bind a fresh rest pose. A template's previous animation clock and transient
  // opacity cannot be carried into a different equipment set.
  const {facing, expression} = node.attrs ?? {};
  requireContract(['left', 'right'].includes(facing) && Object.hasOwn(expressions, expression), 'INVALID_EQUIPMENT_POSE');
  node.attrs = {action: locomotion.stand, facing, expression, 'one-shot-enabled': 'true',
    'frame-index': '0', 'elapsed-ms': '0'};
  return freezeDeep({node, actions, locomotion, geometry, visual: prepareAvatarVisual(node)});
}

/** A retired body and its child keys must not be reused in the same render domain. */
export function projectAvatarBody(body, key, attrs, sceneEpoch) {
  const template = body.node;
  const data = template.data.presentation
    ? {...template.data, presentation: {sceneEpoch, bodyKey: key}} : template.data;
  return {...template, key, data, attrs: {...template.attrs, ...attrs},
    children: template.children.map((child, i) => ({...child, key: key + ':a' + i}))};
}

/** Both ports are supplied by the product. The loader never guesses the latest revision. */
export function createAvatarEquipmentLoader({resolve, readResource}) {
  requireContract(typeof resolve === 'function' && typeof readResource === 'function', 'INVALID_EQUIPMENT_LOADER');
  return async (reference, options) => {
    const record = await resolve(reference, {signal: options.signal});
    options.assertCurrent();
    requireContract(record?.id === reference.id && record.revision === reference.revision, 'UNKNOWN_AVATAR_EQUIPMENT');
    const body = prepareEquippedAvatar(record.avatar, record.locomotionActions);
    await verifyRenderResources(body.node, readResource, options);
    return Object.freeze({id: reference.id, revision: reference.revision, body});
  };
}
