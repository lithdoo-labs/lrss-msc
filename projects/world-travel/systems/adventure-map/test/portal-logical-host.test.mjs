import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {loadBaselineMapRuntime,root,baselineCommit} from '../../../../../tests/helpers/baseline-map-runtime.mjs';
import {planSameMapPortalCommit,planCrossMapPortalCommit} from '../portal/host/portal-transaction.mjs';
import {planSameMapPortalArrival,planCrossMapPortalArrival} from '../portal/logic/portal-logical-transaction.mjs';
import {evaluatePortalOnUpEdge,evaluatePortalCandidate} from '../portal/logic/portal-decision.mjs';
import {prepareSkillMap} from '../combat/mob/mob-skill-content.mjs';
import {mapEnvironmentIsSwim} from '../../../../../src/simulation/movement/map-environment.mjs';
import {decimalAttr} from '../presentation/render-attribute.mjs';
import {logicalMapInput} from '../hosts/logical-map-input.mjs';
const directory=resolve(root,'.work/lrss-portal-logical');
const records=JSON.parse(gunzipSync(await readFile(resolve(root,'tests/fixtures/original-runtime-records.json.gz'))));
const rawPlans=records.m87.entries.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>JSON.parse(Buffer.from(e.body,'base64')));
const plain=v=>JSON.parse(JSON.stringify(v));
const logicalField=({camera,...field})=>plain(field);
const reference=await loadBaselineMapRuntime({outputDirectory:directory,extraModules:['portal-transaction','portal-trigger','portal-automatic','portal-target-resolve','mob-skill-content','movement-render-projection','portal-scene-epoch',
  'back-view-projection','obj-flow-view-projection','render-node-patches']});
const source=execFileSync('git',['show',`${baselineCommit}:projects/world-travel/systems/adventure-map/portal-runtime-bridge.mjs`],{cwd:root,encoding:'utf8'});
const evaluation=source.slice(source.indexOf('export function evaluatePortalOnUpEdge'),source.indexOf('export async function prepareCrossMapPortalCommit')).replaceAll('export function','function');
const original=runInNewContext(evaluation+'\n({evaluatePortalOnUpEdge,evaluatePortalCandidate})',{
  ...reference,mapEnvironmentIsSwim,
});

// The pinned renderer resized tiled backgrounds only. Supply the live viewport
// to its untiled layers too, then let its own camera math project both views.
function expectedArrivalProjection(projection,viewport) {
  const {root}=projection;
  const children=root.children.map(node=>{
    const layout=node.data?.layout;
    if(node.tag!=='ms-map-back'||!layout||layout.pinToViewportX||layout.pinToViewportY) return node;
    return {...node,data:{...node.data,layout:{...layout,viewportWidth:viewport.width,viewportHeight:viewport.height}}};
  });
  const camera={cameraX:Number(root.attrs['camera-x']),cameraY:Number(root.attrs['camera-y'])};
  const patches=reference.projectBackCameraUpdates(children,camera);
  return {...projection,root:{...root,children:reference.applyProjectionPatches(children,patches)}};
}

// Keep the pinned renderer as the oracle for local depth and the complete scene.
function expectedLocalArrival(commit,viewport) {
  const movementState=commit.movementState.medium==='water'
    ? {...commit.movementState,layer:7,platform:0} : commit.movementState;
  const player={...commit.fieldState.player,controllerFlag:1,layer:movementState.layer,zM:movementState.platform};
  const fieldState={...commit.fieldState,player};
  const expected={...commit,movementState,fieldState};
  if(commit.crossMap){
    expected.projection=expectedArrivalProjection(commit.projection,viewport);
    const root=reference.applySceneEpochToRenderRoot(expected.projection.root,commit.sceneEpoch);
    const initial=reference.projectInitialMovementRoot(root,fieldState,commit.camera);
    // The pinned client deferred these offsets until the camera moved.
    expected.renderRoot={...initial,children:reference.applyProjectionPatches(initial.children,[
      ...reference.projectBackCameraUpdates(initial.children,commit.camera),
      ...reference.projectObjFlowCameraUpdates(initial.children,commit.camera),
    ])};
  }
  return expected;
}

