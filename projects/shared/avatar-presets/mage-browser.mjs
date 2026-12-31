import assert from 'node:assert/strict';
import {resolve} from 'node:path';

const cases = {
  'ice-lightning': ['2211003/', '2211002/effect/', '2121005/summon/stand/', 'magic1', 'magic2'],
  'fire-poison': ['2111002/special/', '2111006/ball/', '2111003/tile/', 'magic3', 'shoot6'],
  'blaze-wizard': ['12101006/', '12111006/ball/', '12111005/tile/', 'magic5', 'firestrike'],
};

export async function checkMageSecondary(page, button, pose, output, id) {
  const [, path, , , action] = cases[id];
  await button(5);
  await pose(action);
  await page.waitForFunction(path => [...document.querySelectorAll('ms-effect[visible=true]')]
    .some(e => e._data?.clip?.frames[0].resource.key.startsWith('skill/' + path)), path, {timeout: 3500});
  await page.waitForTimeout(125);
  await page.screenshot({path: resolve(output, id + '-secondary.png')});
  await pose('stand1');
}

export async function checkMageNorth(page, button, pose, output, id, priorZones = 0) {
  await button(3);
  if (id !== 'ice-lightning') {
    await pose(id === 'fire-poison' ? 'alert3' : 'flamegear');
    await page.waitForFunction(([path, count]) => [...document.querySelectorAll('ms-effect[visible=true]')]
      .filter(e => e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith(path)).length === count,
      ['skill/' + cases[id][2], priorZones + 1], {timeout: 5000});
    await pose('stand1');
    await page.waitForTimeout(250);
    await page.screenshot({path: resolve(output, id + '-zone.png')});
    return;
  }

  const waitSummon = action => page.waitForFunction(action => {
    const hosts = [...document.querySelectorAll('ms-effect[visible=true]')].filter(e =>
      e._data?.clip?.frames[0].resource.key.startsWith('skill/2121005/summon/'));
    return action ? hosts.length === 1 && hosts[0].dataset.renderState === 'ready' &&
      hosts[0]._data.clip.frames[0].resource.key.includes('/' + action + '/') &&
      (!['summoned', 'die'].includes(action) || Number(hosts[0].getAttribute('frame-index')) >= 7) : !hosts.length;
  }, action, {timeout: 6500});
  const capture = async action => {
    await waitSummon(action);
    await page.screenshot({path: resolve(output, 'ice-' + action + '.png')});
  };
  await pose('alert2');
  await capture('summoned');
  await capture('stand');
  await page.keyboard.down('ArrowRight');
  try {
    await capture('move');
  } finally { await page.keyboard.up('ArrowRight'); }
  await button(3);
  await capture('die');
  await waitSummon(null);
  await pose('stand1');
}

