import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {Handler,stepMovementForMap,createMovementStateForMap} from '../../src/simulation/index.mjs';
import * as original from '../fixtures/original-movement.mjs';
import {movementIntentFromHeld} from '../../src/simulation/movement/movement-intent.mjs';
import {readReviewedBaseline} from '../../projects/world-travel/scripts/test-hub/reviewed-baseline.mjs';
import {createGameServer} from '../../projects/world-travel/scripts/test-hub/serve.mjs';
import {gunzipSync} from 'node:zlib';
import {ensureSourceView} from '../../projects/world-travel/scripts/source-build/source-view.mjs';
import {repositoryBytes} from '../../projects/world-travel/scripts/source-build/reviewed.mjs';
import {bundleExecutableSource,CONTROLS_SCRIPT_PATH} from '../../projects/world-travel/scripts/pwa/build-installation-bundle.mjs';
import {changedGameContentPaths,readHeadGameFile} from '../../projects/world-travel/scripts/test-hub/git-content-paths.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');

test('migration worker matches the isolated source view and stays within the frozen growth limit',async t=>{
  const original=JSON.parse(gunzipSync(await readFile(resolve(root,'tests/fixtures/original-presentation.json.gz'))));
  const before=original.executables.find(e=>e.logicalModule==='subsystems/adventure-map.mjs').source;
  const game = resolve(root, 'projects/world-travel');
  const work = resolve(root, '.work');
  await mkdir(work, {recursive: true});
  const parent = await mkdtemp(resolve(work, 'worker-source-view-'));
  t.after(() => rm(parent, {recursive: true, force: true}));
  const bundle = dir => bundleExecutableSource(dir, resolve(dir, 'systems/adventure-map/subsystem.mjs'), 'subsystems/adventure-map.mjs');
  const [after, view] = await Promise.all([bundle(game), ensureSourceView({repoRoot: game, parent})]);
  const controls = resolve(view.directory, CONTROLS_SCRIPT_PATH);
  assert.equal(controls, resolve(parent, 'view/frameworks/loom-realm/game-libs/game-common-controls/dist/browser/device-input.browser.js'));
  assert.deepEqual(await readFile(controls), repositoryBytes(await readFile(resolve(game, CONTROLS_SCRIPT_PATH)), CONTROLS_SCRIPT_PATH));
  const isolated = await bundle(view.directory);
  assert.equal(sha(isolated), sha(after), 'checkout and isolated M8.6 worker must be byte-identical');
  const base = dir => bundleExecutableSource(dir, resolve(dir, 'systems/base/subsystem.mjs'), 'subsystems/base.mjs');
  assert.equal(sha(await base(view.directory)), sha(await base(game)), 'isolated Base must include the shared routes and flow');
  // Migration overhead guard, separate from unchanged installer/object limits.
  assert.ok(Buffer.byteLength(after)<=Buffer.byteLength(before)+16*1024,'migration introduced more than 16 KiB of runtime code');
});

test('content recorder uses game-relative paths and reads committed originals after relocation',async()=>{
  const {execFileSync}=await import('node:child_process');
  await mkdir(resolve(root,'.work'),{recursive:true});const repo=await mkdtemp(resolve(root,'.work/git-path-check-'));
  const game=resolve(repo,'projects/world-travel');await mkdir(resolve(game,'content'),{recursive:true});
  const file=resolve(game,'content/example.json');await writeFile(file,'{"original":true}\n');
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{stdio:['ignore','pipe','pipe']});
  git('init','-q');git('add','.');git('-c','user.name=Migration test','-c','user.email=migration@example.invalid','commit','-qm','fixture');
  await writeFile(file,'{"changed":true}\n');
  assert.deepEqual(changedGameContentPaths(game),['content/example.json']);
  assert.deepEqual(JSON.parse(readHeadGameFile(game,'content/example.json')),{original:true});
  assert.throws(()=>readHeadGameFile(game,'../package.json'));
});

