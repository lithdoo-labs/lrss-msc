import {checkCaptainCombat} from './captain-combat.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {build} from 'esbuild';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {effectBounds} from '../../../src/presentation/components/ms-skill-visual/src/ms-skill-visual.mjs';
import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {readProductInput} from '../../shared/avatar-presets/product-input.mjs';
import {avatarPage} from '../../shared/game-settings/avatar-page.mjs';
import {equipmentReference, sourceRoot} from '../../shared/avatar-presets/content.mjs';
import {output, travelPresetEntries} from '../scripts/build-avatar-presets.mjs';
import {decodeEntry} from '../scripts/test-hub/field-codec.mjs';
import {loadFormPlan, loadTravelLoadouts} from '../systems/adventure-map/presentation/combat/form-plan.mjs';
import {admitSkill, applyAdmission, createBodyActionState, advanceBodyAction, takeGrenadeCharge, tickMorph,
  prepareBodyArrival, cancelMagnet} from '../systems/adventure-map/avatar/avatar-body-action.mjs';
import {releaseCombo} from '../../../src/simulation/skills/dawn-warrior.mjs';
import {createMapRuntime, createMapInstanceAllocator} from '../systems/adventure-map/map/map-runtime-state.mjs';
import {createAttackFeedback, advanceAttackFeedback, commitAttackFeedback} from '../systems/adventure-map/combat/player/attack-feedback.mjs';
import {createAttackFeedbackProjection} from '../systems/adventure-map/presentation/combat/attack-feedback-projection.mjs';
import {planWorldRanks} from '../../../src/presentation/projection/world-rank-plan.mjs';
import {prepareSkillMap, loadSkillPlayer} from '../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {withFormAttacks} from '../systems/adventure-map/combat/player/player-attack-content-plan.mjs';
import {createAttackRandomSequence} from '../systems/adventure-map/combat/player/player-attack-random.mjs';
import {createAttackMapState, createPlayerAttackState, planPlayerAttack, beginPlayerAttack,
  stepPlayerAttackTick} from '../systems/adventure-map/combat/player/player-attack-state.mjs';
import {createSettings, settings} from '../systems/game-settings/settings.mjs';
import {finishBody} from '../../../src/simulation/skills/assassinate.mjs';
import {avatarExecutionWrites} from '../systems/adventure-map/avatar/avatar-execution-writes.mjs';
import {createPresentationState,applyAdmission as present,advancePresentation,presentationPhase}
  from '../systems/adventure-map/presentation/combat/skill-presentation.mjs';

const sourceReport = resolve(sourceRoot, '.work/source-build/out/source-build.json');
const {payload, source} = await readProductInput({sourceRoot, sourceReport});
const bootstrap = payload.content.find(e=>e.namespace==='struct.AdventureFieldPlan' && e.key==='bootstrap');
const field = decodeEntry(bootstrap);
const {skillStamp} = JSON.parse(Buffer.from(bootstrap.body, 'base64'));
const avatar = field.root.children.find(c=>c.key==='player:adventure').children[0];
const pack = JSON.parse(await readFile(output));
const records = Object.fromEntries(pack.entries.filter(e => e.namespace === settings.namespace)
  .map(e => [e.key, JSON.parse(Buffer.from(e.body, 'base64'))]));
const installed = Object.fromEntries(payload.content.filter(e => e.namespace === settings.namespace)
  .map(e => [e.key, JSON.parse(Buffer.from(e.body, 'base64'))]));
const {'preview-all': preview, ...additional} = records;
const {preview: installedPreview, ...playable} = installed;
const presets = {...playable, ...additional};
const resources = pack.entries.filter(e => e.kind === 'resource');
const keyOf = e => e.namespace + '/' + e.key;

test('Travel preset compilation has no imports from Boss Battle', async () => {
  const builder = await build({
    entryPoints: [resolve(sourceRoot, 'scripts/build-avatar-presets.mjs')],
    bundle: true, format: 'esm', platform: 'node', packages: 'external', write: false, metafile: true,
  });
  assert.doesNotMatch(JSON.stringify(builder.metafile.inputs), /boss-battle/);
});

test('Travel presets extend the verified payload without replacing its native outfit or skills', () => {
  assert.equal(pack.source, source.steps.product.payloadSha256);
  assert.deepEqual(Object.keys(presets).sort(), ['archer', 'bishop', 'blaze-wizard', 'brawler', 'captain', 'chief-bandit', 'dawn-warrior', 'dragon-knight', 'fire-poison',
    'hero', 'ice-lightning', 'marksman', 'night-lord', 'paladin', 'striker']);
  const {actor, forms, skills} = preview.brawler;
  assert.deepEqual(installed.preview.brawler, {actor, forms, skills, equipment:equipmentReference('brawler', avatar, presets.brawler.locomotionActions)});
  assert.deepEqual(installed.preview['dragon-knight'], preview['dragon-knight']);
  const keys = [...payload.content, ...pack.entries].map(keyOf);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(travelPresetEntries(payload, {presets, preview, resources}), pack.entries);
  for (const [id, {avatar, equipment, set, locomotionActions}] of Object.entries(presets)) {
    const menu = preview[id];
    assert.equal(set.id, id);
    assert.deepEqual(equipment, equipmentReference(id, avatar, locomotionActions));
    assert.deepEqual(menu.equipment, equipment);
    assert.deepEqual(menu.skillSet, {id, revision: set.revision});
    assert.equal(menu.actor.action, locomotionActions.stand);
    assert.deepEqual(menu.actor.clip, avatar.children.find(c => c.attrs.name === menu.actor.action).data.clip);
    assert.deepEqual(menu.actor.data.appearance, avatar.data.appearance);
    for (const {resource} of Object.values(avatar.data.sprites.pages)) {
      assert.equal(resource.key.startsWith('dragon-knight/'), id === 'dragon-knight');
    }
    for (const skill of Object.values(set.definitions)) assert.equal(menu.skills[skill.id].level, skill.rank);
    for (const [form, {bindings}] of Object.entries(menu.forms)) {
      assert.deepEqual(bindings, form==='energy' ? set.energy.bindings : set.forms?.[form].bindings ?? set.buttons);
    }
  }
  const first = payload.content.find(e => e.namespace === 'resource.Avatar' && e.key.startsWith('dragon-knight/'));
  const missing = {content: payload.content.filter(e => e !== first)};
  assert.throws(() => travelPresetEntries(missing, {presets, preview, resources}), /Missing preset resource/);
  const conflict = {content: [...payload.content, {...first, body: ''}]};
  assert.throws(() => travelPresetEntries(conflict, {presets, preview, resources}), /Preset conflict/);
});

