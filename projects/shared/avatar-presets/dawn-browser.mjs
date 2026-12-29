import assert from 'node:assert/strict';

// Both free markets have no receivers. An accepted empty attack must keep
// Combo active at zero until a fresh North edge dismisses it.
export async function checkDawnButtons(page,button,pose) {
  const status=page.locator('wt-settings-launcher .buff,bb-settings-launcher .buff');
  await button(1);
  await pose('alert3');
  await pose('stand2');
  await button(3);
  await pose('alert4');
  await status.waitFor({state:'visible'});
  assert.equal(await status.getAttribute('aria-label'),'斗气集中 0 / 10');
  await pose('stand2');
  for (const [key,action] of [[4,'blade'],[5,'brandish2'],[1,'souldriver']]) {
    await button(key);
    await pose(action);
    await pose('stand2');
  }
  assert.equal(await status.getAttribute('aria-label'),'斗气集中 0 / 10');
  await button(3);
  await status.waitFor({state:'hidden'});
}