test('all 122 original maps retain tick-for-tick movement under the original controls',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../fixtures/original-movement.manifest.json',import.meta.url)));
  assert.equal(sha(await readFile(new URL('../fixtures/original-movement.mjs',import.meta.url))),manifest.bundleSha256);
  const baseline=await readReviewedBaseline();
  const fields=baseline.content.filter(e=>e.namespace==='struct.AdventureFieldPlan');assert.equal(fields.length,122);
  const controls=[['right'],['right','jump'],['left'],['up'],['down'],['down','jump'],[],['jump']];
  for(const entry of fields){
    const f=JSON.parse(Buffer.from(entry.body,'base64')),p=f.fieldState.player;
    const input={...p,segments:f.footholdCollisionPlan.segments,mapEnvironment:f.mapEnvironment};
    let before=original.createMovementStateForMap(input),after=createMovementStateForMap(input);
    assert.deepEqual(after,before,`${f.mapId} initial`);
    const owner=new Handler({avatarId:'player:adventure'});owner.movement=after;
    for(let tick=0;tick<640;tick++){
      const intent=movementIntentFromHeld(controls[Math.floor(tick/20)%controls.length]);
      const args=[intent,f.footholdCollisionPlan,f.ropeCollisionPlan,f.movementConfig,f.mapEnvironment,{jumpPressed:tick%20===0}];
      before=original.stepMovementForMap(before,...args);after=owner.stepMovement(owner.movement,...args);owner.movement=after;
      assert.deepEqual(owner.avatar.movement,before,`${f.mapId} tick ${tick}`);
    }
    owner.close();
    if (f.mapId === '230030101') {
      // Jump while walking uphill. A synthetic time-zero contact cancels tick 51.
      const start={...input,worldX:-251,worldY:37};
      let actual=createMovementStateForMap(start), expected=original.createMovementStateForMap(start);
      for (let tick=1;tick<=61;tick++) {
        const args=[movementIntentFromHeld(['right']),f.footholdCollisionPlan,f.ropeCollisionPlan,
          f.movementConfig,f.mapEnvironment,{jumpPressed:tick===51}];
        actual=stepMovementForMap(actual,...args);
        expected=original.stepMovementForMap(expected,...args);
        assert.deepEqual(actual,expected,`uphill jump tick ${tick}`);
        if (tick===50) assert.equal(actual.contact.footholdId,19);
        if (tick>=51) assert.equal(actual.mode,'jump');
      }
    }
  }
});

test('MSC2 applies only the two player attributes on land, in water and on ropes across all maps',async()=>{
  const baseline=await readReviewedBaseline();
  const fields=baseline.content.filter(e=>e.namespace==='struct.AdventureFieldPlan');
  const handler=new Handler({avatarId:'traveller',configuration:{attributes:{speed:140,jump:123}}});
  const covered=new Set();
  for(const entry of fields){
    const f=JSON.parse(Buffer.from(entry.body,'base64'));
    const {footholdCollisionPlan:floor,ropeCollisionPlan:ropes,mapEnvironment:env}=f;
    const base=Object.freeze(f.movementConfig);
    const expected={...base,walkSpeed:base.walkSpeed*140/100,jumpSpeed:base.jumpSpeed*123/100};
    const start=handler.createMovement({...f.fieldState.player,segments:floor.segments,mapEnvironment:env});
    handler.prepareArrival({installAvatarAccess(){}},start).install();
    covered.add(env?.swim?'water':'land');
    const check=(state,buttons,edges)=>{
      const intent=movementIntentFromHeld(buttons);
      const before=original.stepMovementForMap(state,intent,floor,ropes,expected,env,edges);
      const after=handler.stepMovement(state,intent,floor,ropes,base,env,edges);
      assert.deepEqual(after,before,f.mapId+' '+buttons.join('+'));
      return after;
    };
    let state=start;
    for(let i=0;i<48;i++){
      state=check(state,i===10?['right','jump']:['right'],{jumpPressed:i===10,activeMotionScale:i>=30?0.5:1});
    }
    const rope=ropes?.segments[0];
    if(rope){
      const climb={...start,worldX:rope.x,worldY:(rope.y1+rope.y2)/2,grounded:false,contact:null,mode:'climb',ropeContact:rope};
      check(climb,['up'],{});
      check(climb,['right','jump'],{jumpPressed:true});
      covered.add('rope');
    }
  }
  handler.close();
  assert.equal(fields.length,122);
  assert.deepEqual(covered,new Set(['land','water','rope']));
});

