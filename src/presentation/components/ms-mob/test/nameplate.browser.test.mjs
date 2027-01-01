import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {launchChromium} from '../../cms-actor/test/harness.mjs';

test('mob speech follows the top of the sprite independently of the name', async t=>{
  const browser=await launchChromium();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.addScriptTag({path:fileURLToPath(new URL('../browser/ms-mob.browser.js',import.meta.url))});
  const result=await page.evaluate(()=>{
    const host=document.createElement('ms-mob');
    document.body.append(host);
    const sample=()=>getComputedStyle(host,'::before');
    host.style.setProperty('--mob-top','88px');
    host.setAttribute('mob-speech','你好');
    const hidden=sample().content;
    host.setAttribute('data-render-state','ready');
    const visible=[sample().content,sample().bottom,sample().pointerEvents];
    host.setAttribute('mob-speech','');
    return [hidden,...visible,sample().content];
  });
  assert.deepEqual(result,['none','"你好"','100px','none','none']);
});

test('mob name follows the foot origin and stays readable across a facing change',async t=>{
  const browser=await launchChromium();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.addScriptTag({path:fileURLToPath(new URL('../browser/ms-mob.browser.js',import.meta.url))});
  const samples=await page.evaluate(()=>{
    const host=document.createElement('ms-mob');
    document.body.append(host);
    const sample=()=>{
      const css=getComputedStyle(host,'::after');
      return [css.content,css.top,css.pointerEvents,css.whiteSpace,css.transform];
    };
    const result=[];
    host.setAttribute('mob-name','蜗牛');
    result.push(sample());
    host.setAttribute('data-render-state','ready');
    result.push(sample());
    host.setAttribute('facing','right');
    host.setAttribute('data-render-state','ready');
    result.push(sample());
    host.setAttribute('mob-name','');
    result.push(sample());
    return result;
  });
  assert.equal(samples[0][0],'none');
  assert.deepEqual(samples[1].slice(0,4),['"蜗牛"','4px','none','nowrap']);
  assert.deepEqual(samples[1],samples[2]);
  assert.equal(samples[3][0],'none');
});
