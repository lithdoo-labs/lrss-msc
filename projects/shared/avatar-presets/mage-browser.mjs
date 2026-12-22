import assert from 'node:assert/strict';
import {resolve} from 'node:path';

const cases = {
  'ice-lightning': ['2211003/', '2211002/effect/', '2121005/summon/stand/', 'magic1', 'magic2'],
  'fire-poison': ['2111002/special/', '2111006/ball/', '2111003/tile/', 'magic3', 'shoot6'],
  'blaze-wizard': ['12101006/', '12111006/ball/', '12111005/tile/', 'magic5', 'firestrike'],
};

// Exercise the installed products through their actual controllers, after an offline role swap.
export async function checkMageButtons(page, button, stand, output, id) {
  const [primary, secondary, area, first, second] = cases[id];
  const summon = id === 'ice-lightning';
  const x = () => page.evaluate(() => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')));
  const initial = await x() > 500 ? 'left' : 'right';
  const directions = [initial, initial === 'left' ? 'right' : 'left'];
  // Photograph both directions before persistent areas can obscure the other casts.
  for (const persistent of [false, true]) for (const facing of directions) {
    const arrow = facing === 'left' ? 'ArrowLeft' : 'ArrowRight';
    // A newly equipped character can have the same idle pose as its predecessor.
    // Wait for the resumed simulation and an actual turn before admitting a cast.
    const elapsed = await page.locator('ms-world-item > ms-avatar').getAttribute('elapsed-ms');
    await page.waitForFunction(last => document.querySelector('ms-avatar')?.getAttribute('elapsed-ms') !== last, elapsed);
    await page.keyboard.down(arrow);
    try {
      await page.waitForFunction(direction => {
        const avatar = document.querySelector('ms-avatar');
        return avatar?.getAttribute('facing') === direction && avatar.getAttribute('action').startsWith('walk');
      }, facing, {timeout:5000});
    } finally {
      await page.keyboard.up(arrow);
    }
    await stand('stand1');
    const capture = async (key, path, count = 1, from = null, previous = null) => {
      await page.waitForFunction(({path, facing, count, from, previous}) => {
        const actor = document.querySelector('ms-avatar');
        if (actor.getAttribute('facing') !== facing) return false;
        const effects = [...document.querySelectorAll('ms-effect[visible=true]')].filter(e =>
          e._data?.clip?.frames[0].resource.key.startsWith('skill/' + path));
        if (effects.length !== count || effects.some(e => e.dataset.renderState !== 'ready')) return false;
        if (path === '2111003/tile/') {
          const fog = effects[0]._data.clip.particles;
          const canvas = effects[0].shadowRoot.querySelector('canvas');
          if (!fog?.mist || !fog.sprites.length || !canvas.width ||
              !canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some((v,i)=>i%4===3 && v)) return false;
        }
        if (previous !== null && previous === effects[0].getAttribute('world-x')) return false;
        if (from === null) return true;
        const host = actor.parentElement;
        return (Number(host.getAttribute('world-x')) - from) * (facing === 'left' ? -1 : 1) > 125 &&
          ['world-x','world-y'].every(k => Number(host.getAttribute(k)) === Number(effects[0].getAttribute(k)));
      }, {path, facing, count, from, previous}, {timeout:6000}).catch(async error => {
        const state = await page.evaluate(() => ({
          action:document.querySelector('ms-avatar')?.getAttribute('action'),
          facing:document.querySelector('ms-avatar')?.getAttribute('facing'),
          effects:[...new Set([...document.querySelectorAll('ms-effect[visible=true]')]
            .map(e => e._data?.clip?.frames[0].resource.key + ' ' + e.dataset.renderState))],
        }));
        throw new Error([id, facing, key, path, JSON.stringify(state)].join(' '), {cause:error});
      });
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
      await Promise.all([capture('E', 'Teleport/', 1, from), teleport()]);
      await stand('stand1');
      assert.ok(Math.abs(await x() - from) > 125);
      continue;
    }
    const previous = summon ? null : await page.evaluate(path => [...document.querySelectorAll('ms-effect[visible=true]')]
      .find(e => e._data?.clip?.frames[0].resource.key.startsWith('skill/' + path))?.getAttribute('world-x') ?? null, area);
    await button(3);
    if (!summon) {
      await stand(id === 'fire-poison' ? 'alert3' : 'flamegear');
      await stand('stand1');
    }
    await capture('N', area, 1, null, previous);
    if (summon) {
      await stand('stand1');
      await button(3);
      await page.waitForFunction(() => ![...document.querySelectorAll('ms-effect[visible=true]')]
        .some(e => e._data?.clip?.frames[0].resource.key.startsWith('skill/2121005/summon/')), null, {timeout:6000});
      await stand('stand1');
    }
  }
}