test('Travel installs the selected outfits and keeps non-drawing accessories out of the sprite pages', () => {
  const outfits = {
    'bishop':{head:12003, body:2003, hair:34697, face:21031, weapon:1702155,
      cap:1002753, longcoat:1052275, shoes:1072189, eyeAcc:1022079},
    'hero':{head:12003, body:2003, hair:37050, face:21142, weapon:1412005,
      cap:1003233, cape:1102186, glove:1082249, longcoat:1051139, shoes:1072329, faceAcc:1012083, eyeAcc:1022044},
    'paladin':{head:12003, body:2003, hair:31680, face:21342, weapon:1322012,
      cap:1002747, coat:1042030, pants:1060187, shield:1092002, shoes:1072235},
    'archer':{head:12003, body:2003, hair:38650, face:21042, weapon:1452015,
      cap:1002597, coat:1041112, pants:1061067, shoes:1072258},
    'captain':{head:12000, body:2000, hair:30873, face:20014, weapon:1492018,
      longcoat:1050133, shoes:1072200, eyeAcc:1022019},
    'marksman':{head:12000, body:2000, hair:35506, face:20005, weapon:1702014,
      cap:1000161, coat:1042125, glove:1082249, pants:1062094, shoes:1072407, faceAcc:1012083, eyeAcc:1022044, earAcc:1032024, ring:1112116},
    'dawn-warrior':{head:12010, body:2010, hair:34455, face:21542, weapon:1402012,
      cap:1002970, longcoat:1053257, shoes:1072258, faceAcc:1012083},
  };
  assert.deepEqual(installedPreview.bishop.transparent, {eyeAcc:1022079});
  assert.deepEqual(installedPreview.marksman.transparent, {earAcc:1032024});
  assert.deepEqual(installedPreview.marksman.nameTag, {ring:1112116, style:17});
  assert.deepEqual(playable.marksman.nameTag, installedPreview.marksman.nameTag);
  for (const [id, parts] of Object.entries(outfits)) {
    const menu = installedPreview[id];
    assert.deepEqual(menu.parts, parts, id);
    assert.deepEqual(preview[id].parts, parts, id);
    const visible = Object.entries(parts).filter(([slot]) => slot !== 'ring' && !menu.transparent?.[slot]);
    const pages = Object.values(playable[id].avatar.data.sprites.pages).map(p => p.resource.key);
    assert.equal(pages.length, visible.length, id);
    for (const [slot, item] of visible) {
      assert.ok(pages.some(p => p.includes('/' + slot + '/' + String(item).padStart(8, '0') + '/')), id + '/' + slot);
    }
  }
});

