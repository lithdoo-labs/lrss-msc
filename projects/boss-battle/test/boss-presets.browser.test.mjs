import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve} from 'node:path';
import {projectRoot} from '../scripts/content.mjs';
import {playArena, selectBossSettings} from './play-arena.mjs';

test('saving a higher clock preset during the orb keeps the current seat HP until the next visit', {timeout: 300000}, async () => {
  const out = resolve(projectRoot, '.work/clock-preset-browser');
  await playArena({role: 'dragon-knight', out}, async ({page, move, arrived, errors}) => {
    await selectBossSettings(page, {clockHpPreset: 2});
    const hud = page.locator('bb-altar-status');
    const hp = () => hud.locator('.combat [role=progressbar]').getAttribute('aria-valuemax');
    const enter = async () => {
      await move(827);
      await page.keyboard.press('ArrowUp', {delay: 60});
      await arrived('220080001');
      await move(-540);
      await page.locator('bb-altar-status[data-stage="1"]').waitFor({state: 'attached'});
      assert.equal(await hp(), '16000');
    };
    const breakOrb = async () => {
      await page.keyboard.down('KeyV');
      try {
        await page.locator('bb-altar-status[data-stage="2"]').waitFor({state: 'attached', timeout: 105000});
      } finally { await page.keyboard.up('KeyV'); }
    };
    await enter();
    const before = await selectBossSettings(page, {clockHpPreset: 5});
    assert.equal(before.active.clockHpPreset, 2);
    await breakOrb();
    assert.equal(await hp(), '1150000');
    await move(-855);
    await page.keyboard.press('ArrowUp', {delay: 60});
    await arrived('910000000');
    await enter();
    await breakOrb();
    assert.equal(await hp(), '23000000');
    assert.deepEqual(errors, []);
  });
});

test('market → left → right → pair applies saved changes only between cave visits', {timeout: 150000}, async () => {
  const out = resolve(projectRoot, '.work/preset-browser');
  await playArena({role: 'dragon-knight', out}, async ({page, move, arrived, errors, screenshot}) => {
    const market = '910000000', cave = '230040420';
    const edit = values => selectBossSettings(page, values);
    const travel = async id => {
      await page.keyboard.press('ArrowUp', {delay: 60});
      await arrived(id);
    };
    const hud = page.locator('bb-altar-status');
    const enter = async count => {
      await move(1025);
      await travel(cave);
      await page.locator('bb-altar-status[data-phase=active]').waitFor({state: 'attached'});
      assert.equal(await page.locator('ms-mob').count(), 10 + count);
      assert.equal(await page.locator('bb-core-preload').count(), count);
      assert.equal(await page.locator('ms-world-item[visible=true] > ms-mob').count(), count);
    };
    const before = await edit({pianusHpDivisor: 36, pianusMode: 'left'});
    assert.equal(before.active.pianusMode, 'both');
    await enter(1);
    assert.equal(await hud.locator('header b').textContent(), '左鱼王');
    assert.equal(await hud.locator('output').textContent(), '666,667 / 666,667');
    await screenshot('left');
    const old = await edit({pianusHpDivisor: 1, pianusMode: 'right'});
    assert.equal(old.active.pianusMode, 'left');
    assert.equal(await hud.locator('output').textContent(), '666,667 / 666,667');
    const pending = await edit({});
    assert.equal(pending.active.pianusMode, 'left');
    assert.equal(pending.saved.pianusMode, 'right');
    await travel(market);
    await enter(1);
    assert.equal(await hud.locator('header b').textContent(), '右鱼王');
    assert.equal(await hud.locator('output').textContent(), '30,000,000 / 30,000,000');
    await screenshot('right');
    await travel(market);
    await edit({pianusMode: 'both'});
    await enter(2);
    assert.deepEqual(await hud.locator('.pair output').allTextContents(),
      ['24,000,000 / 24,000,000', '30,000,000 / 30,000,000']);
    await screenshot('pair');
    await travel(market);
    assert.deepEqual(errors, []);
  });
});
