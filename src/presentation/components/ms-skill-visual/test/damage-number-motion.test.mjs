import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {launchChromium} from '../../cms-actor/test/harness.mjs';

test('Damage clock reuses painted rows and respects mixed patches, expiry and rebinding', async t => {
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
