import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir, readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {output} from '../scripts/skill-content.mjs';
import {projectRoot, sha256} from '../scripts/content.mjs';
import {BEARER, INSTALLATION_ID, SCRIPT_PATH, launchChromium, openFieldPage,
  preparePresentation, startFieldServer} from '../../../src/presentation/components/ms-field/test/harness.mjs';

const components = resolve(projectRoot, '../../src/presentation/components');
const {avatar, clips, evidence, resources} = JSON.parse(await readFile(output));
const position = {'world-x': '300', 'world-y': '275', 'stack-rank': '1', visible: 'true'};
const actor = {key: 'player:preview', tag: 'ms-world-item', attrs: position,
  data: {actorVisualId: 'player:preview', anchor: 'feet', provenance: {sortKey: 0, layer: 0, zM: 0, controllerFlag: false}},
  children: [avatar]};
function scene(children) {
  return {tag: 'ms-scene-view', key: 'preview', attrs: {'camera-x': '0', 'camera-y': '0', visible: 'true'},
    data: {mapId: '910000000', pixelSnap: 'round'}, children};
}

test('MSC renders every spear pose and independent effect frame facing both ways', {timeout: 120000}, async t => {
  const index = new Map(resources.map(r => {
    const bytes = Buffer.from(r.body, 'base64');
    return [r.namespace + '\0' + r.key, {bytes, mime: r.mime, contentVersion: 'sha256:' + sha256(bytes)}];
  }));
  const scriptBytes = Buffer.concat(await Promise.all(['ms-skill-visual', 'ms-field'].map(name =>
    readFile(resolve(components, name, 'browser', name + '.browser.js')))));
  index.set('resource.Presentation\0ms-field/ms-field.browser.js',
    {bytes: scriptBytes, mime: 'text/javascript', contentVersion: 'sha256:' + sha256(scriptBytes)});
  const server = await startFieldServer({index, scriptBytes});
  t.after(() => server.close());
  const chromium = await launchChromium();
  t.after(() => chromium.close());
  const prepared = await preparePresentation({origin: server.origin, index,
    configPath: resolve(components, 'ms-field/presentation.json'), scriptPath: SCRIPT_PATH});
  const page = await openFieldPage(t, {chromium, origin: server.origin, prepared, installationId: INSTALLATION_ID,
    bearer: BEARER, viewport: {width: 600, height: 360}});
  const dir = resolve(projectRoot, '.work/skill-preview');
  await mkdir(dir, {recursive: true});
  await page.evaluate(root => window.__open(root), scene([actor]));
  await page.waitForSelector('ms-avatar[data-render-state="ready"]', {state: 'attached', timeout: 5000});

  // Select source frames directly. These checks never simulate cast admission or attack timing.
  const render = async (tag, key, name, frames) => page.evaluate(async ({tag, key, name, frames}) => {
    const el = document.querySelector(tag);
    const paint = () => new Promise(resolve => requestAnimationFrame(resolve));
    for (const facing of ['left', 'right']) {
      for (const [i, frame] of frames.entries()) {
        const set = {facing, 'frame-index': String(i), 'elapsed-ms': '0'};
        if (tag === 'ms-avatar') set.action = name;
        window.__update([{op: 'update', key, attrs: {set}}]);
        await paint();
        await paint();
        for (let n = 0; n < 120 && el.getAttribute('data-render-state') !== 'ready'; n++) await paint();
        const label = name + '/' + facing + '/' + i;
        if (el.getAttribute('data-render-state') !== 'ready') throw Error(label + ': ' + el.getAttribute('data-render-error'));
        const image = el.shadowRoot.querySelector('img');
        const surface = image ?? el.shadowRoot.querySelector('canvas');
        const style = getComputedStyle(surface);
        if (style.visibility !== 'visible' || style.display === 'none') throw Error('hidden ' + label);
        if (tag === 'ms-avatar') {
          if (el.dataset.action !== name || el.dataset.frame !== String(i)) throw Error('stale pose ' + label);
          const canvas = surface;
          const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          if (!pixels.some((v, idx) => idx % 4 === 3 && v)) throw Error('empty pose ' + label);
        } else {
          const mirror = facing !== el._data.clip.sourceFacing;
          const {width, height, origin, sourceX = 0, sourceY = 0} = frame;
          if (image) await image.decode();
          if (surface.width < width || surface.height < height || surface.width * surface.height > 4 * width * height ||
              surface.offsetWidth !== surface.width || surface.offsetHeight !== surface.height ||
              surface.style.left !== (mirror ? origin[0] - width : -origin[0]) + 'px' ||
              surface.style.top !== -origin[1] + 'px') throw Error('wrong effect bounds ' + label);
          // Standalone sprites use an image mirrored by CSS. Read that actual
          // source with its displayed transform, never the hidden canvas.
          let canvas = surface;
          if (image) {
            if (image.naturalWidth !== width || image.naturalHeight !== height ||
                image.width !== width || image.height !== height) throw Error('wrong sprite size ' + label);
            canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const draw = canvas.getContext('2d');
            draw.translate(width / 2, height / 2);
            if (style.transform !== 'none') {
              const {a,b,c,d,e,f} = new DOMMatrix(style.transform);
              draw.transform(a,b,c,d,e,f);
            }
            draw.drawImage(image, -width / 2, -height / 2);
          }
          // The clip can reuse a larger backing store. Verify the painted frame and all transparent margins.
          const ref = document.createElement('canvas');
          ref.width = canvas.width;
          ref.height = canvas.height;
          const ctx = ref.getContext('2d');
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(frame.png), c => c.charCodeAt(0))]));
          if (mirror) ctx.setTransform(-1, 0, 0, 1, width, 0);
          ctx.drawImage(bitmap, sourceX, sourceY, width, height, 0, 0, width, height);
          bitmap.close();
          const actual = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          const expected = ctx.getImageData(0, 0, ref.width, ref.height).data;
          // Repeated readbacks may move Chromium from GPU to CPU. Compare RGB
          // in premultiplied space with one rounding unit, keeping alpha exact.
          for (let i = 0; i < actual.length; i += 4) {
            const alpha = expected[i + 3];
            if (actual[i + 3] !== alpha) throw Error('wrong effect alpha ' + label);
            for (let c = i; c < i + 3; c++) {
              if (Math.abs(Math.round(expected[c]*alpha/255) - Math.round(actual[c]*alpha/255)) > 1)
                throw Error('wrong effect color ' + label);
            }
          }
        }
      }
    }
  }, {tag, key, name, frames});
  for (const name of [...evidence.actions, 'stand2']) {
    const clip = avatar.children.find(c => c.attrs.name === name).data.clip;
    await render('ms-avatar', avatar.key, name, clip.frames.map(() => ({})));
    await page.screenshot({path: resolve(dir, name + '.png'), clip: {x: 164, y: 136, width: 290, height: 192}});
  }
  for (const [name, clip] of Object.entries(clips)) {
    const effect = {key: 'effect', tag: 'ms-effect', children: [], data: {clip},
      attrs: {...position, 'frame-index': '0', 'elapsed-ms': '0', facing: 'left'}};
    await page.evaluate(root => window.__replace(root), scene([effect]));
    await render('ms-effect', effect.key, name, clip.frames.map(frame => ({
      ...frame, png:index.get(frame.resource.namespace + '\0' + frame.resource.key).bytes.toString('base64'),
    })));
  }
  // A contact sheet of selected source frames, independent of runtime hit/cast timing.
  const samples = [
    ['LT', '1311003', 'swingP1', 2, 'afterimage/spear/swingP1/2', 0, 112, 215],
    ['RT', '1311001', 'burster2', 2, 'effect1', 1, 492, 215],
    ['N', '1311006', 'alert3', 1, 'effect', 10, 195, 522],
    ['E', '1321003', 'rush', 1, 'effect', 3, 617, 522],
  ];
  const children = [];
  for (const [button, id, action, frame, track, index, x, y] of samples) {
    const player = structuredClone(actor);
    player.key = player.data.actorVisualId = 'actor:' + id;
    const body = player.children[0];
    body.key += ':' + id;
    for (const child of body.children) child.key += ':' + id;
    const facing = button === 'E' ? 'left' : 'right';
    Object.assign(body.attrs, {action, facing, 'frame-index': String(frame)});
    const coords = {'world-x': String(x), 'world-y': String(y), visible: 'true'};
    player.attrs = {...coords, 'stack-rank': String(children.length + 2)};
    children.push({tag: 'ms-effect', key: 'sample:' + id, children: [], data: {clip: clips[id + '/' + track]},
      attrs: {...coords, 'stack-rank': String(children.length + 1), facing, 'frame-index': String(index), 'elapsed-ms': '0'}}, player);
  }
  await page.setViewportSize({width: 800, height: 620});
  await page.evaluate(root => window.__replace(root), scene(children));
  await page.waitForFunction(() => document.querySelectorAll('ms-avatar[data-render-state=ready],ms-effect[data-render-state=ready]').length === 8);
  await page.evaluate(labels => {
    const stage = document.querySelector('ms-scene-view').shadowRoot.querySelector('.viewport');
    stage.style.background = '#121d30';
    const grid = document.createElement('div');
    grid.style.cssText = 'position:fixed;inset:0;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;z-index:100';
    for (const label of labels) {
      const cell = document.createElement('div');
      cell.style.cssText = 'padding:18px 24px;border:1px solid #2b3b52;color:#dcf3ff;font:600 18px Microsoft YaHei,sans-serif';
      cell.textContent = label;
      grid.append(cell);
    }
    document.body.append(grid);
  }, samples.map(([button, id]) => button + '   ·   ' + evidence.skills[id].text.name + '    ' + id));
  await page.screenshot({path: resolve(dir, 'overview.png')});
  assert.deepEqual(await page.evaluate(() => window.__presentationFailures), []);
  assert.deepEqual(page.__pageErrors, []);
});