// Exercise the installed products through their actual controllers, after an offline role swap.
export async function checkMageButtons(page, button, stand, output, id) {
  const [primary, secondary, area, first, second] = cases[id];
  const summon = id === 'ice-lightning';
  const x = () => page.evaluate(() => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')));
  const initial = await x() > 500 ? 'left' : 'right';
  const directions = [initial, initial === 'left' ? 'right' : 'left'];
  const placements = [];
  // Photograph both directions before persistent areas can obscure the other casts.
  // Finish the two ground casts moving right, away from the market's left ledge.
  for (const persistent of [false, true]) for (const facing of (persistent && !summon ? ['left','right'] : directions)) {
    const arrow = facing === 'left' ? 'ArrowLeft' : 'ArrowRight';
    // A newly equipped character can have the same idle pose as its predecessor.
    // Wait for the resumed simulation and an actual turn before admitting a cast.
    const elapsed = await page.locator('ms-world-item > ms-avatar').getAttribute('elapsed-ms');
    await page.waitForFunction(last => document.querySelector('ms-avatar')?.getAttribute('elapsed-ms') !== last, elapsed);
    await page.keyboard.down(arrow);
    try {
      await page.waitForFunction(({direction, firstX}) => {
        const avatar = document.querySelector('ms-avatar');
        if (avatar?.getAttribute('facing') !== direction || !avatar.getAttribute('action').startsWith('walk')) return false;
        // Separate the two casts by more than one mist column (400 / 6 px)
        // so the second cast always has uncovered particles.
        return firstX == null || Math.abs(Number(avatar.parentElement.getAttribute('world-x')) - firstX) >= 80;
      }, {direction:facing, firstX:placements[0]?.[0]}, {timeout:5000});
    } finally {
      await page.keyboard.up(arrow);
    }
    await stand('stand1');
    const capture = async (key, path, from = null) => {
      const zone = key === 'N' && !summon;
      const result = await page.waitForFunction(({path, facing, from, placements, zone}) => {
        const actor = document.querySelector('ms-avatar');
        if (actor.getAttribute('facing') !== facing) return false;
        const effects = [...document.querySelectorAll('ms-effect[visible=true]')].filter(e =>
          e._data?.clip?.frames[0].resource.key.startsWith('skill/' + path));
        if (effects.length !== (zone ? placements.length + 1 : 1) ||
            effects.some(e => e.dataset.renderState !== 'ready')) return false;
        if (path === '2111003/tile/') for (const effect of effects) {
          const fog = effect._data.clip.particles;
          const canvas = effect.shadowRoot.querySelector('canvas');
          if (!fog?.mist || !fog.sprites.length || !canvas.width ||
              !canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some((v,i)=>i%4===3 && v)) return false;
        }
        const host = actor.parentElement;
        if (zone) {
          // Match prior placements exactly, independent of DOM order. Only the
          // new anchor uses pixel precision against the separately sampled actor.
          const remaining = effects.slice();
          for (const [x,y] of placements) {
            const index = remaining.findIndex(e => e.getAttribute('world-x') === x && e.getAttribute('world-y') === y);
            if (index < 0) return false;
            remaining.splice(index, 1);
          }
          const [x,y] = ['world-x','world-y'].map(k => remaining[0].getAttribute(k));
          if (!x || !y || !Number.isFinite(+x) || !Number.isFinite(+y) ||
              Math.abs(x - host.getAttribute('world-x')) >= 1 || y !== host.getAttribute('world-y') ||
              placements.some(([oldX]) => oldX === x)) return false;
          return [x,y];
        }
        if (from === null) return true;
        return (Number(host.getAttribute('world-x')) - from) * (facing === 'left' ? -1 : 1) > 125 &&
          ['world-x','world-y'].every(k => Number(host.getAttribute(k)) === Number(effects[0].getAttribute(k)));
      }, {path, facing, from, placements, zone}, {timeout:6000}).catch(async error => {
        const state = await page.evaluate(() => ({
          action:document.querySelector('ms-avatar')?.getAttribute('action'),
          facing:document.querySelector('ms-avatar')?.getAttribute('facing'),
          effects:[...document.querySelectorAll('ms-effect[visible=true]')].map(e => [
            e._data?.clip?.frames[0].resource.key, e.dataset.renderState, e.getAttribute('world-x'), e.getAttribute('world-y')]),
        }));
        throw new Error([id, facing, key, path, JSON.stringify({placements,...state})].join(' '), {cause:error});
      });
      if (zone) placements.push(await result.jsonValue());
      await result.dispose();
      // Allow the primary spell to develop beyond its first wind-up frame.
      if (key === 'LB') await page.waitForTimeout(180);
      await page.screenshot({path:resolve(output, [id, facing, key].join('-') + '.png')});
    };
    if (!persistent) {
      for (const [index, key, pose, path] of [[4,'LB',first,primary], [5,'RB',second,secondary]]) {
        // Observe the short projectile and body independently from the input edge.
        if (id === 'fire-poison' && key === 'LB') {
          await button(index);
          for (const [action,frame,branch] of [['alert5',1,'prepare'],['magic3',0,'effect']]) {
            await page.waitForFunction(({action,frame,branch}) => {
              const body = document.querySelector('ms-avatar');
              return body?.getAttribute('action') === action && Number(body.getAttribute('frame-index')) === frame &&
                [...document.querySelectorAll('ms-effect[visible=true]')].some(e =>
                  e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/2111002/'+branch+'/'));
            },{action,frame,branch},{timeout:3500});
            if (facing === initial) await page.screenshot({path:resolve(output,'explosion-'+action+'.png')});
          }
          await capture(key,path);
        } else await Promise.all([stand(pose), capture(key, path), button(index)]);
        await stand('stand1');
      }
      const from = await x();
      const teleport = async () => {
        await page.keyboard.down(arrow);
        try {
          await button(1);
        } finally {
          await page.keyboard.up(arrow);
        }
      };
      await Promise.all([capture('E', 'Teleport/', from), teleport()]);
      await stand('stand1');
      assert.ok(Math.abs(await x() - from) > 125);
      continue;
    }
    if (!summon) {
      // The standing pose can start before braking has finished. Require the
      // same position across several ticks, including the controller poll.
      await page.waitForFunction(async () => {
        const actor = document.querySelector('ms-avatar'), host = actor.parentElement;
        const x = host.getAttribute('world-x'), elapsed = actor.getAttribute('elapsed-ms');
        await new Promise(resolve => setTimeout(resolve, 160));
        return actor.getAttribute('elapsed-ms') !== elapsed && host.getAttribute('world-x') === x;
      }, null, {timeout:5000});
    }
    await button(3);
    if (!summon) {
      await stand(id === 'fire-poison' ? 'alert3' : 'flamegear');
      await stand('stand1');
    }
    await capture('N', area);
    if (summon) {
      await stand('stand1');
      await button(3);
      await page.waitForFunction(() => ![...document.querySelectorAll('ms-effect[visible=true]')]
        .some(e => e._data?.clip?.frames[0].resource.key.startsWith('skill/2121005/summon/')), null, {timeout:6000});
      await stand('stand1');
    }
  }
  return placements.length;
}
