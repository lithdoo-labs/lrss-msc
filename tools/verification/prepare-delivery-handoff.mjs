import {inspectStage,readInstalledBundle} from '../pwa/offline-release.mjs';
import {productShell} from '../pwa/product-update.mjs';
import {productScope} from '../pwa/product-scope.mjs';
/** Rebuild the historical DR-07 input from its recorded original Content and current worker. */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {buildPwaBundle} from '../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const originalBytes=fs.readFileSync(process.env.M86_HANDOFF_SOURCE??'.work/delivery-inputs/m86-original-installation-bundle.json');
if(sha(originalBytes)!=='2eb372957727aea5b4cc03cc61c2d14cafb5d772bea157ca472dbe8b7e374567')throw Error('historical input mismatch');
const original=JSON.parse(originalBytes),current=await readInstalledBundle('projects/world-travel/dist/staging/adventure-island');
const {bundleId,...payload}=original;payload.executables=current.executables;
for(const path of ['.work','.work/delivery-handoff','.work/delivery-handoff/staging'])if(fs.existsSync(path)&&fs.lstatSync(path).isSymbolicLink())throw Error('unsafe handoff artifact path');
fs.mkdirSync('.work/delivery-handoff',{recursive:true});fs.writeFileSync('.work/delivery-handoff/payload.json',JSON.stringify(payload));
const outputDir='.work/delivery-handoff/staging';
await buildPwaBundle({payload,outputDir,appId:'adventure-island',basePath:productScope('world-travel'),shell:productShell});
// DR-07 reads the historical input file. Verify that the V3 packs contain those exact records.
await inspectStage(outputDir,{payload});
fs.writeFileSync('.work/delivery-handoff/input.json',JSON.stringify({originalSha256:sha(originalBytes),currentExecutables:current.executables.map(e=>({module:e.logicalModule,sha256:sha(e.source)})),scope:'Exact recorded M8.6 content and current executable bytes; no content rewriting or gameplay changes.'},null,2));
console.log('Original M8.6 content packaged with current executables');
