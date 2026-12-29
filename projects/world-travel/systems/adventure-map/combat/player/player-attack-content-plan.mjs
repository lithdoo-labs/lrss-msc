import {HERO,HERO_NUMBERS,HERO_MARKERS} from '../../../../../../src/simulation/skills/hero.mjs';
import {PALADIN,PALADIN_NUMBERS} from '../../../../../../src/simulation/skills/paladin.mjs';
import {DAWN_NUMBERS,DAWN_MARKERS} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
import { actionDuration } from "../../../../../../src/simulation/execution/action-state.mjs";
/** Immutable attack content only: no RNG, target selection, state or tick processing. */
import { isReviewedSkillPlayer,loadSkillPlayer } from "../mob/mob-skill-content.mjs";
import { freezeDeep, list, number, record, requireMob, stamp } from "../mob/mob-contract.mjs";
import { PLAYER_ATTACK_POLICY, M85_PLAYER_ATTACK_POLICY, assertAdoptedValue } from "./player-attack-policy.mjs";
import { contactRectFromPoints } from "../contact/contact-plan.mjs";
import { validateEffectData } from "../../../../../../src/presentation/components/ms-skill-visual/src/validate.mjs";
import { buildDamageGlyphPlan, validateDamageGlyphRows } from "../../presentation/combat/damage-glyph-plan.mjs";

export const PLAYER_ATTACK_PLAN_NAMESPACE = "struct.AdventurePlayerAttackPlan";
export const PLAYER_ATTACK_PLAN_KEY = "m84.player-attack";
export const M85_PLAYER_ATTACK_PLAN_KEY = "m85.player-attack";
import {GRENADE,GRENADE_LIMIT} from '../../../../../../src/simulation/skills/captain.mjs';
import {isFormPlan} from '../../presentation/combat/form-plan.mjs';
import {FORM_ATTACKS,waveDeadlines} from '../../avatar/form-skills.mjs';

const validated = new WeakSet();
export function withFormAttacks(base,plan) {
  if (!plan.forms) return base;
  requireMob(isReviewedSkillPlayer(base) && isFormPlan(plan) && base.compatibilityStamp === plan.baseStamp,
    'unverified player skill extension');
  const skills = {}, policies = {};
  for (const [id,attack] of Object.entries(plan.attacks)) {
    const {range,maxTargets} = attack;
    policies[id] = {range,maxTargets,nodeTimesMs:id === "5111006" ? [...new Set(waveDeadlines)] : attack.nodeTimesMs ?? FORM_ATTACKS[id].nodes};
    // The historical replay policy still owns the range and target limit.
    if (base.skills[id]) {
      const original = base.policy.skills[id];
      assertAdoptedValue({range,maxTargets,nodeTimesMs:original.nodeTimesMs},original);
    }
    skills[id] = {...base.skills[id],...attack};
  }
  // Bomb rows can overlap both the previous and the following six-hit cast.
  // The live PWA builds this shared catalog once with the initial outfit, then swaps presets.
  // Six rows of stun can overlap when the last impact leads the first by 100 ms.
  const paladin = Boolean(skills[PALADIN.blow]);
  const hero = Boolean(skills[HERO.coma]);
  // The combat catalog survives loadout changes. A player entering as Brawler
  // can then produce three overlapping six-target ice hits and one bird strike.
  const crossbowHits = skills['3221005'] ? 3*skills['3211003'].maxTargets + skills['3221005'].maxTargets : 0;
  const numberLimit = Math.max(hero ? HERO_NUMBERS : 0,paladin ? PALADIN_NUMBERS : 0,plan.combo ? DAWN_NUMBERS : skills['4211006'] ? 42 : skills['3121004'] ? 24 : plan.shadowPartner ? 36 : plan.summonBindings ? 16 : 8,...Object.values(skills).map(s => s.maxTargets * (s.lines ?? 1)));
  const extended = freezeDeep({...base,skills,numberLimit,...((plan.combo || paladin || hero) && {markerLimit:Math.max(plan.combo ? DAWN_MARKERS : 0,hero ? HERO_MARKERS : 0,paladin ? 6 * Math.ceil((4000+100)/800) : 0)}),
    hitCapacity:Math.max(plan.hitCapacity ?? 8,crossbowHits,(skills[GRENADE]?.maxTargets ?? 0) * GRENADE_LIMIT,hero ? HERO_NUMBERS : 0,paladin ? PALADIN_NUMBERS+6 : 0),basePolicy:base.policy,compatibilityStamp:plan.stamp,
    policy:{...base.policy,skills:policies}});
  validated.add(extended);
  return extended;
}

export async function loadPlayerAttackContentPlan(content, signal, formatVersion = 1, map) {
  if(formatVersion===3)return loadSkillPlayer(content,signal,map);
  requireMob([1, 2].includes(formatVersion), 'unsupported player attack version');
  const result = await content.record("adventure", PLAYER_ATTACK_PLAN_NAMESPACE, formatVersion === 2 ? M85_PLAYER_ATTACK_PLAN_KEY : PLAYER_ATTACK_PLAN_KEY, { signal });
  requireMob(result.value.formatVersion === formatVersion, 'player attack Content key/version mismatch');
  return validatePlayerAttackContentPlan(result.value);
}
const expectedClips = { "5121004": { hit: [23, 2070], mob: [3, 300] }, "5121005": { hit: [3, 270], mob: [3, 300] } };

