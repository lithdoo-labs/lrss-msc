import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { worldTravelRoot } from '../../../../../tests/helpers/world-travel-fixture.mjs';
import { launchChromium } from '../../cms-actor/test/harness.mjs';
import { validateFieldTree } from '../../ms-field/src/validate.mjs';
import { validateDamageNumberData } from '../src/damage-number-contract.mjs';
import { layoutDamageGlyphs } from '../src/damage-number-layout.mjs';

const archive = join(worldTravelRoot, 'content/[FSDB]adventure');
const images = {};
async function loadDigits(name) {
  const rows = await readFile(join(archive, '[group]effect.DamageGlyph', name + '.jsonl'), 'utf8');
  return Promise.all(rows.trim().split(/\r?\n/).map(async line => {
    const row = JSON.parse(line), key = row.resource;
    const bytes = await readFile(join(archive, '[resource]Effect', key + '.png'));
    images[key] = bytes.toString('base64');
    const contentVersion = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    return { ...row, resource: { namespace: 'resource.Effect', key, contentVersion } };
  }));
}
const families = await Promise.all(['outgoing.red', 'incoming.violet'].map(loadDigits));
const attrs = { 'world-x': '200', 'world-y': '100', 'stack-rank': '1', visible: 'true', 'elapsed-ms': '0' };
const layout = (amount, plan) => layoutDamageGlyphs({
  sceneEpoch: 1, eventId: 'hit', kind: amount === 0 ? 'miss' : 'damage', amount,
  jitter: amount === 0 ? [] : Array.from(String(amount), (_, i) => i % 2),
}, plan);

test('both damage families fit one to six digits in a single field node and keep MISS separate', () => {
  for (const plan of families) {
    for (const amount of [1, 10, 999, 2000, 4000, 12345, 100000, 123456, 999999]) {
      const data = layout(amount, plan);
      assert.equal(data.glyphs.map(g => g.resource.key.at(-1)).join(''), String(amount));
      assert.equal(data.bounds.left, -Math.trunc(data.bounds.width / 2));
      const child = { key: 'number', tag: 'ms-damage-number', attrs, data, children: [] };
      const tree = { key: 'scene', tag: 'ms-scene-view', data: { mapId: '1', pixelSnap: 'round' },
        attrs: { 'camera-x': '0', 'camera-y': '0', visible: 'true' }, children: [child] };
      assert.equal(validateFieldTree(tree).ok, true);
    }
    const six = layout(999999, plan);
    assert.equal(six.bounds.width, 145);
    for (const n of [1000000, -1, 2.5, NaN]) assert.throws(() => layout(n, plan), /amount/);
    assert.throws(() => validateDamageNumberData({ ...six, glyphs: [...six.glyphs, six.glyphs[0]] }), /count/);
    assert.throws(() => validateDamageNumberData({ ...six, bounds: { ...six.bounds, width: 146 } }), /integer/);
    const miss = layout(0, plan);
    assert.throws(() => validateDamageNumberData({ ...miss, glyphs: [...miss.glyphs, ...miss.glyphs] }), /MISS/);
  }
});

test('Chromium paints six complete digits with repeated PNGs in red and violet', async t => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: await readFile(new URL('../browser/ms-skill-visual.browser.js', import.meta.url), 'utf8') });
  const resources = families.flat().map(({ width, height, resource }) => ({ width, height, resource }));
  const data = families.map(plan => layout(999999, plan));
  await page.evaluate(({ images, resources }) => {
    const manifest = document.createElement('ms-skill-resources');
    window.renderContext = { resources: { async resource(db, ns, key, contentVersion) {
      return { bytes: Uint8Array.from(atob(images[key]), c => c.charCodeAt(0)), mime: 'image/png', contentVersion };
    } } };
    manifest.receiveRenderContext(window.renderContext);
    manifest.receiveRenderData({ resources });
    document.body.append(manifest);
  }, { images, resources });
  await page.waitForFunction(() => document.querySelector('ms-skill-resources').getAttribute('data-resource-state') !== 'loading');
  assert.equal(await page.locator('ms-skill-resources').getAttribute('data-resource-state'), 'ready');
  for (const row of data) {
    const result = await page.evaluate(async ({ row, attrs }) => {
      const node = document.createElement('ms-damage-number');
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      node.receiveRenderContext(window.renderContext);
      node.receiveRenderData(row);
      document.body.append(node);
      const canvas = node.shadowRoot.querySelector('canvas');
      const ctx = canvas.getContext('2d');
      // Sample each digit away from the overlap, including the portion past the old 128px limit.
      const painted = [16, 40, 62, 84, 106, 130].map(x =>
        ctx.getImageData(x, 0, 5, canvas.height).data.some((v, i) => i % 4 === 3 && v > 0));
      const result = { width: canvas.width, visible: !canvas.hidden, painted };
      let updates = 0;
      const update = node._update.bind(node);
      node._update = () => { updates++; update(); };
      node.setAttribute('world-x', '301');
      node.setAttribute('world-y', '160');
      node.setAttribute('elapsed-ms', '500');
      await Promise.resolve();
      const style = node.shadowRoot.querySelector('style').sheet.cssRules[0].style;
      result.position = [style.left, style.top];
      node.setAttribute('elapsed-ms', '1000');
      node.getRenderPreparation();
      result.retired = canvas.hidden;
      node.setAttribute('visible', 'false');
      node.remove();
      await Promise.resolve();
      return { ...result, updates };
    }, { row, attrs });
    assert.deepEqual(result, { width: 145, visible: true, painted: Array(6).fill(true), position:['301px','145px'], retired:true, updates:2 });
  }
});

