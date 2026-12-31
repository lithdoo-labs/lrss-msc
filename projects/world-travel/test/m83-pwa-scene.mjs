import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { canonical, setup, travel, ready } from './mob-pwa-shared.mjs';

export async function runM83PwaScene(t, { scope, reportFile, checkAvatar }) {
  const glyphEntry = canonical.content.find(e => e.namespace === 'group.effect.DamageGlyph' && e.key === 'incoming.violet');
  assert.ok(glyphEntry);
  const glyphs = Buffer.from(glyphEntry.body,'base64').toString().trim().split('\n').map(JSON.parse);
  assert.equal(glyphs.length,21);
  for (const row of glyphs) assert.ok(canonical.content.some(e => e.namespace === 'resource.Effect' && e.key === row.resource));
  const hit = canonical.content.find(e => e.namespace === 'struct.AdventureAvatarPlan' && e.key === 'feedback.hit');
  assert.equal(JSON.parse(Buffer.from(hit.body,'base64')).expression.name, 'hit');
  const { page, plans, pageErrors } = await setup(t, { ids: ['222010000','230040410'], keepHistory: false });
  assert.ok(plans.every(p => p.mobPlan.formatVersion === 2));
  assert.equal(await page.locator('ms-avatar > ms-action[name="alert"]').count(), 1);
  if (checkAvatar) await checkAvatar(page);
  await page.keyboard.press('KeyC');
  await page.waitForFunction(() => document.querySelector('ms-morph')?.getAttribute('data-render-state') === 'ready');
  await page.waitForFunction(() => !document.querySelector('ms-effect'));
  for (const [key,action] of [['KeyX','demolition'],['KeyV','snatch']]) {
    await page.keyboard.press(key);
    await page.waitForFunction(name => document.querySelector('ms-morph')?.getAttribute('action') === name, action);
    await page.waitForFunction(() => document.querySelector('ms-morph')?.getAttribute('action') === 'stand', null, {timeout:15000});
    await page.waitForFunction(() => !document.querySelector('ms-effect'));
  }
  await page.keyboard.press('KeyC');
  await page.waitForFunction(() => document.querySelector('ms-avatar')?.getAttribute('data-render-state') === 'ready');
  await page.waitForFunction(() => !document.querySelector('ms-effect'));
  await travel(page, 2); await ready(page);
  assert.equal(await page.locator('ms-mob').count(), plans[1].mobPlan.placements.length);
  await travel(page, 3); await ready(page);
  assert.equal(await page.locator('ms-mob').count(), plans[0].mobPlan.placements.length);
  if (checkAvatar) await checkAvatar(page);
  assert.deepEqual(pageErrors, []);
  const report = { scope, bundleId: canonical.bundleId,
    glyphs: 21, hitExpression: 'hit', alertDeclared: true, mapPlanVersion: 2, skills: ['C','X','V','C'],
    maps: plans.map(p => p.mapId), transitions: 2, pageErrors };
  const directory = new URL('../dist/m83-evidence/',import.meta.url); await mkdir(directory,{recursive:true});
  await writeFile(new URL(reportFile,directory), JSON.stringify(report,null,2)+'\n');
}