test('Travel panel and subsystem build independently and preview all fifteen outfits in Chromium', async t => {
  const bundle = await build({
    entryPoints: ['game-settings.browser', 'subsystem'].map(name => resolve(sourceRoot, 'systems/game-settings', name + '.mjs')),
    bundle: true, format: 'iife', platform: 'browser', write: false, outdir: 'out', metafile: true,
  });
  assert.doesNotMatch(JSON.stringify(bundle.metafile.inputs), /boss-battle/);
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 460, height: 350}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('http://localhost/**', route => route.fulfill({contentType: 'text/html', body: '<!doctype html><body>'}));
  await page.goto('http://localhost/');
  await page.addScriptTag({path: resolve(sourceRoot, '../../src/presentation/components/ms-avatar/browser/ms-avatar.browser.js')});
  await page.addScriptTag({content: bundle.outputFiles.find(f => f.path.endsWith('game-settings.browser.js')).text});

  const images = new Set(collectRenderResources(preview).map(({resource}) => keyOf(resource)));
  const entries = [...payload.content, ...resources].filter(e => images.has(keyOf(e)));
  const {data} = await avatarPage(settings)({
    params: createSettings().panel('910000000'), content: {record: () => ({value: installed.preview})},
  });
  await page.evaluate(({entries, data}) => {
    window.events = [];
    const context = {
      resources: {async resource(db, ns, key, contentVersion) {
        const {body, mime} = entries.find(e => e.namespace === ns && e.key === key);
        return {bytes: Uint8Array.from(atob(body), c => c.charCodeAt(0)), mime, contentVersion};
      }},
      emitCustomEvent(name, data, route) { window.events.push({name, data, route}); },
    };
    localStorage.setItem('adventure-island:boss-battle:settings:v1', '{"loadout":"dragon-knight"}');
    const launcher = document.createElement('wt-settings-launcher');
    launcher.receiveRenderContext(context);
    const panel = document.createElement('wt-settings');
    panel.receiveRenderContext(context);
    panel.receiveRenderData(data);
    document.body.append(launcher, panel);
  }, {entries, data});
  const panel = page.locator('wt-settings');
  assert.equal(await panel.locator('h2').textContent(), '角色配置');
  assert.equal(await page.locator('wt-settings-launcher button').getAttribute('aria-label'), '角色配置');
  assert.deepEqual(await panel.locator('.title span').allTextContents(), ['职业', '移动速度', '跳跃力']);
  async function checkPreview(action, count) {
    await panel.locator('ms-avatar[action=' + action + '][data-render-state=ready]').waitFor({state: 'attached', timeout: 5000});
    await page.waitForFunction(count => {
      const icons = document.querySelector('wt-settings').shadowRoot.querySelectorAll('.skill canvas');
      return icons.length === count && [...icons].every(c =>
        c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v));
    }, count, {timeout: 5000});
    const hints = await panel.locator('.preview').evaluate(el =>
      [el.textContent,...Array.from(el.querySelectorAll('[title]'),node=>node.title)].join(' '));
    assert.doesNotMatch(hints,/\b[QVXYZB]\b/);
    if (count === 11 || count === 7) {
      const buttons = ['LB','RB','N','E'];
      assert.deepEqual(await panel.locator('.skill kbd').allTextContents(),Array(count===11?3:2).fill(buttons).flat());
      assert.equal(await panel.locator('.jump-hint').count(),0);
      assert.doesNotMatch(hints,/按住|松开|对应/);
      assert.match(await panel.locator('.skill:has(.off)').getAttribute('title'),/^N · (恢复普通|关闭能量)$/);
    }
  }
  await checkPreview('stand1', 11);
  assert.deepEqual(await panel.locator('.skill span:last-child').allTextContents(),[
    '百裂拳','升龙连击','超人变形','半月踢','碎石乱击','光速拳','超级变身','贯骨击','索命','金手指','恢复普通','潜龙出渊']);
  for (let i = 0; i < 3; i++) {
    await panel.locator('.next').first().click();
    await checkPreview('stand1', 4);
  }
  await panel.locator('.next').first().click();
  await checkPreview('stand1', 6);
  assert.deepEqual(await panel.locator('.skill span').allTextContents(),
    ['强化圣龙','快速移动','圣箭术','群体治愈','光芒飞箭','圣光']);
  await panel.locator('.next').first().click();
  await checkPreview('stand1', 4);
  assert.equal(await panel.locator('section.selected .value').textContent(), '神射手');
  assert.deepEqual(await panel.locator('.skill span').allTextContents(),['箭雨','箭扫射','飞龙冲击波','暴风箭雨']);
  await panel.locator('.next').first().click();
  await checkPreview('stand2', 4);
  assert.equal(await panel.locator('section.selected .value').textContent(),'箭神');
  assert.deepEqual(await panel.locator('.skill span').allTextContents(),['升龙弩','寒冰箭','冰凤凰','穿透箭']);
  await panel.locator('.next').first().click();
  await checkPreview('stand1', 4);
  assert.equal(await panel.locator('.skill[title*="影分身"]').count(),1);
  assert.match(await panel.locator('.skill[title*="三连"]').getAttribute('title'),/三连环光击破/);
  await panel.locator('.next').first().click();
  await checkPreview('stand1', 4);
  assert.match(await panel.locator('.skill[title*="敛财"]').getAttribute('title'),/金钱炸弹/);
  await panel.locator('.next').first().click();
  await checkPreview('stand1', 6);
  assert.equal(await panel.locator('.skill[title*="武装"]').count(),1);
  assert.equal(await panel.locator('.skill[title*="投弹"]').count(),1);
  await panel.locator('.next').first().click();
  await checkPreview('stand2', 8);
  assert.equal(await panel.locator('.skill[title*="恐慌"]').count(),1);
  assert.equal(await panel.locator('.skill[title*="虎咆哮"]').count(),1);
  assert.match(await panel.locator('.jump-hint').textContent(),/进阶斗气/);
  await panel.locator('.next').first().click();
  await checkPreview('stand1', 8);
  assert.equal(await panel.locator('.skill[title*="磁石"]').count(),2);
  assert.match(await panel.locator('.jump-hint').textContent(),/火.*冰.*雷.*圣.*解除/);
  await panel.locator('.next').first().click();
  await checkPreview('stand2', 8);
  assert.equal(await panel.locator('.skill[title*="气绝斧"]').count(),1);
  const charged = panel.locator('.group.charged .skill');
  assert.equal(await charged.filter({hasText: '解除斗气'}).getAttribute('title'), 'N · 解除斗气，保留稳如泰山');
  assert.equal(await charged.filter({hasText: '稳如泰山'}).getAttribute('title'), 'E · 稳如泰山 Lv.30');
  await panel.locator('.next').first().click();
  await checkPreview('stand1', 7);
  assert.deepEqual(await panel.locator('.skill span:last-child').allTextContents(),[
    '回马','升龙连击','开启能量','贯骨击','能量爆破','超能量','关闭能量','鲨鱼波']);
  await panel.locator('.next').first().click();
  await checkPreview('stand2', 4);
  await panel.locator('.next').first().click();
  await checkPreview('stand1', 11);
  const result = await page.evaluate(key => {
    const panel = document.querySelector('wt-settings');
    for (const button of ['down', 'left', 'down', 'left', 'start']) {
      panel.receiveRenderEvent({name: 'navigate', data: {button}});
    }
    document.querySelector('wt-settings-launcher').receiveRenderEvent({name: 'settings.persist', data: window.events.at(-1).data});
    panel.remove();
    return {events: window.events, travel: JSON.parse(localStorage.getItem(key)),
      boss: JSON.parse(localStorage.getItem('adventure-island:boss-battle:settings:v1'))};
  }, settings.storageKey);
  const values = {loadout: 'brawler', speed: 140, jump: 123};
  const route = {broadcast: 'top-frame', channel: 'travel.settings'};
  assert.deepEqual(result.events, [{name: 'settings.loaded', data: {values: {}}, route},
    {name: 'settings.save', data: {values}, route}]);
  assert.deepEqual(result.travel, values);
  assert.deepEqual(result.boss, {loadout: 'dragon-knight'});
  assert.deepEqual(errors, []);
});

async function installedRoles() {
  const content = {async record(_, namespace, key) {
    return {value:decodeEntry(payload.content.find(e=>e.namespace===namespace && e.key===key))};
  }};
  const base = await loadFormPlan(content, null, skillStamp, avatar, {});
  return loadTravelLoadouts(content, null, avatar, base);
}

test('Installed uppercuts retain a 120 ms tail and no additional wait on both normal bodies',async()=>{
  const roles=await installedRoles();
  for (const id of ['brawler','striker']) {
    const {plan}=roles[id], state=createPresentationState(1);
    const press=()=>admitSkill(state,{plan,button:'rightBumper',locomotion:'stand'});
    for (const start of [0,1140,2280]) {
      assert.equal(state.elapsedMs,start);
      const cast=press();
      assert.equal(cast.skillId,'5101003');
      assert.equal(cast.accepted,true);
      present(state,cast,plan);
      assert.equal(state.reuseDeadlineBySkill[cast.skillId],start+1140);
      assert.equal(state.effects.length,start ? 2 : 1);
      advancePresentation(state,{plan,deltaMs:1120});
      assert.equal(press().code,'busy');
      advancePresentation(state,{plan,deltaMs:20});
      assert.equal(state.effects[0].durationMs-state.effects[0].elapsedMs,120);
    }
  }
});

test('Striker changes all attacks immediately and keeps energy across maps without retaining a cast',async()=>{
  const {plan}=(await installedRoles()).striker;
  let state=createPresentationState(1);
  const press=button=>admitSkill(state,{plan,button,locomotion:'stand',movement:{grounded:true},facing:'right'});
  const slots=()=>['leftBumper','rightBumper','east'].map(key=>press(key).skillId);
  const normal=['5101002','5101003','15101003'], energy=['15101005','5121002','15111007'];
  assert.deepEqual(slots(),normal);
  const key=state.activeBody.key;
  present(state,press('north'),plan);
  assert.equal(state.activeBody.key,key);
  assert.deepEqual(slots(),energy);
  advancePresentation(state,{plan,deltaMs:60000});
  assert.equal(state.energy,true);
  assert.deepEqual(slots(),energy);
  assert.equal(presentationPhase(state,{plan,locomotion:'stand'}).effects.length,1);
  present(state,press('east'),plan);
  assert.equal(state.activeCast.body.action,'wave');
  assert.equal(press('north').code,'busy');
  state=prepareBodyArrival(state,createPresentationState(2));
  assert.equal(state.activeCast,null);
  assert.equal(press('east').code,'reuse');
  advancePresentation(state,{plan,deltaMs:1050});
  assert.deepEqual(slots(),energy);
  present(state,press('north'),plan);
  assert.deepEqual(slots(),normal);
  assert.equal(presentationPhase(state,{plan,locomotion:'stand'}).effects.length,0);
});

