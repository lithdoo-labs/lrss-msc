import {bindAvatarCatalog} from '../../../../../src/presentation/projection/avatar-catalog.mjs';
import {Handler} from '../../../../../src/simulation/orchestration/handler.mjs';
import {createAvatarEquipmentLoader} from '../../../../../src/presentation/appearance/avatar-equipment.mjs';
import {prepareAvatarPresentation} from '../../../../../src/presentation/appearance/avatar-loadout.mjs';
import {bindBossSkills} from './skill-runtime.mjs';
import {playerBodies} from './loadout.mjs';

const idle = () => ({form: 'normal', activeCast: null, repeatButton: null, elapsedMs: 0});

// The game session owns the player. Map hosts borrow it until the next successful publication.
export function createBossPlayer(content, timing) {
  const equipment = new Map(), sets = new Map();
  const readResource = ({namespace, key}, options) => content.resource('adventure', namespace, key, options);
  const handler = new Handler({
    avatarId: 'boss-battle-player', timing,
    loadEquipment: createAvatarEquipmentLoader({
      resolve: ref => equipment.get(ref.revision), readResource,
    }),
    loadSkills(ref, {equipment}) {
      const set = sets.get(ref.revision);
      return bindBossSkills(set, ({form}) => form === 'normal' ? equipment.body : set.forms[form]);
    },
    resetSkillState: idle,
    prepareLoadout({equipment, skills, body}) {
      const skillSet = sets.get(skills.revision);
      const bodyFor = playerBodies({skillSet}, equipment.body);
      return {
        body: {...(body ?? idle()), action: equipment.body.locomotion.stand},
        presentation: Object.freeze({equipment, forms: skillSet.forms}),
        combat: Object.freeze({bodyFor, bindings: skills}),
      };
    },
  });

  function guard() {
    const checkBody = handler.actor.guard(), {configuration} = handler.avatar;
    return () => {
      checkBody();
      if (configuration !== handler.avatar.configuration) throw new Error('STALE_AVATAR_CONFIGURATION');
    };
  }
  async function prepare(field, movement, choices, children, signal) {
    const {equipment: ref, skillSet, locomotionActions} = field;
    if (!ref || ref.id !== skillSet.id || ref.id !== (choices?.loadout ?? 'dragon-knight')) {
      throw new TypeError('Mismatched Boss Battle preset');
    }
    const avatar = field.root.children.find(n => n.key === field.player.nodeKey).children[0];
    equipment.set(ref.revision, {...ref, avatar, locomotionActions});
    sets.set(skillSet.revision, skillSet);
    const change = await handler.prepareAvatarConfiguration({
      equipment: ref, skills: {id: skillSet.id, revision: skillSet.revision},
      attributes: {speed: choices?.speed ?? 100, jump: choices?.jump ?? 100},
    }, {signal});
    const {presentation, combat} = handler.loadoutFor(change);
    // Reuse the compiled bindings across maps, but never the previous scene's node keys.
    const view = await prepareAvatarPresentation({
      root: field.root, children, playerKey: field.player.nodeKey,
      bodyKey: 'player:body:e' + field.sceneEpoch + (field.outfitKey ?? '') + ':normal', sceneEpoch: field.sceneEpoch,
      equipment: presentation.equipment, formResources: presentation.forms, readResource, movement, signal,
      assertCurrent: change.assertCurrent,
    });
    // Retain the normal outfit on the player host, even when a morph replaces its child.
    const scene = view.projection;
    const fieldRoot = scene.root; // Standalone map hosts consume full actions, not renderer references.
    const binding = {sceneEpoch:field.sceneEpoch, bodyKey:view.bodyKey};
    const world = scene.get(field.player.nodeKey);
    const [normal] = world.children;
    const bound = {...normal, data:{...normal.data, presentation:binding}};
    const catalog = bindAvatarCatalog({children:[{...world, data:{...world.data, presentation:binding},
      children:[bound]}]}, world.key, bound).children[0];
    scene.prepare({children:scene.root.children.map(n => n === world ? catalog : n)}).commit();
    change.assertCurrent();
    return {handler, change, combat, scene, fieldRoot, normalKey: view.bodyKey};
  }
  return {handler, prepare, guard, close: () => handler.close()};
}
