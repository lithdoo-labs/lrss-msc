import {requireContract} from '../../simulation/contracts/definitions.mjs';
import {avatarActionFor} from '../../simulation/avatar/avatar-equipment.mjs';
import {validateFieldTree} from '../components/ms-field/src/validate.mjs';
import {createSceneProjection} from '../projection/scene-projection.mjs';
import {verifyRenderResources} from '../rendering/verify-render-resources.mjs';
import {projectAvatarBody} from './avatar-equipment.mjs';

/** Prepare a detached player projection. The product supplies its ranked effect nodes
 * and any off-tree clips (e.g. a second form). No live scene is edited here. */
export async function prepareAvatarPresentation({
  root, children = root.children, playerKey, bodyKey, sceneEpoch, equipment, movement,
  formResources, readResource, signal, assertCurrent,
}) {
  assertCurrent();
  const player = children.find(node => node.key === playerKey);
  const current = root.children.find(node => node.key === playerKey);
  requireContract(current && player?.tag === 'ms-world-item' && player.children.length === 1 &&
    ['ms-avatar', 'ms-morph'].includes(player.children[0].tag) &&
    typeof bodyKey === 'string' && bodyKey.length && current.children[0]?.key !== bodyKey, 'INVALID_LOADOUT_TARGET');
  const {body} = equipment;
  const action = avatarActionFor(movement, body.locomotion);
  const node = projectAvatarBody(body, bodyKey, {action, facing: movement.facing}, sceneEpoch);
  const attrs = {...player.attrs, 'world-x': String(movement.worldX), 'world-y': String(movement.worldY)};
  const host = {...player, attrs, children: [node]};
  // Commit only to a private projection. Publishing the loadout swaps its entire index
  // with the combat plan; no fallible scene commit remains after the renderer accepts.
  const projection = createSceneProjection(root);
  const batch = projection.prepare({children: children.map(child => child === player ? host : child)});
  const check = validateFieldTree(batch.root);
  if (!check.ok) throw new TypeError('Invalid loadout scene: ' + check.detail);
  // The equipment loader already admitted the avatar atlas. Skip map scenery and NPCs.
  const effects = batch.root.children.filter(child => child.tag === 'ms-effect');
  await verifyRenderResources({effects, formResources}, readResource, {signal, assertCurrent});
  batch.commit();
  return Object.freeze({projection, edits: batch.edits, nodes: batch.nodes, bodyKey, action});
}
