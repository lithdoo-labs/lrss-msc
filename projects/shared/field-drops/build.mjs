import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256} from '../avatar-presets/content.mjs';
import {resourceEntry} from '../avatar-presets/skill-content.mjs';
import {DROP_ART} from '../../../src/simulation/drops/field-drops.mjs';
import {validateEffectData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';

export async function buildDropContent({root, parserRoot, wzRoot}) {
  const out = resolve(root,'drops');
  const args = ['-B','-X','utf8',fileURLToPath(new URL('extract.py',import.meta.url)),parserRoot,out];
  if (wzRoot) args.push('--wz',wzRoot);
  const {images,cues,hashes} = JSON.parse(execFileSync(process.env.PYTHON ?? 'python',args));
  const resources = [], clips = {}, sounds = {};
  const add = (namespace, key, mime, bytes) => {
    resources.push(resourceEntry(namespace,key,mime,bytes));
    return {namespace,key,contentVersion:'sha256:'+sha256(bytes)};
  };
  const page = await readFile(resolve(out,'items.png'));
  const resource = add('resource.Skill','drop/items','image/png',page);
  const pageWidth = page.readUInt32BE(16), pageHeight = page.readUInt32BE(20);
  for (const [art,delays] of Object.entries(DROP_ART)) {
    const frames = [];
    for (const [i,durationMs] of delays.entries()) {
      const {size:[width,height],sourceY} = images[art + '/' + i];
      // D1: the saved center already includes half the first canvas height.
      frames.push({durationMs,width,height,origin:[width>>1,height>>1],resource,
        pageWidth,pageHeight,sourceX:0,sourceY});
    }
    clips[art] = {sourceFacing:'left',playback:{mode:'loop'},frames};
    validateEffectData({clip:clips[art]});
  }
  for (const [name,meta] of Object.entries(cues)) {
    const bytes = await readFile(resolve(out,name+'.mp3'));
    assert.equal(sha256(bytes),meta.sha256);
    sounds[name] = add('resource.Sound','game/'+name,'audio/mpeg',bytes);
  }
  return {clips,sounds,resources,hashes};
}