test('logical Portal planning matches pinned behavior with corrected local depth and arrival camera on 122 original maps',async()=>{
  let commits=0,decisions=0;const trace=createHash('sha256');
  for(const raw of rawPlans){
    const old=structuredClone(raw),current=structuredClone(raw);
    old.mobPlan=await reference.prepareSkillMap(old.mobPlan);current.mobPlan=await prepareSkillMap(current.mobPlan);
    const targetPortal=old.portalLogicalIndex.entries.find(p=>p.type===0)??old.portalLogicalIndex.entries[0];
    assert.ok(targetPortal);
    for(const [facing,viewport] of [['left',{width:800,height:600}],['right',{width:1280,height:720}]]){
      const input={activePlan:old,sourcePlan:old,targetPlan:old,fieldState:old.fieldState,
        movementState:{facing},sourcePortal:targetPortal,targetPortal,viewport,travelToken:7,nextSceneEpoch:9};
      const nextInput={...input,activePlan:current,sourcePlan:current,targetPlan:current};
      const same=expectedLocalArrival(reference.planSameMapPortalCommit(input));
      const cross=expectedLocalArrival(reference.planCrossMapPortalCommit(input),viewport);
      assert.deepEqual(plain(planSameMapPortalCommit(nextInput)),plain(same),raw.mapId+' same');
      assert.deepEqual(plain(planCrossMapPortalCommit(nextInput)),plain(cross),raw.mapId+' cross');
      const noRender={...current};Object.defineProperty(noRender,'root',{get(){throw Error('logical arrival read Render root');}});
      const logicSame=planSameMapPortalArrival({...nextInput,activePlan:noRender});
      const logicCross=planCrossMapPortalArrival({...nextInput,targetPlan:noRender});
      for(const [actual,expected] of [[logicSame,same],[logicCross,cross]]){
        assert.deepEqual(plain(actual.movementState),plain(expected.movementState));
        assert.deepEqual(logicalField(actual.fieldState),logicalField(expected.fieldState));
        assert.equal(actual.sceneEpoch,expected.sceneEpoch);assert.equal('renderRoot' in actual,false);assert.equal('camera' in actual,false);
        trace.update(JSON.stringify(actual.movementState));commits++;
      }
    }
    for(const portal of old.portalLogicalIndex.entries)for(const offset of [-21,0,21]){
      const fieldState={...old.fieldState,player:{...old.fieldState.player,worldX:portal.x+offset,worldY:portal.y}};
      for(const grounded of [false,true]){
        const input={activePlan:old,portalIndex:old.portalLogicalIndex,fieldState,
          movementState:{facing:'right',grounded,contact:grounded?{}:null},viewport:{width:800,height:600}};
        const expected=original.evaluatePortalOnUpEdge(input);
        const actual=evaluatePortalOnUpEdge({...input,activePlan:current,portalIndex:current.portalLogicalIndex});
        assert.equal(actual.type,expected.type);
        if(actual.type==='same-map'){
          const arrival=expectedLocalArrival(expected.commit);
          assert.deepEqual(plain(actual.commit.movementState),plain(arrival.movementState));
          assert.deepEqual(logicalField(actual.commit.fieldState),logicalField(arrival.fieldState));
        }else assert.deepEqual(plain(actual),plain(expected));
        trace.update(JSON.stringify(plain(actual.type==='same-map'?actual.commit.movementState:actual)));decisions++;
      }
    }
  }
  await writeFile(resolve(directory,'planning-comparison.json'),JSON.stringify({status:'passed',baselineCommit,maps:rawPlans.length,commits,decisions,sha256:trace.digest('hex'),
    scope:'Two facing/viewport combinations at an original anchor per map, full production projections, logical arrivals with forbidden root reads, all portal Up rectangles at three X offsets and two support states.'},null,2)+'\n');
});