test('LRSS ownership preserves prepared candidates and closes the original drivers once',()=>{
  const handler=new Handler({avatarId:'player:adventure'}),events=[];
  const map={prepare(){},close(time){events.push(['map',time]);},active:{runtime:{id:'original-map'}}};
  handler.maps=map;handler.combat={close(){events.push(['combat']);}};
  const initial={worldX:0,worldY:0,velocityX:0,velocityY:0};handler.movement=initial;
  const candidate={...initial,worldX:10};assert.equal(handler.movement,initial);
  assert.equal(handler.map,map.active.runtime);assert.throws(()=>handler.maps={...map});
  handler.movement=candidate;assert.equal(handler.avatar.movement,candidate);
  handler.close(123);handler.close(456);assert.deepEqual(events,[['combat'],['map',123]]);
  assert.throws(()=>handler.movement=initial);assert.throws(()=>handler.maps=map);
});

test('LRSS and MSC production source graphs cannot import the game or the rejected pilot',async()=>{
  const runtime=await build({entryPoints:[resolve(root,'lrss/index.mjs')],bundle:true,platform:'neutral',format:'esm',write:false,metafile:true});
  for(const input of Object.keys(runtime.metafile.inputs))assert.ok(!/projects\/|msc\/|src\/(runtime|presentation|content)/.test(input.replaceAll('\\','/')),input);
  async function files(dir){const result=[];for(const e of await readdir(dir,{withFileTypes:true})){
    const p=resolve(dir,e.name);if(e.isDirectory())result.push(...await files(p));else if(e.name.endsWith('.mjs'))result.push(p);
  }return result;}
  const components = resolve(root, 'src/presentation/components');
  const sources = [
    resolve(root, 'msc/components/ms-map-adapter/src'),
    resolve(root, 'src/presentation/appearance'),
    resolve(root, 'src/presentation/projection'),
    resolve(root, 'src/presentation/resources'),
    resolve(root, 'src/presentation/rendering'),
    resolve(root, 'src/content'),
    ...(await readdir(components)).map(name => resolve(components, name, 'src')),
  ];
  for(const directory of sources){
    for(const path of await files(directory)){
      const source=await readFile(path,'utf8');assert.doesNotMatch(source,/from\s*['"][^'"]*projects\/(world-travel|boss-battle)/,relative(root,path));
    }
  }
  const source=await readFile(resolve(root,'projects/world-travel/systems/adventure-map/subsystem.mjs'),'utf8');
  assert.match(source,/new Handler\(/);assert.doesNotMatch(source,/src\/runtime|apps\/lrss/);
});

test('the default server opens the original PWA and retires the unsupported prototype',async()=>{
  const server=createGameServer(resolve(root,'projects/world-travel'));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  try{
    const start=await fetch(origin,{redirect:'manual'});assert.equal(start.status,302);assert.equal(start.headers.get('location'),'/pwa/v2/world-travel/');
    const game=await fetch(origin+'/pwa/v2/world-travel/game.json');assert.equal(game.status,200);assert.equal((await game.json()).initial.subsystem,'base');
    for(const path of ['/play','/lrss','/lrss/client.js'])assert.equal((await fetch(origin+path)).status,410);
    assert.equal((await fetch(origin+'/pwa/v2/world-travel/%2e%2e%2fpackage.json')).status,404);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