export function validatePlayerAttackContentPlan(value) {
  if (validated.has(value) || isReviewedSkillPlayer(value)) return value;
  record(value, ["formatVersion", "compatibilityStamp", "policy", "skills", "glyphSourceVersion", "glyphs"]);
  requireMob([1, 2].includes(value.formatVersion), "unsupported attack content version"); stamp(value.compatibilityStamp);
  assertAdoptedValue(value.policy, value.formatVersion === 2 ? M85_PLAYER_ATTACK_POLICY : PLAYER_ATTACK_POLICY);
  stamp(value.glyphSourceVersion);
  validateDamageGlyphRows(list(value.glyphs, 21).map(glyph => {
    record(glyph.resource, ["namespace", "key", "contentVersion"]);
    requireMob(glyph.resource.namespace === "resource.Effect", "invalid outgoing glyph namespace");
    stamp(glyph.resource.contentVersion);
    return { ...glyph, resource: glyph.resource.key };
  }), "NoRed");
  record(value.skills, Object.keys(PLAYER_ATTACK_POLICY.skills));
  for (const [skillId, skill] of Object.entries(value.skills)) {
    record(skill, ["levelSourceVersion", "visualSourceVersion", "level", "sourceFacing", "range", "maxTargets", "effects"]);
    stamp(skill.levelSourceVersion); stamp(skill.visualSourceVersion);
    requireMob(skill.level === 30 && skill.sourceFacing === "left", "invalid attack source level/facing");
    assertAdoptedValue(skill.range, PLAYER_ATTACK_POLICY.skills[skillId].range);
    requireMob(skill.maxTargets === PLAYER_ATTACK_POLICY.skills[skillId].maxTargets, "source target count mismatch");
    record(skill.effects, ["hit", "mob"]);
    for (const [name, effect] of Object.entries(skill.effects)) {
      record(effect, ["durationMs", "clip"]); validateEffectData({ clip: effect.clip });
      record(effect.clip, ["sourceFacing", "playback", "frames"]); record(effect.clip.playback, ["mode"]);
      const [count, duration] = expectedClips[skillId][name];
      requireMob(effect.clip.sourceFacing === "left" && effect.clip.playback.mode === (name === "hit" ? "hold" : "loop"), "invalid target effect playback");
      requireMob(effect.clip.frames.length === count && effect.durationMs === duration
        && actionDuration(effect.clip) === duration, "target effect timeline changed");
      for (const [index, frame] of effect.clip.frames.entries()) {
        record(frame.resource, ["namespace", "key", "contentVersion"]);
        number(frame.durationMs, 1, 60000, true);
        requireMob(frame.resource.namespace === "resource.Skill"
          && frame.resource.key === `skill/${skillId}/${name === "hit" ? "hit/0" : "mob"}/${index}`, "target effect identity mismatch");
      }
    }
  }
  const owned = freezeDeep(structuredClone(value)); validated.add(owned); return owned;
}

/** Caller supplies exact source-group versions and actual image identities. */
export function derivePlayerAttackContent({ levels, visuals, sourceVersions, resourceFor, glyphRows, glyphSourceVersion, formatVersion = 1 }) {
  requireMob([1, 2].includes(formatVersion), 'unsupported player attack version');
  const skills = {};
  for (const skillId of Object.keys(PLAYER_ATTACK_POLICY.skills)) {
    const rows = list(levels[skillId], 30);
    const selected = rows.filter(row => row.level === 30);
    requireMob(selected.length === 1, "attack requires unique source level 30");
    const props = selected[0].properties;
    const effects = {};
    for (const name of ["hit", "mob"]) {
      const path = name === "hit" ? "hit/0" : "mob";
      const frames = visuals[skillId].filter(row => row.path === path).sort((a, b) => Number(a.frame) - Number(b.frame)).map((row, index) => {
        requireMob(row.frame === String(index), "missing/duplicate target effect frame");
        const image = resourceFor(row.resource, "resource.Skill");
        requireMob(image && image.width === row.width && image.height === row.height, "target effect image missing/size mismatch");
        number(row.properties?.delay, 1, 60000, true);
        return { durationMs: row.properties.delay, width: row.width, height: row.height, origin: row.properties.origin,
          resource: { namespace: "resource.Skill", key: row.resource, contentVersion: image.contentVersion } };
      });
      effects[name] = { durationMs: actionDuration({frames}),
        clip: { sourceFacing: "left", playback: { mode: name === "hit" ? "hold" : "loop" }, frames } };
    }
    skills[skillId] = { levelSourceVersion: sourceVersions[skillId].level, visualSourceVersion: sourceVersions[skillId].visual,
      level: 30, sourceFacing: "left", range: contactRectFromPoints(props.lt, props.rb), maxTargets: props.mobCount, effects };
  }
  const glyphs = buildDamageGlyphPlan(glyphRows, key => {
    const row = glyphRows.find(r => r.resource === key), image = resourceFor(key, "resource.Effect");
    requireMob(image && image.width === row.width && image.height === row.height, "outgoing glyph image missing/size mismatch");
    return image.contentVersion;
  }, "NoRed");
  return { formatVersion, policy: formatVersion === 2 ? M85_PLAYER_ATTACK_POLICY : PLAYER_ATTACK_POLICY, skills, glyphSourceVersion, glyphs };
}
