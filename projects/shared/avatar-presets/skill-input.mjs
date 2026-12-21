import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {presetRoot} from './content.mjs';

export const report = resolve(presetRoot, 'dragon-knight/evidence.json');

export function extractSkills(parser, output, wzRoot) {
  const args = ['-B', '-X', 'utf8', resolve(presetRoot, 'extract_presets.py'), '--parser-root', parser];
  if (wzRoot) args.push('--wz-root', wzRoot);
  if (output) args.push('--out', output);
  return JSON.parse(execFileSync(process.env.PYTHON ?? 'python', args, {encoding: 'utf8'}));
}

export async function verifySkills(data) {
  assert.deepEqual(data, JSON.parse(await readFile(report, 'utf8')), 'CMS079 skill evidence drift');
}
