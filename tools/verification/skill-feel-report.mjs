import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// Product IDs are deliberately pinned. A remapped input must not pass just because another skill played.
const skills = [
  ['battle', '1311003', 'swingP1', '无双枪', 'Q'],
  ['battle', '1311001', 'burster2', '枪连击', 'E'],
  ['battle', '1321003', 'rush', '突进', 'X'],
  ['battle', '1311006', 'alert3', '龙咆哮', 'V'],
  ['travel', '5001002', 'somersault', '半月踢', 'Q'],
  ['travel', '5001001', 'straight', '百裂拳', 'E'],
  ['travel', '5111005', '1100', '超人变形', 'X'],
  ['travel', '5111006', 'shockwave', '碎石乱击', 'Q'],
  ['travel', '5121007', 'fist', '光速拳', 'E'],
  ['travel', '5121003', '1101', '超级变身', 'V'],
  ['travel', '5121005', 'snatch', '索命', 'Q'],
  ['travel', '5121004', 'demolition', '金手指', 'E'],
];

export async function bundleHash(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function verifyCoverage(label, report, traces) {
  // Require the emitted cast clip itself. Hit-only feedback cannot prove it played.
  const clips = new Set(traces.flatMap(trace => trace.flatMap(frame => frame.played ?? [frame.skill])));
  return skills.filter(([game]) => game === label).map(([game,id,pose,name,key]) => {
    assert.ok(clips.has(id), 'Missing skill audio ' + id);
    const form = pose === '1100' || pose === '1101';
    const row = report.find(row => row.pose === pose && !row.air && row.hits.length);
    if (!form) {
      assert.ok(row, 'No grounded hit for ' + id);
      assert.equal(row.skill, id, 'Unexpected skill for ' + pose);
    }
    const shots = [game + '-' + pose];
    if (['burster2','swingP1','straight','somersault'].includes(pose)) shots.push(game + '-' + pose + '-air');
    if (pose === 'shockwave') shots.push('travel-wave-tail');
    return {game,id,name,key,shots,...(form ? {morphId:pose} : {hits:row.hits.map(h => h.clock)})};
  });
}

export async function writeSummary(out, products) {
  const rows = products.flatMap(product => product.skills);
  assert.equal(new Set(rows.map(row => row.id)).size, 12);
  async function picture(shot) {
    const png = await readFile(resolve(out, shot + '.png'));
    assert.equal(png.toString('hex',0,8), '89504e470d0a1a0a', shot);
    return `<img alt="${shot}" src="data:image/png;base64,${png.toString('base64')}">`;
  }
  const cards = [];
  for (const {game,id,name,key,hits,morphId,shots} of rows) {
    const title = game === 'battle' ? 'Boss Battle' : 'World Travel';
    const timing = hits ? hits.join(' · ') + ' ms' : '形态 ' + morphId;
    const extra = shots[1] ? `<details><summary>${shots[1].endsWith('-air') ? '空中起手' : '碎石末列'}</summary>${await picture(shots[1])}</details>` : '';
    cards.push(`<article>${await picture(shots[0])}<section>${title} · ${id}
      <h2>${name} <small>${key}</small></h2><b>${timing}</b></section>${extra}</article>`);
  }
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>MSC · 技能实战验收</title>
    <style>
      body{margin:3% auto;width:92%;max-width:1200px;background:#111b2b;color:#e9f3ff;font:16px/1.6 system-ui,sans-serif}
      main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));gap:24px}
      article{background:#1e2b40;border-radius:12px;overflow:hidden}section,summary{margin:16px 20px}
      h2{margin:4px 0}small{float:right;color:#b6d0ed}b,summary{color:#89efd1}summary{cursor:pointer}
      img{display:block;width:100%}footer{overflow-wrap:anywhere;color:#abc1d7;margin:28px 0}
    </style>
    <h1>MSC · 12 个技能实战验收</h1>
    <p>Chromium 键盘实测。时间取自动作与伤害数字的计时，多目标按出字顺序列出。空中截图记录起手后的动作。</p>
    <main>${cards.join('')}</main>
    <footer>Battle 使用正式入口。Travel 使用指定出生点的安装包副本。下列 SHA-256 对应实际加载的安装包。
    ${products.map(p => '<p>'+p.label+'　'+p.sha256+'</p>').join('')}</footer></html>`;
  await writeFile(resolve(out,'index.html'), html);
  await writeFile(resolve(out,'summary.json'), JSON.stringify({products},null,2)+'\n');
}