test('The four Dragon Strike plumes stay at their cast coordinates and outlast the body',async()=>{
  const {plan}=(await installedRoles()).brawler;
  for (const facing of ['left','right']) {
    const state=createPresentationState(4);
    const player={worldX:500,worldY:260,facing};
    const press=button=>present(state,admitSkill(state,{plan,button,locomotion:'stand',facing}),plan,{player});
    press('north');
    press('north');
    assert.equal(state.activeBody.morphId,'1101');
    press('east');
    assert.equal(state.activeCast.body.action,'dragonstrike');
    advancePresentation(state,{plan,deltaMs:1440,player:{...player,worldX:600}});
    assert.equal(state.activeCast,null);
    const tiles=presentationPhase(state,{plan,locomotion:'stand'}).effects.filter(e=>e.offsetX);
    assert.deepEqual(tiles.map(e=>e.origin.worldX),facing==='left'?[450,350,250,150]:[550,650,750,850]);
    advancePresentation(state,{plan,deltaMs:720});
    assert.equal(state.effects.length,0);
  }
});

test('Travel resolves the same gun and grenade rules against Orbis and Aqua Road geometry',async () => {
  const {plan} = (await installedRoles()).captain;
  const content = {async record(_, namespace, key) {
    return {value:decodeEntry(payload.content.find(e=>e.namespace===namespace && e.key===key))};
  }};
  const elapsed=[];
  for(const id of ['200010000','230030200']) {
    const {value:field}=await content.record(null,'struct.AdventureFieldPlan','map'+id);
    assert.equal(field.mapEnvironment.swim,elapsed.length);
    elapsed.push(await checkCaptainCombat(content,plan,field));
  }
  assert.ok(elapsed[1]>elapsed[0]);
});

test('Captain flag and all three flashes meet the firing muzzle in both directions',async () => {
  const {plan} = (await installedRoles()).captain;
  // CMS079 effect canvas origins, before registration to weapon 1492018.
  const samples = {
    leftBumper: [[90,9,6], [540,39,5]],
    rightBumper: [[90,84,32], [330,83,27], [570,83,27]],
  };
  for (const [button,frames] of Object.entries(samples)) for (const facing of ['left','right']) {
    const state = createPresentationState(1);
    const context = {plan,facing,locomotion:'stand'};
    const admission = admitSkill(state,{button,...context});
    assert.ok(admission.accepted);
    present(state,admission,plan,context);
    for (const [ms,x,y] of frames) {
      advancePresentation(state,{plan,deltaMs:ms-state.elapsedMs});
      const {frameIndex,effects:[effect]} = presentationPhase(state,context);
      assert.equal(frameIndex,1);
      assert.equal(effect.facing,facing);
      const frame = effect.clip.frames[effect.timing['frame-index']];
      const box = effectBounds({...effect.clip,frames:[frame]},facing);
      const anchorX = box.left + (facing==='left' ? x : frame.width-x);
      assert.deepEqual([anchorX,box.top+y],[facing==='left' ? -49 : 49,-25],button+' at '+ms);
    }
  }
  assert.deepEqual(plan.attacks['5210000'].effects.ball.clip.frames[0].origin,[16,8]);
  assert.deepEqual(plan.attacks['5201004'].effects.hit.clip.frames[0].origin,[28,32]);
});

test('Travel keeps the ship and the shared grenade while switching guns, including underwater',async () => {
  const {plan} = (await installedRoles()).captain;
  assert.deepEqual(installedPreview.captain,preview.captain);
  assert.equal(preview.captain.parts.weapon,1492018);
  const state=createPresentationState(1);
  const context={plan,facing:'right',locomotion:'stand'};
  const request=(button,extra)=>admitSkill(state,{button,...context,...extra});
  function press(button,extra) {
    const a=request(button,extra);
    assert.equal(a.accepted,true,a.code);
    present(state,a,plan,context);
    return a;
  }
  assert.equal(request('leftBumper').skillId,'5201004');
  assert.equal(request('rightBumper').skillId,'5210000');
  assert.equal(request('east',{locomotion:'jump'}).accepted,false);
  press('east',{locomotion:'swim'});
  assert.equal(state.activeBody.morphId,'1932000');
  assert.equal(state.morphRemainingMs,null);
  assert.equal(tickMorph(state,600000,context),false);
  assert.equal(request('leftBumper').skillId,'5221007');
  assert.equal(request('rightBumper').skillId,'5221008');
  assert.equal(request('leftBumper',{locomotion:'jump'}).accepted,false);
  assert.equal(request('leftBumper',{locomotion:'swim'}).accepted,true);
  assert.equal(press('north').kind,'charge');
  assert.equal(state.activeCast,null);
  assert.equal(presentationPhase(state,context).action,'stand');
  const gauge = () => presentationPhase(state,context).effects.find(e=>e.key.includes(':meter:'));
  assert.equal(gauge().clip.frames[0].resource.key,'skill/ui/KeyDownBar');
  assert.equal(gauge().effectClass,'status');
  assert.equal(gauge().timing['frame-index'],'0');
  assert.equal(request('leftBumper').code,'charging');
  advancePresentation(state,{deltaMs:1600});
  assert.equal(gauge().timing['frame-index'],'67');
  assert.equal(press('east').kind,'cancel');
  assert.equal(state.activeBody.kind,'avatar');
  const chargeMs=takeGrenadeCharge(state);
  assert.equal(chargeMs,1000);
  assert.equal(takeGrenadeCharge(state),undefined);
  assert.equal(press('north',{chargeMs}).skillId,'5201002');
  assert.equal(state.activeCast.body.durationMs,300);
  assert.deepEqual(['5210000','5221007','5221008'].map(id=>plan.attacks[id].lines),[3,4,1]);
  assert.deepEqual(plan.attacks['5201004'].stun,{chance:100,durationMs:4000});
  assert.equal(plan.attacks['5201004'].assaultRange,undefined);
});