test('ordinary effects reuse bounded surfaces without scaling or retaining pixels outside the frame', async t => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: await readFile(new URL('../browser/ms-skill-visual.browser.js', import.meta.url), 'utf8') });
  const result = await page.evaluate(() => {
    const el = document.createElement('ms-effect');
    const resource = {namespace:'resource.Skill', key:'sample', contentVersion:'sha256:'+'1'.repeat(64)};
    const frame = width => ({ width, height:2, durationMs:60, origin:[1,1], resource });
    const set = frames => el.receiveRenderData({clip:{frames, sourceFacing:'left', playback:{mode:'loop'}}});
    const bitmap = document.createElement('canvas');
    bitmap.width = 6;
    bitmap.height = 2;
    bitmap.getContext('2d').fillRect(0, 0, 6, 2);
    const draw = width => el._draw({frame:frame(width), facing:'right', sourceFacing:'left'}, bitmap);
    set([frame(6), frame(4)]);
    draw(6);
    const c = el._canvas, ctx = c.getContext('2d');
    const observer = new MutationObserver(() => {});
    observer.observe(c, {attributes:true, attributeFilter:['width','height']});
    const sources = [], original = ctx.drawImage.bind(ctx);
    ctx.drawImage = (source, ...args) => { sources.push(source === bitmap); original(source, ...args); };
    draw(4);
    const alpha = [...ctx.getImageData(0,0,6,1).data].filter((_,i) => i%4 === 3);
    const reused = [observer.takeRecords().length, c.width, c.style.width, c.style.left, ...sources];
    set([frame(4), {...frame(512),height:512}]);
    draw(4);
    return { alpha, reused, oversized:c.width };
  });
  assert.deepEqual(result, {alpha:[255,255,255,255,0,0], reused:[0,6,'6px','-3px',true], oversized:4});
});

test('effect surface reuse resets mirrors and transparency, retaining the visible frame on missing bitmap', async t => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({content: await readFile(new URL('../browser/ms-skill-visual.browser.js', import.meta.url), 'utf8')});
  const actual = await page.evaluate(() => {
    const effect = document.createElement('ms-effect');
    const image = document.createElement('canvas');
    image.width = 4; image.height = 1;
    const src = image.getContext('2d');
    src.fillStyle = 'red';
    src.fillRect(1, 0, 1, 1);
    const frame = {sourceX:1, sourceY:0, width:3, height:1, origin:[1,0]};
    const draw = (facing, source = image) => effect._draw({frame, facing, sourceFacing:'left'}, source);
    const pixels = () => [...effect._canvas.getContext('2d').getImageData(0,0,3,1).data].filter((_,i) => i%4 === 3);
    draw('right');
    const mirrored = pixels();
    const observer = new MutationObserver(() => {});
    observer.observe(effect._canvas, {attributes:true, attributeFilter:['width','height']});
    draw('left');
    const plain = pixels(), resized = observer.takeRecords().length;
    let failed = false;
    try { draw('right', null); } catch { failed = true; }
    const retained = pixels();
    draw('right');
    const again = pixels(), left = effect._canvas.style.left;
    const tiled = {pageWidth:4,pageHeight:1,width:3,height:1,origin:[1,0],
      pieces:[[1,0,1,1,0,0],[1,0,1,1,1,0]]};
    effect._draw({frame:tiled,facing:'left',sourceFacing:'left'},image);
    const slices=pixels();
    effect._draw({frame:tiled,facing:'right',sourceFacing:'left'},image);
    return {mirrored, plain, resized, failed, retained, again, left, slices, flipped:pixels()};
  });
  assert.deepEqual(actual, {mirrored:[0,0,255], plain:[255,0,0], resized:0, failed:true,
    retained:[255,0,0], again:[0,0,255], left:'-2px', slices:[255,255,0], flipped:[0,255,255]});
});

