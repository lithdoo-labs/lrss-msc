import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {skillFrames} from '../m10/skill-frames.mjs';
import {projectionHash} from '../../../../src/content/identity/hash.mjs';
import {areaBuffStamp} from '../../systems/adventure-map/combat/mob/mob-area-buff.mjs';

const sharedKey = key => key.replace('/mob0/','/effect/').replace(/^111\/1\/effect\/([067])$/u,'100/1/effect/$1');

// Use the already admitted M11 resource keys for identical effect frames.
export async function prepareAreaBuff(root) {
  const data = JSON.parse(await readFile(join(root,'mob-area-buff.json'),'utf8'));
  const images = new Map(), clips = {};
  const read = async path => {
    const key = path.slice('[resource]MobSkill/'.length,-4);
    assert.match(key,/^111\/1\/(effect|mob|mob0)\/[0-7]$/u);
    const bytes = await readFile(join(root,'mob-area-buff',key+'.png'));
    const shared = sharedKey(key);
    if (images.has(shared)) assert.deepEqual(bytes,images.get(shared));
    else images.set(shared,bytes);
    return bytes;
  };
  for (const kind of ['effect','mob','mob0']) {
    const icon = kind === 'mob';
    const frames = await skillFrames(read,data[kind],'MobSkill','Skill.wz/MobSkill.img/111/level/1/'+kind+'/',
      icon ? null : 100,icon ? 1 : 8);
    for (const f of frames) f.resource.key = sharedKey(f.resource.key);
    clips[kind] = {...data[kind+'Meta'],frames};
  }
  const resources = [...images].map(([key,png]) => ({databasePath:'adventure',kind:'resource',
    namespace:'resource.MobSkill',key,mime:'image/png',encoding:'base64',body:png.toString('base64')}));
  const row = {sourceFields:data.fields,clips};
  assert.equal(projectionHash(row),areaBuffStamp,'unreviewed butterfly buff');
  return {resources,row};
}