test('Travel resolves five undead and a late Angel Ray even when both land in one tick', async () => {
  const {plan} = (await installedRoles()).bishop;
  const record = (_, ns, key) => ({value:decodeEntry(payload.content.find(e=>e.namespace===ns && e.key===key))});
  const area = record(null,'struct.AdventureFieldPlan','map220070200').value;
  const map = await prepareSkillMap(area.mobPlan);
  const contentPlan = withFormAttacks(await loadSkillPlayer({record},null,map),plan);
  const player = {worldX:0,worldY:0};
  for (const [near,impactMs] of [[274,820],[299,840]]) {
    let view = createAttackMapState({plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(Array(64).fill(42))});
    let state = createPlayerAttackState({map:view,contentPlan,sceneEpoch:1});
    const runtime = createMapRuntime(map,createMapInstanceAllocator(),{skillSeed:1,
      combatContext:{playerId:'player:adventure',playerSessionToken:'skills',sceneEpoch:1,contextRevision:0},
      attackRngState:view.attackRngState});
    let feedback = createAttackFeedback({contentPlan,runtime,sceneEpoch:1});
    const body = createBodyActionState(1);
    body.summon = {id:'2321003',serial:++body.castSerial};
    const far = view.mobs.find(m=>Number(m.templateId)===7130010);
    const targets = view.mobs.map((mob,i)=>{
      const action = map.placements[i].kind==='free'?'fly':'stand';
      const {left,right,top} = map.templates.find(t=>t.templateId===mob.templateId).contact.actions[action][0].mainRect;
      return {instanceId:mob.instanceId,action,frameIndex:0,facing:'left',
        worldX:mob===far ? near-left : -60-right,worldY:-35-top};
    });
    const press = button=>{
      const admission = admitSkill(body,{plan,button,locomotion:'stand',facing:'right'});
      assert.equal(admission.accepted,true);
      applyAdmission(body,admission,plan);
      if (button==='north') return;
      const selection = planPlayerAttack(state,view,body.activeCast,player,targets);
      assert.equal(selection.targets.length,button==='leftBumper' ? 1 : 5);
      const begin = beginPlayerAttack(state,body.activeCast,{ready:true,crossMapPreparing:false,selection});
      assert.ok(begin.accepted);
      state = begin.state;
    };
    press('leftBumper');
    const events = [];
    while (state.atMs<860) {
      if (state.atMs===200) press('north');
      if (state.atMs===800) {
        assert.equal(state.projectile.id,'2321007');
        press('rightBumper');
      }
      const tick = stepPlayerAttackTick(state,view,{sceneEpoch:1,mapGeneration:1,player,targets,
        atMs:state.atMs+20,eventSequence:state.eventSequenceFloor,numberSlots:0,cancel:null});
      assert.equal(tick.kind,'stepped',JSON.stringify(tick.state.error));
      if (impactMs===820 && tick.state.atMs===820) assert.deepEqual(tick.batches.map(b=>b.outcomes.length),[5,1]);
      feedback = advanceAttackFeedback(feedback,runtime,tick.state.atMs);
      for (const batch of tick.batches ?? [tick]) {
        // Mirror the target health and reaction counters published before feedback.
        for (const hit of batch.settlements) {
          const {combat} = runtime.mobs.find(m=>m.instanceId===hit.targetInstanceId);
          combat.skillHitCount = hit.countAfter;
          combat.reactionRemainingMs = 300;
        }
        feedback = commitAttackFeedback(feedback,runtime,batch);
      }
      events.push(...tick.outcomes);
      state = tick.state;
      view = tick.map;
      advanceBodyAction(body,{deltaMs:20});
    }
    assert.deepEqual(events.map(o=>[o.skillId,o.castSerial,o.committedAtMs]),
      [...Array(5).fill(['2301002',3,820]),['2321007',2,impactMs]]);
    assert.equal(events.at(-1).targetInstanceId,far.instanceId);
    assert.equal(feedback.lastSettledCastSerial,3);
    assert.equal(feedback.projectile,undefined);
    assert.deepEqual(feedback.numbers.map(n=>n.ageMs),[40,-10,-60,-110,-160,860-impactMs]);
    assert.deepEqual(feedback.hits.map(h=>h.ageMs),feedback.numbers.map(n=>n.ageMs));
    assert.equal(new Set(events.map(o=>o.eventId)).size,6);
    assert.equal(view.mobs.filter(m=>m.skillHitCount===1).length,6);
  }
});

test('Travel installs the same level 30 bow skills and all three Hurricane phases',async () => {
  const {plan}=(await installedRoles()).archer;
  const menu = installedPreview.archer;
  assert.deepEqual(menu,preview.archer);
  assert.equal(menu.parts.weapon,1452015);
  assert.deepEqual(plan.forms.normal.bindings,{leftBumper:'3111004',rightBumper:'3111006',north:'3121003',east:'3121004'});
  for (const id of Object.values(plan.forms.normal.bindings)) {
    assert.equal(menu.skills[id].level,30);
    assert.equal(plan.attacks[id].action,'shoot1');
    assert.deepEqual(plan.attacks[id].nodeTimesMs,[450]);
  }
  assert.equal(plan.attacks['3111006'].lines,4);
  const storm=plan.attacks['3121004'];
  assert.deepEqual([plan.effects['3121004'].durationMs,storm.effects.keydown.durationMs,storm.effects.keydownend.durationMs],[980,420,280]);
  assert.equal(storm.throwing.periodMs,120);
});