test('batched sprites mirror individually, preserve offsets and clear the reused surface', async t => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({content: await readFile(new URL('../browser/ms-skill-visual.browser.js', import.meta.url), 'utf8')});
  const rows = await page.evaluate(() => {
    const image = document.createElement('canvas');
    image.width = 3;
    image.height = 1;
    image.getContext('2d').fillRect(0,0,1,1);
    const frame = {width:3, height:1, origin:[1,0]};
    const effect = document.createElement('ms-effect');
    const draw = (facing,instances) => {
      effect._draw({frame,facing,instances,sourceFacing:'left'},image);
      const canvas = effect._canvas;
      const imageData = canvas.getContext('2d').getImageData(0,0,10,5).data;
      const painted = [];
      for (let i=0;i<50;i++) if (imageData[4*i+3]) painted.push([i%10, Math.floor(i/10)]);
      return [canvas.style.left,painted];
    };
    return [draw('right',[[0,0],[5,2]]),draw('left',[[0,1],[4,0]]),draw('right')];
  });
  assert.deepEqual(rows, [['-2px',[[2,0],[7,2]]], ['-1px',[[4,0],[0,1]]], ['-2px',[[2,0]]]]);
});

test('Eruption uses the projected canvas budget and preserves the last mirrored pixel', async t => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({content: await readFile(new URL('../browser/ms-skill-visual.browser.js', import.meta.url), 'utf8')});
  const result = await page.evaluate(() => {
    const effect = document.createElement('ms-effect'), source = document.createElement('canvas');
    source.width = 20;
    source.height = 101;
    source.getContext('2d').fillRect(0,100,1,1);
    const frame = {width:20,height:101,origin:[0,0],
      resource:{namespace:'resource.Skill',key:'skill/3211004/special/0/0'}};
    const draw = (instances,x,y) => {
      effect._draw({frame,facing:'right',sourceFacing:'left',instances},source);
      const c = effect._canvas;
      return [c.width,c.height,c.getContext('2d').getImageData(x,y,1,1).data[3]];
    };
    const first = [[168,33],[78,0],[0,0],[237,33],[147,0],[69,0],[306,33],[215,0],[87,0]];
    // A fresh HTML canvas starts at 300x150. Rebinding the same arrow
    // clears the mirrored pixels without growing a new backing store.
    const bind = (effectKey,key=frame.resource.key) => effect.receiveRenderData({
      clip:{frames:[{...frame,durationMs:1,resource:{...frame.resource,key,contentVersion:'sha256:'+'1'.repeat(64)}}],
        sourceFacing:'left',playback:{mode:'loop'}},
      presentation:{effectKey,sceneEpoch:1,notifyReady:false},
    });
    bind('first');
    const fresh = draw(first,325,133);
    bind('second');
    const c = effect._canvas;
    const cleared = [c.width,c.height,c.getContext('2d').getImageData(325,133,1,1).data[3]];
    const reused = draw(first,325,133);
    bind('other','skill/3211003/special/0/sheet0');
    const reset = [c.width,c.height];
    return [fresh,cleared,reused,reset,draw(first,325,133),
      draw([[90,60],[0,0],[159,60],[68,0],[227,60],[86,0]],246,160)];
  });
  assert.deepEqual(result,[[336,150,255],[336,150,0],[336,150,255],[0,0],[336,144,255],[256,176,255]]);
});

test('Eruption reveals a prepared wave once and invalidates pixels on a flipped spread', async t => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({content:await readFile(new URL('../browser/ms-skill-visual.browser.js',import.meta.url),'utf8')});
  const result = await page.evaluate(async () => {
    const effect = document.createElement('ms-effect'), bitmap = document.createElement('canvas');
    bitmap.width = 20;
    bitmap.height = 101;
    bitmap.getContext('2d').fillRect(0,0,1,1);
    for (const [k,v] of Object.entries({'world-x':5,'world-y':10,'stack-rank':1,visible:false,
      facing:'left','frame-index':0,'elapsed-ms':0,instances:'[[0,0],[25,0]]'})) effect.setAttribute(k,v);
    effect.receiveRenderData({clip:{frames:[{width:20,height:101,origin:[0,0],durationMs:1,
      resource:{namespace:'resource.Skill',key:'skill/3211004/special/0/0',contentVersion:'sha256:'+'1'.repeat(64)}}],
      sourceFacing:'left',playback:{mode:'loop'}},presentation:{effectKey:'first',sceneEpoch:1,notifyReady:false}});
    effect._resources = {acquire:()=>({bitmap}),unpin(){},close(){}};
    effect._owner = {resourceKey:r=>r.key,cache:{get:()=>({bitmap})}};
    document.body.append(effect);
    await Promise.resolve();
    const canvas = effect._canvas;
    const sample = () => [effect._draws,canvas.style.display,canvas.getContext('2d').getImageData(0,0,1,1).data[3]];
    const hidden = sample();
    effect.setAttribute('world-y','-10');
    effect.setAttribute('visible','true');
    await Promise.resolve();
    const shown = sample();
    effect.setAttribute('visible','false');
    effect.setAttribute('instances','[[0,0],[24,0]]');
    await Promise.resolve();
    const second = sample();
    effect.setAttribute('facing','right');
    effect.setAttribute('visible','true');
    await Promise.resolve();
    const flipped = [...sample(),canvas.getContext('2d').getImageData(19,0,1,1).data[3]];
    effect.setAttribute('visible','false');
    effect.setAttribute('facing','left');
    await Promise.resolve();
    effect.removeAttribute('visible');
    await Promise.resolve();
    return [hidden,shown,second,flipped,effect.getAttribute('data-render-state'),effect.getAttribute('data-render-error')];
  });
  assert.deepEqual(result,[[1,'none',255],[1,'block',255],[2,'none',255],[3,'block',0,255],'stale','ms-effect visible is invalid']);
});

