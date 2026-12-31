/** Export only admitted source bytes and the initial Free Market display. No product payload changes. */
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {dirname, join, relative, sep} from 'node:path';
import {sha256Hex} from '../../../../src/content/identity/hash.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';
import {createNpcRuntime} from '../../systems/adventure-map/npc/npc-runtime-state.mjs';
import {createNpcVisualAllocator} from '../../systems/adventure-map/npc/npc-visual-identity.mjs';
import {buildNpcProjection} from '../../systems/adventure-map/npc/npc-projection.mjs';
import {buildNpcRenderNodes} from '../../systems/adventure-map/npc/npc-render-tree.mjs';

export function initialDisplay(plan) {
  const sceneEpoch = 1;
  const scene = createNpcVisualAllocator().createScene(sceneEpoch);
  const visible = plan.placements.filter(p => !p.hidden).map(p => p.placementId);
  const {bindings} = scene.prepareBindings(visible);
  const projection = buildNpcProjection({plan, state: createNpcRuntime(plan), bindings, sceneEpoch, sequence: 0});
  const ranks = Object.fromEntries(projection.descriptors.map((d, i) => [d.placementId, i + 1]));
  return {sceneEpoch, planStamp: projection.planStamp, nodes: buildNpcRenderNodes(projection, ranks),
    orderKeys: projection.descriptors.map(d => ({key: d.binding.hostKey, orderKey: d.orderKey}))};
}

// Export the admitted hub and shared avatar inputs before Travel combines resources.
// Keep original keys and bodies. Neither maps outside the hub nor the physical
// layout of Travel's installation are inputs to the receiving game.
function sharedContent({content}, field, npc) {
  const id = ({namespace, key}) => namespace + '/' + key;
  const wanted = new Set([
    'struct.AdventureAvatarPlan/bootstrap', 'struct.AdventureAvatarPlan/feedback.hit',
    'struct.AdventureInitialAvatar/default', 'struct.AdventureFieldPlan/bootstrap',
    'struct.AdventurePlayerAttackPlan/m86.player-attack', 'struct.AdventurePlayerSkillPlan/travel.v1',
    'group.skill.Level/skill.5121003',
    'group.skill.MorphFrame/morph.1001', 'group.skill.VisualFrame/skill.5121004',
    'group.skill.VisualFrame/skill.5121005', 'group.effect.Frame/basic.Transform',
    'group.effect.Frame/basic.TransformOnLadder',
  ]);
  // Local WORLD_TRAVEL_AUDIO=off builds have no sound catalog.
  const audioKey = 'struct.AdventureAudioPlan/default';
  if (content.some(entry => id(entry) === audioKey)) wanted.add(audioKey);
  const plans = new Map();
  const frames = new Set();
  for (const entry of content) {
    if (!wanted.has(id(entry))) continue;
    const bytes = Buffer.from(entry.body, 'base64');
    if (entry.kind === 'record') plans.set(id(entry), JSON.parse(bytes));
    if (entry.kind === 'group') {
      const namespace = entry.namespace === 'group.effect.Frame' ? 'resource.Effect' : 'resource.Skill';
      // Morph groups also name unused actions whose images are never installed.
      for (const line of bytes.toString().trim().split('\n')) {
        const {resource} = JSON.parse(line);
        if (resource) frames.add(namespace + '/' + resource);
      }
    }
  }
  // Free Market's original player is replaced by the released avatar plan.
  for (const {resource} of collectRenderResources([field.root, npc.nodes])) {
    if (resource.namespace !== 'resource.Avatar') wanted.add(id(resource));
  }
  for (const {resource} of collectRenderResources([...plans.values()])) wanted.add(id(resource));
  const audio = plans.get(audioKey);
  const skills = plans.get('struct.AdventurePlayerSkillPlan/travel.v1');
  assert.ok(skills, 'Missing shared skill plan');
  for (const [name, index] of Object.entries(audio ? audio.skills : {})) {
    if (Object.hasOwn(skills.config.levels, name.replace(/^(hit|loop)/, ''))) wanted.add(id(audio.resources[index]));
  }
  const selected = content.filter(entry => wanted.delete(id(entry)) || frames.has(id(entry)));
  assert.equal(wanted.size, 0, 'Missing shared source entries: ' + [...wanted].join(', '));
  return selected;
}

export async function exportProductInput({productRoot, gameRoot, payloadPath, payloadSha256, viewStamp, logicalPayload}) {
  const hub = join(gameRoot, 'content/test-hub');
  const [bytes, reviewed] = await Promise.all([
    readFile(join(hub, 'free-market-field.json')), readFile(join(hub, 'admission.json'), 'utf8'),
  ]);
  const {fieldSha256, npcStamp} = JSON.parse(reviewed);
  assert.equal(sha256Hex(bytes), fieldSha256, 'reviewed Free Market source changed');
  // Retain the original UTF-8 bytes so the receiving build can repeat the field admission check.
  const fieldJson = bytes.toString('utf8'), field = JSON.parse(fieldJson);
  assert.equal(field.mapId, '910000000');
  assert.equal(field.npcPlan.compatibilityStamp, npcStamp, 'Free Market NPC plan changed');
  const npc = initialDisplay(field.npcPlan);
  const formatVersion = 1;
  const body = JSON.stringify({formatVersion, payloadSha256, viewStamp, fieldJson, npc});
  const path = join(dirname(payloadPath), 'free-market-input.json');
  await writeFile(path, body);
  const fromRoot = file => relative(productRoot, file).split(sep).join('/');
  const input = {pathBase: 'world-travel-root', payloadPath: fromRoot(payloadPath), payloadSha256,
    freeMarket: {formatVersion, path: fromRoot(path), sha256: sha256Hex(body), fieldSha256}};
  if (logicalPayload) {
    const file = join(dirname(payloadPath), 'boss-source-input.json');
    const source = JSON.stringify({formatVersion, payloadSha256, content: sharedContent(logicalPayload, field, npc)});
    await writeFile(file, source);
    input.bossSource = {formatVersion, path: fromRoot(file), sha256: sha256Hex(source)};
  }
  return input;
}