test('installed Strafe and Hurricane keep overlapping hits on one receiver independently ranked',async () => {
  const {plan} = (await installedRoles()).archer;
  const record = (_,ns,key) => ({value:decodeEntry(payload.content.find(e=>e.namespace===ns && e.key===key))});
  const map = await prepareSkillMap(record(null,'struct.AdventureFieldPlan','map200020000').value.mobPlan);
  const contentPlan = withFormAttacks(await loadSkillPlayer({record},null,map),plan);
  for (const [button,minimum] of [['rightBumper',4],['east',2]]) {
    let view = createAttackMapState({plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(Array(256).fill(42))});
    let state = createPlayerAttackState({map:view,contentPlan,sceneEpoch:1});
    const runtime = createMapRuntime(map,createMapInstanceAllocator(),{skillSeed:1,
      combatContext:{playerId:'player:adventure',playerSessionToken:'skills',sceneEpoch:1,contextRevision:0},
      attackRngState:view.attackRngState});
    const player = {worldX:0,worldY:0}, body = createBodyActionState(1);
    const targets = view.mobs.map((mob,i)=>({instanceId:mob.instanceId,action:map.placements[i].kind==='free'?'fly':'stand',
      frameIndex:0,facing:'left',worldX:i===0 ? 200 : 800,worldY:0}));
    const command = admitSkill(body,{plan,button,locomotion:'stand',facing:'right',movement:{grounded:true}});
    assert.equal(command.accepted,true);
    applyAdmission(body,command,plan);
    const selection = planPlayerAttack(state,view,body.activeCast,player,targets);
    state = beginPlayerAttack(state,body.activeCast,{ready:true,crossMapPreparing:false,selection}).state;
    const projection = createAttackFeedbackProjection(contentPlan);
    let feedback = createAttackFeedback({contentPlan,runtime,sceneEpoch:1}), peak=0;
    // Stop at the first overlapping window, before a third pulse can kill the target.
    while (state.atMs<1500 && peak<minimum) {
      const tick = stepPlayerAttackTick(state,view,{sceneEpoch:1,mapGeneration:1,player,targets,bowSerial:body.activeCast.serial,
        atMs:state.atMs+20,eventSequence:state.eventSequenceFloor,numberSlots:0,cancel:null});
      assert.equal(tick.kind,'stepped',JSON.stringify(tick.state.error));
      feedback = advanceAttackFeedback(feedback,runtime,tick.state.atMs);
      for (const batch of tick.batches ?? [tick]) {
        for (const hit of batch.settlements) {
          const {combat} = runtime.mobs.find(m=>m.instanceId===hit.targetInstanceId);
          combat.skillHitCount = hit.countAfter;
          combat.reactionRemainingMs = 300;
        }
        feedback = commitAttackFeedback(feedback,runtime,batch);
      }
      const {dynamics} = projection.project(feedback,runtime);
      planWorldRanks({staticUnits:[],dynamics});
      const hits = dynamics.filter(d=>feedback.hits.some(h=>h.key===d.key));
      assert.ok(hits.every(d=>d.orderKey.effectOrder[2]>0));
      peak = Math.max(peak,hits.length);
      state = tick.state;
      view = tick.map;
    }
    assert.ok(peak>=minimum,button+' peak '+peak);
  }
});

test('Travel keeps the crossbow bindings stable and prepares each attack and summon variant',async () => {
  const {plan}=(await installedRoles()).marksman;
  assert.deepEqual(installedPreview.marksman,preview.marksman);
  assert.equal(preview.marksman.parts.weapon,1702014);
  const ids=['3211004','3211003','3221005','3221001'];
  assert.deepEqual(plan.forms.normal.bindings,{leftBumper:ids[0],rightBumper:ids[1],north:ids[2],east:ids[3]});
  assert.ok(!plan.summonBindings);
  const [rise,ice,bird,pierce]=ids.map(id=>plan.attacks[id]);
  for(const [i,id] of ids.entries()){
    const attack=plan.attacks[id];
    assert.equal(preview.marksman.skills[id].level,30);
    assert.equal(attack.maxTargets,i===2 ? 4 : 6);
    assert.equal(attack.lines,1);
    assert.equal(attack.action,i===2 ? 'alert2' : 'shoot2');
    assert.deepEqual(attack.nodeTimesMs,[[670],[670],[0],[300]][i]);
  }
  assert.equal(rise.throwing.slots,36);
  assert.equal(ice.freezeMs,3000);
  const overlay=plan.effects[ids[1]].tracks.find(t=>t.clip.frames[0].resource.key.includes('/effect0/'));
  assert.deepEqual(overlay.clip.zoom,[null,{z0:100,z1:200}]);
  assert.deepEqual(overlay.alpha,[{a0:0},{a0:212,a1:64}]);
  assert.deepEqual(overlay.clip.frames.map(f=>[f.width,f.height,f.durationMs]),[[1,1,200],[75,81,200]]);
  assert.equal(new Set(overlay.clip.frames.map(f=>f.resource.key)).size,1);
  assert.equal(bird.freezeMs,2000);
  assert.equal(bird.summon.flight.height,60);
  assert.equal(bird.effects['summon/attack1'].durationMs,1830);
  assert.equal(bird.effects.hit.durationMs,1560);
  assert.equal(bird.effects.hit1.durationMs,780);
  assert.equal(pierce.effects.prepare.durationMs,1200);
  assert.equal(plan.effects.chargeBar.clip.frames[0].resource.key,'skill/ui/KeyDownBar');
  const frames=pierce.effects.prepare.clip.frames;
  assert.ok(frames.some(frame=>frame.sourceX>0 || frame.sourceY>0));
  for(const frame of frames) {
    assert.ok(frame.sourceX+frame.width<=frame.pageWidth);
    assert.ok(frame.sourceY+frame.height<=frame.pageHeight);
  }
  assert.equal(pierce.effects.keydown.durationMs,480);
  assert.equal(plan.specs[ids[3]].charge.action,'dash');
  for(let i=0;i<3;i++) {
    assert.equal(ice.effects['special'+i].durationMs,300);
    assert.ok(bird.effects['tile3221005/'+i]);
  }
  for(let i=0;i<6;i++) assert.equal(pierce.effects[i ? 'hit'+i : 'hit'].durationMs,600);
});

test('Travel installs the claw and star clips with shared mobility and Shadow Partner on North',async () => {
  const roles=await installedRoles();
  const {plan}=roles['night-lord'];
  assert.deepEqual(installedPreview['night-lord'],preview['night-lord']);
  assert.deepEqual(installedPreview['night-lord'].parts, {
    head:12000, body:2000, hair:64070, face:21001, weapon:1472297, cap:1002176, cape:1102088,
    coat:1042080, glove:1082255, pants:1062094, shoes:1072337, eyeAcc:1022020,
  });
  assert.deepEqual(plan.forms.normal.bindings,{leftBumper:'4121007',rightBumper:'4111005',north:'4111002',east:'4001003'});
  assert.deepEqual(plan.effects['4111002'].tracks.map(t=>[t.durationMs,t.relation]),[[1500,'after'],[935,'before']]);
  assert.deepEqual(plan.shadowPartner.poses.avenger,plan.shadowPartner.poses.swingO3);
  assert.deepEqual(plan.shadowPartner.poses.darksight,[plan.shadowPartner.poses.alert[0]]);
  assert.deepEqual(plan.flashJump,roles['chief-bandit'].plan.flashJump);
  assert.deepEqual(plan.darkSight,roles['chief-bandit'].plan.darkSight);
  assert.equal(plan.revealAttackId,undefined);
  assert.equal(plan.specs['4221001'],undefined);
  assert.deepEqual(plan.attacks['4121007'].effects.ball.clip.frames.map(f=>f.durationMs),[30,30]);
  assert.equal(plan.attacks['4111005'].effects.ball.clip.rotatePeriod,400);
  assert.deepEqual(plan.attacks['4121007'].nodeTimesMs,[364]);
  assert.deepEqual(plan.attacks['4111005'].nodeTimesMs,[583]);
  assert.deepEqual(plan.attacks['4121007'].effects.hit.clip.frames.map(f=>f.durationMs),[120,120,120]);
});

