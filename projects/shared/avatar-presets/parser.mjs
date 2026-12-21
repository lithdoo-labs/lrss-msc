import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {sourceRoot, sha256} from './content.mjs';
import {loadReviewedPins} from '../../world-travel/scripts/source-build/source-view.mjs';

// Copy only the files admitted by the World Travel source build.
export async function stageParser(gameRoot) {
  const {parser} = await loadReviewedPins(sourceRoot);
  const view = resolve(sourceRoot, '.work/source-build/parser');
  const parserRoot = resolve(gameRoot, 'parser');
  for (const [name, digest] of Object.entries(parser.files)) {
    const bytes = await readFile(resolve(view, name));
    assert.equal(sha256(bytes), digest, 'parser drift ' + name);
    const dest = resolve(parserRoot, name);
    await mkdir(dirname(dest), {recursive: true});
    await writeFile(dest, bytes);
  }
  return parserRoot;
}
