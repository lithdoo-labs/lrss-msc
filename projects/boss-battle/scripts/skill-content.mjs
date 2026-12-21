import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {projectRoot, sha256} from './content.mjs';
import {stageParser} from '../../shared/avatar-presets/parser.mjs';
import {extractSkills, verifySkills} from './skill-input.mjs';
import {buildSkillContent} from '../../shared/avatar-presets/skill-content.mjs';

export {resourceEntry} from '../../shared/avatar-presets/skill-content.mjs';
export const output = resolve(projectRoot, '.work/skill-assets.json');

export async function buildSkillBundle() {
  const work = resolve(projectRoot, '.work');
  await mkdir(work, {recursive: true});
  const root = await mkdtemp(resolve(work, 'skills-'));
  try {
    const parser = await stageParser(root);
    const evidence = extractSkills(parser, root);
    await verifySkills(evidence);
    const bundle = await buildSkillContent(root, evidence);
    const json = JSON.stringify(bundle);
    await writeFile(output, json);
    return {clips: Object.keys(bundle.clips).length, resources: bundle.resources.length,
      bytes: Buffer.byteLength(json), sha256: sha256(json)};
  } finally {
    await rm(root, {recursive: true, force: true, maxRetries: 4});
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  console.log(await buildSkillBundle());
}
