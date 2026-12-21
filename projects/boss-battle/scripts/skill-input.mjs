import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {projectRoot} from './content.mjs';
import {stageParser} from '../../shared/avatar-presets/parser.mjs';
import {extractSkills, verifySkills, report} from '../../shared/avatar-presets/skill-input.mjs';

export {extractSkills, verifySkills};

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const write = process.argv[2] === '--write-evidence';
  assert.deepEqual(process.argv.slice(2), write ? ['--write-evidence'] : []);
  const work = resolve(projectRoot, '.work');
  await mkdir(work, {recursive: true});
  const tmp = await mkdtemp(resolve(work, 'skill-audit-'));
  try {
    const data = extractSkills(await stageParser(tmp));
    if (write) {
      await writeFile(report, JSON.stringify(data, null, 2) + '\n');
    }
    await verifySkills(data);
    console.log({skills: Object.keys(data.skills), images: Object.keys(data.images).length, actions: data.actions});
  } finally {
    await rm(tmp, {recursive: true, force: true});
  }
}
