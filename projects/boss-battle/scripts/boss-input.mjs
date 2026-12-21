import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {projectRoot} from './content.mjs';
import {stageParser} from '../../shared/avatar-presets/parser.mjs';

const evidencePath = resolve(projectRoot, 'research/bosses/8150000.json');

export async function extractBoss(parser, root, updateEvidence = false) {
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python', [
    '-B', '-X', 'utf8', resolve(projectRoot, 'scripts/extract_boss.py'), '--parser-root', parser, '--out', root,
  ], {encoding: 'utf8'}));
  // Compare decoded pixels, not the PNG compressor used on this machine.
  const stable = JSON.stringify(evidence, function (key, value) {
    return key === 'sha256' && this.rgba ? undefined : value;
  }, 2);
  if (updateEvidence) {
    await mkdir(resolve(projectRoot, 'research/bosses'), {recursive: true});
    await writeFile(evidencePath, stable + '\n');
  }
  assert.deepEqual(JSON.parse(stable), JSON.parse(await readFile(evidencePath, 'utf8')), 'CMS079 ship boss source drift');
  return evidence;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const update = process.argv[2] === '--write-evidence';
  assert.deepEqual(process.argv.slice(2), update ? ['--write-evidence'] : []);
  const root = resolve(projectRoot, '.work/boss-assets');
  await mkdir(root, {recursive: true});
  const data = await extractBoss(await stageParser(root), root, update);
  await writeFile(resolve(root, 'boss.json'), JSON.stringify(data, null, 2) + '\n');
  console.log({template: data.templateId, actions: Object.keys(data.actions), audio: Object.keys(data.audio)});
}
