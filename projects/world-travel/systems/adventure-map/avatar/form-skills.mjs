import {controlDenial} from '../../../../../src/simulation/skills/cast-admission.mjs';
import {validBrawlerRow, dragonTimes, uppercutTimes} from '../../../../../src/simulation/skills/brawler.mjs';
import {impactOffset} from '../../../../../src/simulation/skills/skill-timing.mjs';
import {PlayerSkillRegistry} from '../../../../../src/simulation/skills/skill-registry.mjs';

// GMS062 receiver timing candidates at speed 6. A wave has one line per target.
export const waveDeadlines = Array.from({length:6}, (_,i) =>
  1380 + impactOffset(i,0,{targetStepMs:70,targetCapMs:280,lineStepMs:0}));

/** Product-level bindings. An action can only be used by its owning body. */
export const FORM_ATTACKS = Object.freeze({
  '5001002': {form:'normal', action:'somersault', nodes:[360], extraReuseMs:160},
  '5001001': {form:'normal', action:'straight', nodes:[240], extraReuseMs:0},
  '5101003': {form:'normal', action:'doubleupper', nodes:uppercutTimes, extraReuseMs:0},
  '5101004': {form:'transform', action:'screw', nodes:[0], extraReuseMs:0, charge:{action:'alert'}},
  '5121001': {form:'super', action:'dragonstrike', nodes:dragonTimes, extraReuseMs:0},
  '5111006': {form:'transform', action:'shockwave', nodes:[waveDeadlines[0]], extraReuseMs:0},
  // Product timings at authored strike poses, after the 270 ms wind-up.
  '5121007': {form:'transform', action:'fist', nodes:[450,720,990,1260,1620,2070], extraReuseMs:800, offsets:[17,6,6,6,6,27]},
  '5121005': {form:'super', action:'snatch', nodes:[270], extraReuseMs:500},
  '5121004': {form:'super', action:'demolition', nodes:[0,300,690,1080,1380,1590,1800,2010], extraReuseMs:900},
});
export const FORM_BUTTONS = ['east','north','leftBumper','rightBumper'];
export const FORM_NAMESPACE = 'struct.AdventurePlayerSkillPlan';
export const FORM_KEY = 'travel.v1';

export function validateFormConfig(config) {
  const {forms,levels} = config;
  const same = (a,b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  const check = ok => { if (!ok) throw new TypeError('Invalid Travel skill bindings'); };
  check(config.formatVersion === 1 && same(Object.keys(forms), ['normal','transform','super']));
  check(same(Object.keys(levels), [...Object.keys(FORM_ATTACKS),'5111005','5121003']));
  for (const [id,level] of Object.entries(levels)) {
    const max = id.startsWith('500') || id.startsWith('510') || id === '5111005' || id === '5121003' ? 20 : 30;
    check(Number.isInteger(level) && level > 0 && level <= max);
  }
  check(levels['5111005'] === 20);
  for (const [name,form] of Object.entries(forms)) {
    check(same(Object.keys(form.bindings), FORM_BUTTONS));
    check(validBrawlerRow(name,form.bindings));
    if (name === 'normal') {
      check(same(Object.keys(form),['bindings']));
    } else {
      check(same(Object.keys(form),['bindings','enterSkill','morphId']));
      check(form.enterSkill === (name === 'transform' ? '5111005' : '5121003'));
      check(form.morphId === (name === 'transform' ? '1100' : '1101'));
    }
  }
  return config;
}

export function activeForm(plan, body) {
  if (!plan?.forms) return plan?.morph;
  return body.kind === 'avatar' ? plan.forms.normal :
    Object.values(plan.forms).find(form => form.morphId === body.morphId);
}

export function canUseFormCommand(command, {ready,travelPending,combat,attack}) {
  if (!ready || travelPending || controlDenial(command, !combat?.stun && !combat?.seal)) return false;
  if (command.kind !== 'attack') return true;
  return !attack?.state.error && !attack?.dispelledCast && !attack?.state.cast;
}

const bindings = new WeakMap();

export function bindTravelSkills(plan) {
  const registry = new PlayerSkillRegistry();
  const revision = plan.stamp ?? FORM_KEY;
  const attacks = Object.entries(plan.specs ?? FORM_ATTACKS).map(([id, spec]) => {
    const times = id === '5111006' ? [...new Set(waveDeadlines)] : spec.nodes;
    const rank = plan.attacks?.[id]?.level ?? plan.levels?.[id];
    registry.register({version:1, id, revision, form:spec.form, action:spec.action,
      ...(plan.attacks?.[id]?.summon && {summon:true}), ...(rank === undefined ? {} : {rank}), nodes:times.map(atMs=>({atMs,operation:'attack'}))});
    return {id, revision, form:spec.form};
  });
  // Raw controls can be checked before assembly. A packaged plan must supply actual clips.
  const raw = !plan.stamp && plan.levels;
  const actionsByForm = Object.fromEntries(Object.entries(plan.forms).map(([name, form]) =>
    [name, raw && !form.actions
      ? Object.values(FORM_ATTACKS).filter(spec=>spec.form===name).map(spec=>spec.action)
      : Object.keys(form.actions ?? {})]));
  const bound = registry.bindSet({version:1,id:plan.presetId ?? FORM_KEY,revision,attacks,summonBindings:plan.summonBindings,hero:plan.hero,enchant:plan.enchant,combo:plan.combo,teleport:plan.teleport,
    energy:plan.energy,darkSight:plan.darkSight,revealAttackId:plan.revealAttackId,shadowPartner:plan.shadowPartner,forms:plan.forms},
    {buttons:FORM_BUTTONS,actionsByForm});
  if (Object.isFrozen(plan)) bindings.set(plan,bound);
  return bound;
}

export function resolveSkillCommand(plan, body, button, status) {
  if (!FORM_BUTTONS.includes(button)) return null;
  const bound = bindings.get(plan) ?? bindTravelSkills(plan);
  const form = body.kind === 'avatar' ? 'normal' : bound.formForMorph(body.morphId);
  const command = bound.command(form,button,status);
  if (command.kind === 'enter') return {...command,target:plan.forms[command.target]};
  if (command.kind === 'attack' || command.kind === 'summon') return {kind:command.kind,skillId:command.skillId,...(command.repeatable===false && {repeatable:false})};
  return command;
}
