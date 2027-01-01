import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {launchChromium} from '../../cms-actor/test/harness.mjs';

async function warmDamagePage(t) {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({content:await readFile(new URL('../browser/ms-skill-visual.browser.js', import.meta.url), 'utf8')});
  await page.evaluate(() => {
    const source = document.createElement('canvas');
    source.width = source.height = 1;
    source.getContext('2d').fillRect(0,0,1,1);
    const bytes = Uint8Array.from(atob(source.toDataURL().split(',')[1]), c => c.charCodeAt(0));
    const manifest = document.createElement('ms-skill-resources');
    const resources = Array.from({length:21}, (_,i) => ({
      width:1, height:1, resource:{namespace:'resource.Effect', contentVersion:'sha256:'+'1'.repeat(64),
        key:'basic/NoRed'+(i===20?'0/Miss':Math.floor(i/10)+'/'+i%10)},
    }));
    manifest.receiveRenderContext({resources:{async resource(db,ns,key,contentVersion){
      return {bytes,contentVersion,mime:'image/png'};
    }}});
    manifest.receiveRenderData({resources});
    document.body.append(manifest);
  });
  await page.waitForFunction(() => document.querySelector('ms-skill-resources').getAttribute('data-resource-state') !== 'loading');
  return page;
}

test('Damage clock reuses painted rows and respects mixed patches, expiry and rebinding', async t => {
  const page = await warmDamagePage(t);
  const result = await page.evaluate(async () => {
    const manifest = document.querySelector('ms-skill-resources');
    const node = document.createElement('ms-damage-number');
    const bounds = {left:0,top:0,width:1,height:1};
    const row = eventId => ({presentation:{sceneEpoch:2,eventId},bounds,
      glyphs:[{...bounds,resource:manifest._data.resources[11].resource}]});
    const set = values => { for (const [name,value] of Object.entries(values)) node.setAttribute(name,value); };
    set({'world-x':'8','world-y':'100','stack-rank':'3',visible:'true','elapsed-ms':'0'});
    node.receiveRenderContext(manifest._context);
    node.receiveRenderData(row('a'));
    document.body.append(node);
    const canvas = node.shadowRoot.querySelector('canvas');
    const style = node.shadowRoot.querySelector('style').sheet.cssRules[0].style;
    const ctx = canvas.getContext('2d');
    let paints = 0;
    const draw = ctx.drawImage.bind(ctx);
    ctx.drawImage = (...args) => { paints++; draw(...args); };
    set({'elapsed-ms':'700'});
    await Promise.resolve();
    const clock = [style.top,canvas.style.opacity,canvas.hidden,paints,ctx.getImageData(0,0,1,1).data[3]];
    set({'elapsed-ms':'800','world-y':'200','stack-rank':'9',visible:'false'});
    node.getRenderPreparation();
    const mixed = [style.top,style.zIndex,canvas.hidden];
    set({visible:'true','elapsed-ms':'900'});
    await Promise.resolve();
    set({'elapsed-ms':'1000'});
    node.getRenderPreparation();
    const expired = canvas.hidden;
    set({'elapsed-ms':'0'});
    await Promise.resolve();
    const retired = canvas.hidden;
    node.receiveRenderData(row('b'));
    set({'elapsed-ms':'100'});
    await Promise.resolve();
    const rebound = [style.top,canvas.style.opacity,canvas.hidden,paints];
    set({'elapsed-ms':'01'});
    const invalid = [node.getRenderPreparation().state,canvas.hidden];
    return {clock,mixed,expired,retired,rebound,invalid};
  });
  assert.deepEqual(result, {clock:['79px','0.5',false,0,255],mixed:['176px','9',true],
    expired:true,retired:true,rebound:['197px','1',false,1],invalid:['error',true]});
});

test('scene rows size together, draw before reveal and discard stale paints within one delivery', async t => {
  const page = await warmDamagePage(t);
  const result = await page.evaluate(async () => {
    const manifest = document.querySelector('ms-skill-resources');
    const scene = document.createElement('ms-scene-view');
    document.body.append(scene);
    const bounds = {left:0,top:0,width:1,height:1};
    const row = eventId => ({presentation:{sceneEpoch:2,eventId},bounds,
      glyphs:[{...bounds,resource:manifest._data.resources[11].resource}]});
    const nodes = Array.from({length:6}, (_,i) => {
      const n = document.createElement('ms-damage-number');
      scene.append(n);
      n.receiveRenderContext(manifest._context);
      for (const [key,value] of Object.entries({'world-x':i,'world-y':100,'stack-rank':i+1,
        visible:true,'elapsed-ms':0})) n.setAttribute(key,value);
      return n;
    });
    const canvases = nodes.map(n => n.shadowRoot.querySelector('canvas'));
    const draws = [];
    let fail = false;
    canvases.forEach((c,i) => {
      const ctx = c.getContext('2d'), draw = ctx.drawImage.bind(ctx);
      ctx.drawImage = (...args) => {
        draws.push([i,canvases.every(c => c.width === 1 && c.height === 1 && c.hidden)]);
        if (fail && i === 3) throw new Error('draw failed');
        draw(...args);
      };
    });
    nodes.forEach((n,i) => n.receiveRenderData(row('a'+i)));
    const before = draws.length;
    await Promise.resolve();
    const initial = {draws:draws.splice(0),visible:canvases.every(c => !c.hidden)};
    fail = true;
    nodes.forEach((n,i) => n.receiveRenderData(row('b'+i)));
    nodes[0].remove();
    nodes[1].setAttribute('elapsed-ms','1000');
    nodes[2].receiveRenderData(row('replacement'));
    nodes[4].setAttribute('visible','false');
    const gate = nodes[5].getRenderPreparation().state;
    const painted = draws.length;
    await Promise.resolve();
    return {before,initial,gate,painted,indices:draws.map(d => d[0]),
      hidden:canvases.map(c => c.hidden),error:nodes[3].getRenderPreparation().error};
  });
  assert.deepEqual(result, {before:0,initial:{draws:Array.from({length:6},(_,i)=>[i,true]),visible:true},
    gate:'ready',painted:4,indices:[3,4,5,2],hidden:[true,true,false,true,true,false],error:'draw failed'});
});