test('shared Render numeric conversion preserves all seven original copies including errors',async()=>{
  const paths=['back-view-projection','obj-flow-view-projection','viewport-view-projection','movement-render-projection','field-scene-runtime','subsystem','avatar-locomotion'];
  let checks=0;
  for(const name of paths){
    const text=execFileSync('git',['show',`${baselineCommit}:projects/world-travel/systems/adventure-map/${name}.mjs`],{cwd:root,encoding:'utf8'});
    const fn=name==='avatar-locomotion'?text.slice(text.indexOf('  const decimal ='),text.indexOf('  return Object.freeze({',text.indexOf('  const decimal =')))+'\ndecimal'
      :text.slice(text.indexOf('function decimalAttr('),text.indexOf('\n}',text.indexOf('function decimalAttr('))+2)+'\ndecimalAttr';
    const old=runInNewContext(fn);
    const outcome=(f,v)=>{try{return {value:f(v)};}catch(e){return {error:e.name,message:e.message};}};
    for(const value of [0,-0,1,-1,0.125,Number.MAX_VALUE,NaN,Infinity,-Infinity,'1',null,undefined]){
      assert.deepEqual(outcome(decimalAttr,value),outcome(old,value),name);checks++;
    }
  }
  await writeFile(resolve(directory,'numeric-comparison.json'),JSON.stringify({status:'passed',copies:paths.length,checks})+'\n');
});