test('Travel blocks hidden dagger attacks but still casts Meso Explosion without a pile', async () => {
  const {plan} = (await installedRoles())['chief-bandit'];
  const menu = installedPreview['chief-bandit'];
  assert.deepEqual(menu,preview['chief-bandit']);
  assert.deepEqual(menu.parts, {
    head:12000, body:2000, hair:34700, face:21001, weapon:1332020, cap:1002485, cape:1102109,
    coat:1042082, pants:1061140, shield:1092020, shoes:1072330, eyeAcc:1022006,
  });
  assert.deepEqual(menu.forms.normal.bindings,{leftBumper:'4211002',rightBumper:'4201005',north:'4211006',east:'4001003'});
  assert.deepEqual(Object.values(menu.skills).map(s=>s.level).sort(),[20,20,20,30,30,30,30]);
  assert.equal(menu.skills['4221001'].name,'暗杀');
  assert.equal(plan.revealAttackId,'4221001');
  assert.deepEqual(plan.attacks['4221001'].nodeTimesMs,[692,1672]);
  assert.deepEqual(plan.attacks['4221001'].nodeLines,[3,1]);
  assert.deepEqual(plan.attacks['4221001'].finisher,
    {action:'assassinationS',atMs:1592,durationMs:366,distance:100,effectEndMs:600});
  assert.equal(plan.effects['finish4221001'].clip.frames.length,10);
  assert.deepEqual(plan.flashJump,{id:'4111006',rank:20,effectEndMs:600});
  assert.equal(menu.skills['4111006'].name,'二段跳');
  assert.deepEqual(plan.effects['4111006'].clip.frames.map(f=>f.durationMs), [120,120,120,120,120]);
  assert.deepEqual(plan.attacks['4211006'].nodeTimesMs,[611]);
  assert.equal(plan.blasts.length,9);
  assert.deepEqual(plan.attacks['4211002'].nodeTimesMs,[525]);
  assert.deepEqual(plan.attacks['4211002'].stun,{chance:80,durationMs:4000});
  assert.deepEqual(plan.attacks['4201005'].nodeTimesMs,[315]);
  assert.equal(plan.attacks['4201005'].lines,6);
  const body = createBodyActionState();
  const press = (button, locomotion='stand', fieldLimit=0) => admitSkill(body,{plan,button,locomotion,fieldLimit,facing:'right'});
  assert.equal(press('north').kind,'pickpocket');
  assert.equal(press('leftBumper','stand',2).code,'field-limit');
  for (const pose of ['jump','fall']) {
    assert.equal(press('leftBumper',pose).code,'ground-only');
    assert.equal(press('rightBumper',pose).accepted,true);
  }
  for (const button of ['leftBumper','rightBumper','east','north']) assert.equal(press(button,'climb').code,'climb');
  applyAdmission(body,press('east'),plan);
  advanceBodyAction(body,{deltaMs:100});
  assert.equal(body.activeCast,null);
  assert.equal(body.darkSightMs,199900);
  for (const key of ['leftBumper','rightBumper']) assert.equal(press(key).code,'hidden');
  applyAdmission(body,press('north'),plan);
  advanceBodyAction(body,{deltaMs:900});
  const empty = press('north');
  assert.equal(empty.kind,'attack');
  applyAdmission(body,empty,plan);
  assert.equal(body.activeCast.skillId,'4211006');
  assert.equal(body.darkSightMs,199000);
  assert.equal(body.pickpocketMs,0);
  assert.equal(press('north').code,'busy');
  advanceBodyAction(body,{deltaMs:body.activeCast.body.durationMs});
  applyAdmission(body,press('east'),plan);
  assert.equal(body.darkSightMs,0);
  assert.equal(press('rightBumper').accepted,true);
  assert.equal(body.activeCast,null);
  applyAdmission(body,press('east'),plan);
  advanceBodyAction(body,{deltaMs:200000});
  assert.equal(body.darkSightMs,0);
  assert.equal(body.activeCast,null);
});

test('Travel keeps the Assassinate swing at the origin and starts the second pose at the landing', async () => {
  const {plan} = (await installedRoles())['chief-bandit'];
  const state = createPresentationState(1);
  const player = {worldX:5,worldY:10};
  const context = {plan,locomotion:'stand',facing:'left',player};
  state.darkSightMs=1000;
  const request = admitSkill(state,{...context,button:'east',selectReveal:()=>({targets:['original']})});
  present(state,request,plan,context);
  advancePresentation(state,{deltaMs:1580,player});
  const finish = plan.attacks['4221001'].finisher;
  state.activeCast.body = {...finishBody(state.activeCast.body,finish),
    action:finish.action,clip:plan.actions[finish.action]};
  const landing = {worldX:-95,worldY:10,facing:'left'};
  avatarExecutionWrites(state,plan).advance(player,landing,finish);
  const phase = presentationPhase(state,context);
  assert.deepEqual([phase.action,phase.elapsedMs,phase.facing],['assassinationS',8,'left']);
  assert.deepEqual(phase.effects.map(e=>[e.skillId,e.origin.worldX,e.elapsedMs]),
    [['4221001',5,1600],['finish4221001',-95,8]]);
  advancePresentation(state,{deltaMs:360,player:landing});
  assert.equal(state.activeCast,null);
  assert.deepEqual(state.effects.map(e=>e.skillId),['finish4221001']);
  advancePresentation(state,{deltaMs:240,player:landing});
  assert.equal(state.effects.length,0);
});