test('prebound Eruption flashes keep the same image when the second and third frames share an atlas', async t => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({content:await readFile(new URL('../browser/ms-skill-visual.browser.js',import.meta.url),'utf8')});
  const actual = await page.evaluate(async () => {
    const effect = document.createElement('ms-effect');
    const source = async (width,height) => {
      const sheet = document.createElement('canvas');
      sheet.width = width;
      sheet.height = height;
      sheet.getContext('2d').fillRect(0,184,1,1);
      const image = new Image();
      image.src = sheet.toDataURL();
      await image.decode();
      return image;
    };
    const head = await source(67,70), atlas = await source(115,323);
    const flash = (n,width,height,origin,sourceY=0) =>
      ({resource:{key:'skill/3211004/hit/0/sheet'+n},width,height,origin,sourceX:0,sourceY});
    const first = flash(1,67,70,[28,55]), second = flash(0,91,139,[44,120],184), third = flash(0,115,184,[68,165]);
    const draw = (frame,img) => effect._draw({frame,facing:'right',sourceFacing:'left',surface:frame},img);
    draw(first,head);
    const canvas = effect._canvas, image = canvas._spriteImage;
    const snapshot = () => [canvas._spriteImage===image,image.style.objectPosition,image.style.width,
      image.style.height,image.style.left,image.style.top,image.style.transform];
    draw(second,atlas);
    const b = snapshot();
    draw(third,atlas);
    const c = snapshot();
    draw(first,head);
    const reset = snapshot();
    const bitmap = await createImageBitmap(atlas);
    try { draw(second,bitmap); } finally { bitmap.close(); }
    const pixels = canvas.getContext('2d').getImageData(89,0,2,1).data;
    return [b,c,reset,[image.parentNode===null,pixels[3],pixels[7]]];
  });
  assert.deepEqual(actual,[
    [true,'0px -184px','91px','139px','-47px','-120px','scaleX(-1)'],
    [true,'0px 0px','115px','184px','-47px','-165px','scaleX(-1)'],
    [true,'','','','-39px','-55px','scaleX(-1)'],
    [true,0,255],
  ]);
});

test('a drop crop resets on a whole image and falls back to the same pixels on ImageBitmap', async t => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({content: await readFile(new URL('../browser/ms-skill-visual.browser.js', import.meta.url), 'utf8')});
  const actual = await page.evaluate(async () => {
    const effect = document.createElement('ms-effect');
    const sheet = document.createElement('canvas');
    sheet.width = 3;
    sheet.height = 4;
    sheet.getContext('2d').fillRect(1, 2, 1, 1);
    const img = new Image();
    img.src = sheet.toDataURL();
    await img.decode();
    const drop = {resource:{key:'drop/items'}, sourceX:1, sourceY:2, width:2, height:1, origin:[1,0]};
    const draw = (frame, source) => effect._draw({frame, facing:'left', sourceFacing:'left', surface:frame}, source);
    draw(drop, img);
    const canvas = effect._canvas, image = canvas._spriteImage;
    const crop = [image.style.objectPosition, image.style.width, image.style.height];
    draw({resource:{key:'skill/hit/0'}, width:3, height:4, origin:[0,0]}, img);
    const whole = [canvas._spriteImage === image, image.style.objectFit, image.style.objectPosition, image.style.width, image.style.height];
    const bitmap = await createImageBitmap(img);
    try { draw(drop, bitmap); } finally { bitmap.close(); }
    const alpha = canvas.getContext('2d').getImageData(0,0,2,1).data;
    return {crop, whole, fallback:[image.parentNode === null, canvas.style.visibility, alpha[3], alpha[7]]};
  });
  assert.deepEqual(actual, {crop:['-1px -2px','2px','1px'], whole:[true,'','','',''], fallback:[true,'',255,0]});
});