test('independent logical Portal dispatch preserves gate publication, original targets and cancellation boundaries',async()=>{
  const {createWorldTravelLogicalHost}=await import('../hosts/logical-host.mjs');
  const {createMapRuntime,createMapInstanceAllocator}=await import('../map/map-runtime-state.mjs');
  const {buildCanonicalMobOrdinaryAttackContent}=await import('../../../scripts/pwa/read-mob-ordinary-attack-content.mjs');
  const {buildCanonicalAdventureMapSimulationPlanContent}=await import('../../../scripts/pwa/read-adventure-map-simulation-plan.mjs');
  const {buildCanonicalAdventureFieldPlanContent}=await import('../../../scripts/pwa/read-adventure-field-plan.mjs');
  const {buildCanonicalAdventureSkillContent}=await import('../../../scripts/pwa/read-adventure-skill-content.mjs');
  const {assertPublishedPlayerAttackContent}=await import('../../../scripts/pwa/validate-player-attack-content.mjs');
  const {buildCanonicalAdventureAvatarContent}=await import('../../../scripts/pwa/read-adventure-fsdb.mjs');
  const {projectAvatarFromPlan}=await import('../../../../../src/presentation/components/ms-avatar/src/plan-projection.mjs');
  const {loadSkillPresentationPlan}=await import('../presentation/combat/skill-presentation.mjs');
  const {contactContent}=await import('../../../test/contact-content-harness.mjs');
  const {prepareContactVisuals}=await import('../combat/contact/contact-runtime.mjs');
  const {buildArrivalMovementState}=await import('../portal/logic/portal-arrival.mjs');
  const {createContactRandom}=await import('../combat/contact/contact-random.mjs');
  const {createAttackRandom}=await import('../combat/player/player-attack-random.mjs');
  const ordinaryContent=await buildCanonicalMobOrdinaryAttackContent(),plans=new Map();
  for(const mapId of ['222000000','222000001']){
    const {plan:mobPlan}=await buildCanonicalAdventureMapSimulationPlanContent({mapId,formatVersion:4,ordinaryContent});
    plans.set(mapId,(await buildCanonicalAdventureFieldPlanContent({mapId,mobPlan})).plan);
  }
  const built=await buildCanonicalAdventureAvatarContent(),avatar=projectAvatarFromPlan(built.plan,{expressionPlans:built.feedbackPlans});
  const skillPlan=await loadSkillPresentationPlan(contactContent,null,{includeDamageGlyphs:true}),visuals=prepareContactVisuals(avatar,skillPlan);
  const contentPlan=assertPublishedPlayerAttackContent((await buildCanonicalAdventureSkillContent({playerAttackFormat:2})).entries,{formatVersion:2});
  const make=(id='222000001',name='out00')=>{
    const plan=plans.get(id),portal=plan.portalLogicalIndex.entries.find(p=>p.name===name),instances=createMapInstanceAllocator();
    const runtime=createMapRuntime(plan.mobPlan,instances,{attackRngState:createAttackRandom(7),
      combatContext:{playerId:'player:adventure',playerSessionToken:'portal-host-test',sceneEpoch:1,contextRevision:0}});
    const movement=buildArrivalMovementState(portal,plan.footholdCollisionPlan,{mapEnvironment:plan.mapEnvironment});
    const input=logicalMapInput(plan);assert.equal('root' in input,false);assert.equal(input.mobPlan,plan.mobPlan);
    return createWorldTravelLogicalHost({runtime,instances,fieldPlan:input,movement,skillPlan,avatar,visuals,contentPlan,
      resultRandom:createContactRandom({id:'result',seed:13}),jitterRandom:createContactRandom({id:'jitter',seed:17})});
  };
  const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
  const rows=[];
  for(const scenario of ['success','load-failed','cancel-during-load','parent-abort','wrong-map','missing-target','duplicate-target','reject-publication','tick-after-preparation','old-decision']){
    const host=make(),identity=host.avatar,gate=reference.createAutomaticPortalGate(),plan=plans.get('222000001');
    const before=host.inspect(),tick=host.preparePortalTicks(8);
    assert.equal(tick.executed,1,'automatic travel stops the private Tick batch at original contact');
    assert.throws(()=>tick.portalDecision,/not committed/);
    assert.throws(()=>tick.publish(()=>{throw Error('tick publication rejected');}),/tick publication rejected/);
    assert.deepEqual(host.inspect(),before);tick.commit();
    const decision=tick.portalDecision,after=host.inspect();
    const selected=gate.poll(plan.portalLogicalIndex,{worldX:after.movement.worldX,worldY:after.movement.worldY});
    assert.equal(decision.sourcePortal.name,selected.name);assert.equal(decision.type,'cross-map');
    if(scenario==='old-decision'){
      host.preparePortalTicks(1).commit();assert.throws(()=>host.preparePortal(decision,()=>assert.fail('stale loader')),/stale/);
      host.close();rows.push({scenario,status:'passed'});continue;
    }
    const pendingTick=host.prepareTicks(1),pending=deferred(),parent=new AbortController();let requested;
    const loading=host.preparePortal(decision,request=>{requested=request;return pending.promise;},{now:100,signal:parent.signal});
    const observed=loading.then(value=>({value}),error=>({error}));
    assert.equal(requested.targetMapId,'222000000');assert.equal(requested.sourcePortal.name,'out00');
    assert.equal(host.inspectPortalTravel().phase,'preparing');assert.equal(host.portalOnUp().type,'none');
    assert.throws(()=>pendingTick.commit(),/stale/,'an old Tick must not erase the preparing marker');
    const during=host.preparePortalTicks(4);during.commit();assert.equal(during.portalDecision,null);
    assert.equal(host.inspect().runtime.simulationTimeMs,100);
    if(scenario==='load-failed')pending.reject(Object.assign(Error('read failed'),{code:'CONTENT_MISSING'}));
    else{
      if(scenario==='cancel-during-load')host.cancelTransfer();
      if(scenario==='parent-abort')parent.abort();
      let targetPlan=plans.get(scenario==='wrong-map'?'222000001':'222000000');
      if(scenario==='missing-target'||scenario==='duplicate-target'){
        const entries=targetPlan.portalLogicalIndex.entries.filter(p=>p.name!=='in00');
        if(scenario==='duplicate-target')entries.push(...Array(2).fill(targetPlan.portalLogicalIndex.entries.find(p=>p.name==='in00')));
        targetPlan={...targetPlan,portalLogicalIndex:{...targetPlan.portalLogicalIndex,entries}};
      }
      pending.resolve({targetPlan:logicalMapInput(targetPlan)});
    }
    const result=await observed;
    if(['load-failed','cancel-during-load','parent-abort','wrong-map','missing-target','duplicate-target'].includes(scenario)){
      assert.ok(result.error,scenario);assert.equal(host.inspect().runtime.plan.mapId,'222000001');assert.equal(host.inspectPortalTravel().phase,'idle');
      assert.equal(host.avatar,identity);assert.equal(host.inspectCache().entries.length,0);
      const noRetry=host.preparePortalTicks(1);noRetry.commit();assert.equal(noRetry.portalDecision,null,'continuous failed overlap is consumed');
    }else{
      assert.ifError(result.error);const ticket=result.value,source=host.inspect();
      if(scenario==='tick-after-preparation'){
        host.preparePortalTicks(1).commit();assert.throws(()=>ticket.publish(()=>assert.fail('stale publication')),/stale/);
      }else if(scenario==='reject-publication'){
        assert.throws(()=>ticket.publish(()=>{throw Error('rejected arrival');}),/rejected arrival/);
        assert.deepEqual(host.inspect(),source);assert.equal(host.inspectPortalTravel().phase,'idle');
        const retry=await host.preparePortal(host.portalOnUp(),async()=>({targetPlan:logicalMapInput(plans.get('222000000'))}),{now:101});retry.publish(()=>{});
      }else ticket.publish(()=>{});
      if(scenario!=='tick-after-preparation'){
        assert.equal(host.inspect().runtime.plan.mapId,'222000000');assert.equal(host.avatar,identity);
        assert.equal(host.inspectCache().entries[0].snapshot.simulationTimeMs,100);
        assert.equal(host.inspectPortalTravel().phase,'committed');
        const up=host.portalOnUp();assert.equal(up.type,'cross-map');
        const back=await host.preparePortal(up,async()=>({targetPlan:logicalMapInput(plans.get('222000001'))}),{now:102});back.publish(()=>{});
        assert.equal(host.inspect().runtime.instanceGeneration,1);assert.equal(host.avatar,identity);
      }
    }
    host.close();rows.push({scenario,status:'passed'});
  }
  const same=make('222000000','ph00'),before=same.inspect(),decision=same.portalOnUp();assert.equal(decision.type,'same-map');
  const expected=original.evaluatePortalOnUpEdge({activePlan:plans.get('222000000'),portalIndex:plans.get('222000000').portalLogicalIndex,
    fieldState:{...plans.get('222000000').fieldState,player:{...plans.get('222000000').fieldState.player,...before.movement}},movementState:before.movement,viewport:{width:800,height:600}});
  const ticket=same.preparePortal(decision);assert.equal(typeof ticket.then,'undefined','same-map preparation remains synchronous');
  assert.throws(()=>ticket.publish(()=>{throw Error('same map rejected');}),/same map rejected/);assert.deepEqual(same.inspect(),before);
  ticket.publish(()=>{});assert.deepEqual(same.inspect().movement,plain(expected.commit.movementState));same.close();rows.push({scenario:'same-map-retry',status:'passed'});
  const blocked=make(),blockedTick=blocked.preparePortalTicks(4,{ready:false});blockedTick.commit();assert.equal(blockedTick.portalDecision,null);
  const unblocked=blocked.preparePortalTicks(4);assert.equal(unblocked.executed,1);unblocked.commit();assert.equal(unblocked.portalDecision.type,'cross-map');blocked.close();
  rows.push({scenario:'readiness-does-not-consume-overlap',status:'passed'});
  for(const scenario of ['close-during-load','old-load-cannot-clear-new','cancel-prepared-target']){
    const host=make(),tick=host.preparePortalTicks(1);tick.commit();const d=deferred();
    const first=host.preparePortal(tick.portalDecision,()=>d.promise,{now:100}).then(value=>({value}),error=>({error}));
    if(scenario==='close-during-load'){host.close();d.resolve({targetPlan:logicalMapInput(plans.get('222000000'))});assert.ok((await first).error);}
    else if(scenario==='old-load-cannot-clear-new'){
      host.cancelTransfer();const newer=deferred();const second=host.preparePortal(host.portalOnUp(),()=>newer.promise,{now:101});
      d.reject(Error('old load failed'));assert.ok((await first).error);assert.equal(host.inspectPortalTravel().phase,'preparing');
      newer.resolve({targetPlan:logicalMapInput(plans.get('222000000'))});(await second).publish(()=>{});host.close();
    }else{
      d.resolve({targetPlan:logicalMapInput(plans.get('222000000'))});const ticket=(await first).value;ticket.cancel();
      assert.equal(host.inspectPortalTravel().phase,'idle');assert.throws(()=>ticket.publish(()=>assert.fail('cancelled target')),/stale/);host.close();
    }
    rows.push({scenario,status:'passed'});
  }
  await writeFile(resolve(directory,'dispatch-comparison.json'),JSON.stringify({status:'passed',baselineCommit,rows,
    scope:'Real original 222000001 out00 / 222000000 in00 and hidden ph00 Portal edges. Explicit initial placement at original portal anchors; no natural browser reachability claim.'},null,2)+'\n');
});