test('Travel applies the installed dragon bindings, field restrictions and self-stun deadline', async () => {
  const roles = await installedRoles();
  const {plan} = roles['dragon-knight'];
  const body = createBodyActionState();
  const press = (button, locomotion='stand', fieldLimit=0) => admitSkill(body, {plan, button, locomotion, fieldLimit});
  assert.equal(press('east','stand',2).code,'field-limit');
  assert.equal(press('north','stand',2).accepted,true);
  for (const button of ['north','east']) {
    assert.equal(press(button,'jump').code,'ground-only');
    assert.equal(press(button,'fall').code,'ground-only');
  }
  for (const button of ['leftBumper','rightBumper']) assert.equal(press(button,'jump').accepted,true);
  for (const button of Object.keys(plan.forms.normal.bindings)) assert.equal(press(button,'climb').code,'climb');
  applyAdmission(body,press('north'),plan);
  advanceBodyAction(body,{deltaMs:1600});
  assert.equal(body.activeCast,null);
  assert.equal(press('east').code,'stunned');
  advanceBodyAction(body,{deltaMs:399});
  assert.equal(press('east').code,'stunned');
  advanceBodyAction(body,{deltaMs:1});
  assert.equal(press('east').skillId,'1321003');
  assert.equal(admitSkill(body,{plan:roles.brawler.plan, button:'north',locomotion:'stand'}).kind,'enter');
});

test('Travel switches all three sword buttons at zero, then spends one full Driver cast on a single Panic',async()=>{
  const {plan}=(await installedRoles())['dawn-warrior'];
  const menu=installedPreview['dawn-warrior'];
  assert.deepEqual(menu,preview['dawn-warrior']);
  assert.equal(menu.parts.weapon,1402012);
  assert.equal(menu.skills['1111008'].name,'虎咆哮');
  assert.equal(menu.skills['11110005'].name,'进阶斗气');
  assert.deepEqual(plan.attacks['1111008'].stun,{chance:95,durationMs:10000});
  assert.deepEqual(['11101004','11111004','11111006'].map(id=>{
    const {maxTargets,lines}=plan.attacks[id];
    return [maxTargets,lines];
  }),[[5,1],[3,2],[8,4]]);
  const body=createBodyActionState();
  const press=(button,repeat=false)=>admitSkill(body,{plan,button,repeat,locomotion:'stand',facing:'left'});
  const buttons=()=>['leftBumper','rightBumper','east'].map(key=>press(key).skillId);
  const off=['11001003','11001002','1111008'];
  const start=()=>{
    assert.deepEqual(buttons(),off);
    applyAdmission(body,press('north'),plan);
    assert.equal(press('north').code,'busy');
    advanceBodyAction(body,{deltaMs:360000});
    assert.equal(body.combo.orbs,0);
    assert.deepEqual(buttons(),['11101004','11111004','11111006']);
    assert.equal(press('north',true).code,'repeat');
  };
  start();
  assert.equal(press('north').kind,'endCombo');
  applyAdmission(body,press('north'),plan);
  assert.equal(body.activeCast,null);
  start();
  applyAdmission(body,press('east'),plan);
  const driver=body.activeCast;
  assert.equal(driver.body.action,'souldriver');
  body.combo=releaseCombo(body.combo,driver.dawn,8);
  assert.ok([1,2].includes(body.combo.orbs));
  advanceBodyAction(body,{deltaMs:driver.body.durationMs});
  const finish=press('north');
  assert.equal(finish.skillId,'11111002');
  assert.equal(finish.dawn.orbs,body.combo.orbs);
  applyAdmission(body,finish,plan);
  const {dawn,body:{durationMs}}=body.activeCast;
  advanceBodyAction(body,{deltaMs:dawn.atMs});
  body.combo=releaseCombo(body.combo,dawn,0);
  assert.equal(body.combo,null);
  assert.equal(press('east').code,'busy');
  advanceBodyAction(body,{deltaMs:durationMs-dawn.atMs});
  assert.deepEqual(buttons(),off);
});

test('Travel cycles permanent blunt charges, keeps Magnet on East and only carries its remaining cooldown', async () => {
  const {plan}=(await installedRoles()).paladin;
  const menu=installedPreview.paladin;
  assert.deepEqual(menu,preview.paladin);
  assert.deepEqual([menu.parts.weapon,menu.parts.shield],[1322012,1092002]);
  assert.deepEqual(plan.attacks['1211002'].stun,{chance:90,durationMs:4000});
  let body=createBodyActionState(1);
  const press=(button,opts={})=>admitSkill(body,{plan,button,locomotion:'stand',facing:'right',...opts});
  const apply=button=>{
    const request=press(button);
    assert.ok(request.accepted,request.code);
    applyAdmission(body,request,plan);
  };
  const tick=deltaMs=>advanceBodyAction(body,{deltaMs});
  const keys=()=>['leftBumper','rightBumper','east'].map(key=>press(key).skillId);
  const basic=['1001005','1001004','1221001'];
  assert.deepEqual(keys(),basic);
  assert.equal(press('east',{action:'up'}).accepted,false);
  for (const [id,branch] of [['1211004',2],['1211006',1],['1211008',3],['1221004',5]]) {
    assert.equal(press('north',{repeat:true}).code,'repeat');
    assert.equal(press('north',{locomotion:'climb'}).code,'climb');
    apply('north');
    assert.equal(body.activeCast.body.action,'alert4');
    assert.equal(press('north').code,'busy');
    tick(360000);
    assert.equal(body.enchant,id);
    assert.deepEqual(keys(),['1211002','1221009','1221001']);
    for (const button of ['leftBumper','rightBumper']) {
      apply(button);
      const {paladin,body:{durationMs}}=body.activeCast;
      assert.deepEqual([paladin.element,paladin.branch],[id,branch]);
      assert.ok(plan.attacks[paladin.id].effects['hit'+branch]);
      tick(durationMs);
      assert.equal(body.enchant,id);
    }
  }
  apply('east');
  tick(620);
  assert.equal(body.magnet.elapsedMs,620);
  assert.equal(plan.effects.chargeBar.clip.frames[0].resource.key,'skill/ui/KeyDownBar1');
  assert.equal(body.activeCast.elapsedMs,0);
  assert.equal(press('north').code,'busy');
  body=prepareBodyArrival(body,createBodyActionState(2));
  assert.equal(body.enchant,'1221004');
  assert.ok(!body.magnet && !body.activeCast);
  assert.equal(press('east',{action:'up'}).accepted,false);
  tick(1379);
  assert.equal(press('east').code,'reuse');
  tick(1);
  apply('east');
  tick(2300);
  assert.equal(body.magnet.elapsedMs,1000);
  cancelMagnet(body);
  assert.equal(press('east',{action:'up'}).accepted,false);
  assert.equal(press('north').kind,'endEnchant');
  apply('north');
  assert.equal(body.enchant,null);
  assert.deepEqual(keys(),basic);
});
