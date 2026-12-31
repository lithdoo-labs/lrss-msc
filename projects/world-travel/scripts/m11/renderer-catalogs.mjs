/** Rebuild or check every browser consumer of the NPC and monster allowlists. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
const root = new URL('../../../../src/presentation/components/',import.meta.url);
const args = process.argv.includes('--write') ? [] : ['--check'];
for (const name of ['ms-npc','ms-viewport','ms-field','ms-skill-visual','ms-mob']) {
  const dir = new URL(name+'/',root);
  execFileSync(process.execPath,[fileURLToPath(new URL('scripts/build.mjs',dir)),...args],
    {stdio:'inherit',windowsHide:true});
  const text=readFileSync(new URL('browser/'+name+'.browser.js',dir),'utf8');
  new Script(text,{filename:name+'.browser.js'});
  for (const token of ['victoriaBodies','victoriaEffects']) {
    if(text.includes('...'+token))assert.ok(['var','const'].some(kind=>text.includes(kind+' '+token+' =')),name+' missing '+token);
  }
}
