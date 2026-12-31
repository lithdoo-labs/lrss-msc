/** Run original regression assertions using the original reviewed record fixtures. */
import {gameTestArgs, productTests, runtimeTests, snapshotTests} from '../../projects/world-travel/scripts/test-suites.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url)),game=resolve(root,'projects/world-travel');
const out=resolve(root,'.work/original-runtime');await mkdir(out,{recursive:true});
const bytes=await readFile(resolve(root,'tests/fixtures/original-runtime-records.json.gz'));
const manifest=JSON.parse(await readFile(resolve(root,'tests/fixtures/original-runtime-records.manifest.json')));
assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.snapshotSha256);
const fixtures=JSON.parse(gunzipSync(bytes));
const env={...process.env},exports=[];
for(const [name,key] of [['m86','M86_COMPLETE_CANDIDATE'],['m87','M87_DR02_CANDIDATE'],['npc','M87_NPC_PLANS']]){
  env[key]=resolve(out,name+'.json');await writeFile(env[key],JSON.stringify(fixtures[name]));
  exports.push([key,env[key]]);
}
if(process.argv.includes('--prepare-only')){
  const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
  await writeFile(resolve(out,'fixture-env.sh'),exports.map(([k,v])=>`export ${k}=${quote(v)}`).join('\n')+'\n');
  if(process.argv.includes('--github-env')&&process.env.GITHUB_ENV){
    const {appendFile}=await import('node:fs/promises');await appendFile(process.env.GITHUB_ENV,exports.map(([k,v])=>`${k}=${v}`).join('\n')+'\n');
  }
  console.log('Prepared hash-verified original regression fixtures');process.exit(0);
}
const requested = process.argv.slice(2);
const snapshotOnly = requested.includes('--snapshot-only');
const args = ['--test', '--test-reporter=tap'];
if (snapshotOnly) {
  // Other cases in these files have the same inputs in the full source run.
  args.push('--test-name-pattern=\\[record:.*\\]$', ...snapshotTests);
} else if (requested.includes('--product-only')) args.push(...productTests);
else if (requested.includes('--game-suite')) args.push(...gameTestArgs(requested.filter(arg => arg !== '--game-suite')));
else args.push(...(requested.length ? requested : runtimeTests));
const logPath = resolve(out, snapshotOnly ? 'snapshot.tap' : 'tests.tap');
const log=createWriteStream(logPath);
const run=spawn(process.execPath,args,{cwd:game,env,stdio:['ignore','pipe','pipe']});
run.stdout.on('data',chunk=>{log.write(chunk);process.stdout.write(chunk);});
run.stderr.on('data',chunk=>{log.write(chunk);process.stderr.write(chunk);});
const code=await new Promise((resolve,reject)=>{run.once('error',reject);run.once('close',resolve);});
await new Promise((resolve,reject)=>{log.once('error',reject);log.end(resolve);});
process.exitCode=code??1;
if (snapshotOnly && code === 0) {
  const tap = await readFile(logPath, 'utf8');
  assert.match(tap, /^# skipped 0$/m);
  for (const [key] of exports) {
    assert.ok(tap.includes('[record:' + key + ']'), 'No snapshot checks ran for ' + key);
  }
}
