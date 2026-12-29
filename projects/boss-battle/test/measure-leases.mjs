import assert from 'node:assert/strict';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {collectRenderResources as images} from '../../../src/presentation/rendering/render-preparation.mjs';
import {equipLoadout} from '../systems/boss-map/skill/loadout.mjs';
import {fields as settingsFields} from '../systems/game-settings/settings.mjs';
import {RENDER_RESOURCE_DEFAULTS} from '../../../src/presentation/resources/render-resource-service.mjs';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');
const decode = e => JSON.parse(Buffer.from(e.body,'base64'));
const key = r => r.namespace+'/'+r.key;

// A controlled overlap, independent of the full-route browser timings. The real
// preloader and render service share the same byte source and default budget.
export async function measure(t,mapId,output,dir='../dist/') {
  const clock=mapId==='220080001', cave=mapId==='230040420';
  const {content}=JSON.parse(await readFile(new URL(dir+'installation-bundle.json',import.meta.url)));
  const {skillAudit}=JSON.parse(await readFile(new URL(dir+'build-report.json',import.meta.url)));
  const script=content.find(e=>e.key==='core-preload/core-preload.browser.js');
  const fields=content.filter(e=>e.namespace==='struct.BossBattleField').map(decode);
  const arena=fields.find(f=>f.mapId===mapId), market=fields.find(f=>f.mapId==='910000000');
  const roles=content.filter(e=>e.namespace==='struct.BossBattleLoadouts' && e.key!=='preview');
  const actions=Object.entries(arena.boss.onDemand).flatMap(([id,table])=>
    Object.entries(table).map(([name,data])=>({name:id+'/'+name,resources:images(data),tail:images(data.effect)})));
  const unique=new Set();
  // Atlas declarations are cropped views. This preloader requires the exact PNG dimensions.
  const sheets=new Map(content.filter(e=>e.namespace==='resource.Avatar' && e.mime==='image/png')
    .map(e=>[key(e),Buffer.from(e.body,'base64')]));
  const add=group=>group.map(d=>{
    const id=key(d.resource);
    unique.add(id);
    if (!sheets.has(id)) return d;
    const width=sheets.get(id).readUInt32BE(16), height=sheets.get(id).readUInt32BE(20);
    assert.ok(width>=d.width && height>=d.height);
    return {...d,width,height};
  });
  const cost=group=>group.reduce((sum,d)=>sum+4*d.width*d.height,0);
  const audit=cave && skillAudit.residency.find(s=>s.map===mapId);
  const overlap=audit?.parallel?.rgba ?? (cave && audit.pairs.reduce((a,b)=>a.rgba>b.rgba?a:b));
  const selected=cave ? overlap.actions.map(name=>actions.find(a=>a.name===name)) :
    clock ? ['attack1','skill2'].map(k=>actions.find(a=>a.name==='8500001/'+k)) :
    actions.filter(x=>x.tail.length).sort((a,b)=>cost(b.resources)-cost(a.resources)).slice(0,2);
  const departures=[];
  for (let i=0;i<selected.length;i+=2) {
    const lane=selected.slice(i,i+2);
    const action=lane.find(a=>a.tail.length);
    assert.ok(action);
    departures.push(action);
    for (const group of lane) add(group.resources);
  }
  // Carry a distinct older attack effect per side into the four-group witness.
  const extra=audit?.parallel ? arena.boss.event.sequence.map(id=>{
    const candidates=actions.filter(a=>a.name.startsWith(id+'/') && !selected.includes(a) && a.tail.length);
    const action=candidates.sort((a,b)=>cost(b.tail)-cost(a.tail))[0];
    add(action.tail);
    return action;
  }) : [];
  const rows=[{key:'dragon-knight'},...roles].map(entry=>{
    const preset=entry.body && decode(entry);
    const outfit=f=>preset?equipLoadout(f,preset):f;
    const f=outfit(arena);
    const world=f.root.children.filter(n=>n.tag!=='ms-effect' && n.key!==f.player.nodeKey);
    const base=add(images([f.root,preset?.set,f.boss.glyphs,f.boss.incomingGlyphs,f.drops?.clips]));
    const map=add(images(outfit(market).root.children.filter(n=>n.tag!=='ms-effect' && n.key!==market.player.nodeKey)));
    const unique=new Map([...base,...selected.flatMap(a=>a.resources),...extra.flatMap(a=>a.tail)]
      .map(d=>[key(d.resource),d]));
    return {role:entry.key,withEarlier:cost([...unique.values()]),overlapTest:!clock && !cave,preflight:images(world),base,map};
  });
  const loadouts=settingsFields.find(field=>field.key==='loadout').options;
  assert.deepEqual(rows.map(row=>row.role).sort(),loadouts.map(option=>option.value).sort());
  const browser=await chromium.launch();
  const report={version:browser.version(),actions:selected.map(a=>a.name),older:extra.map(a=>a.name),rows:[]};
  try {
    const page=await browser.newPage();
    await page.addScriptTag({content:Buffer.from(script.body,'base64').toString()});
    const bytes=content.filter(e=>unique.has(key(e))).map(e=>[key(e),e.body]);
    assert.equal(bytes.length,unique.size);
    for (let i=0;i<bytes.length;i+=64) await page.evaluate(batch=>{
      globalThis.png ??=new Map();
      for (const pair of batch) png.set(...pair);
    },bytes.slice(i,i+64));
    for (const row of rows) {
      const results=await page.evaluate(async ({row,selected,departures,extra})=>{
        const slow=new Set(extra.flatMap(a=>a.tail.map(d=>d.resource.namespace+'/'+d.resource.key)));
        let delayed=0;
        const client={async resource(db,ns,key,contentVersion) {
          if(slow.has(ns+'/'+key)) {
            delayed++;
            await new Promise(resolve=>setTimeout(resolve,80));
          }
          const bytes=Uint8Array.fromBase64(png.get(ns+'/'+key));
          return {bytes,mime:'image/png',contentVersion};
        }};
        const registry=()=>globalThis[Symbol.for('adventure-island.render-resources.v1')].clients.get(client);
        const timeline=[], peak={active:0,queued:0,bytes:0,refs:0,inUse:0,idleBytes:0,pendingBytes:0,raw:0};
        const sample=()=>{
          const {bytes,refs,active,queued,entries,evictions,decodes,reads}=registry().diagnostics();
          const inUse=[...registry().records.values()].reduce((n,e)=>n+(e.refs?e.bytes:0),0);
          const pendingBytes=[...registry().records.values()].reduce((n,e)=>n+(!e.bitmap?e.bytes:0),0);
          const snapshot={bytes,raw:reads.bytes,refs,active,queued,entries,evictions,decodes,inUse,idleBytes:bytes-inUse,pendingBytes};
          for (const name in peak) peak[name]=Math.max(peak[name],snapshot[name]);
          return snapshot;
        };
        const mark=stage=>timeline.push({stage,...sample()});
        const hold=async (token,resources)=>{
          const node=document.createElement('bb-core-preload');
          const ready=new Promise((resolve,reject)=>node.receiveRenderContext({resources:client,
            emitCustomEvent(name,data) {
              if (data.token!==token || !data.ready) reject(Error(row.role+' '+token+' failed'));
              else resolve();
            }}));
          document.body.append(node);
          node.receiveRenderData({request:{token,resources}});
          sample();
          await ready;
          mark(token);
          return ()=>node.remove();
        };
        const acquireAll=async (label,groups,part='resources')=>{
          const held=await Promise.all(groups.map((a,i)=>a[part].length ?
            hold(groups.length===1?label:label+'-'+i,a[part]) : ()=>{}));
          return ()=>held.forEach(drop=>drop());
        };
        const preflight=await hold('preflight',row.preflight);
        const timer=setInterval(sample,5);
        const service=registry(), acquire=service.acquire.bind(service);
        const errors=new Set();
        service.acquire=(...args)=>{
          const lease=acquire(...args);
          lease.ready.catch(e=>{if(e.name!=='AbortError') errors.add(e.code);});
          return lease;
        };
        try {
          const base=await hold('base',row.base);
          preflight();
          mark('entered');
          for (let order=0;order<2;order++) {
            const old=selected.filter((_,i)=>i%2===order);
            const next=selected.filter((_,i)=>i%2!==order);
            const current=await acquireAll('playing',old);
            const tail=await acquireAll('tail',old,'tail');
            const candidate=await acquireAll('candidate',next);
            mark('playing-and-ready');
            current();
            const peer=await acquireAll('peer',next);
            candidate();
            mark('adopted');
            peer();
            tail();
            mark('base-only');
          }
          if (extra.length) {
            const tails=await acquireAll('older',extra,'tail');
            const active=await acquireAll('both',selected);
            mark('four-plus-two-tails');
            active();
            tails();
          }
          const pending=await acquireAll('cancel',departures);
          // Negative control. Decoding every target sprite before removing the
          // old scene would bypass travel's byte-only preflight and exhaust the service.
          if (row.overlapTest) {
            let blocked=false;
            try {
              const leave=await hold('overlap',row.map);
              leave();
            } catch (error) {
              if (!errors.has('RESOURCE_LIMIT')) throw error;
              blocked=true;
              mark('over-limit');
            }
            if (!blocked) throw Error('expected an over-budget overlap');
          }
          // The installed route verifies bytes, replaces the old domain, then
          // decodes the target. Keep an in-use tail across the handoff.
          const tail=await acquireAll('leaving-tail',departures,'tail');
          pending();
          base();
          const market=await hold('return',row.map);
          tail();
          mark('departed');
          market();
          mark('idle');
          return {role:row.role,config:registry().config,peak,timeline,delayed};
        } finally {clearInterval(timer);}
      },{row,selected,departures,extra});
      assert.deepEqual(results.config,RENDER_RESOURCE_DEFAULTS);
      for (const snap of results.timeline) {
        if (snap.stage==='entered' || snap.stage==='base-only') assert.equal(snap.refs,row.base.length);
        if (snap.stage==='return') assert.equal(snap.refs,row.map.length+departures.reduce((n,a)=>n+a.tail.length,0));
        if (snap.stage==='departed') assert.equal(snap.refs,row.map.length);
        if (snap.stage==='idle') assert.equal(snap.refs,0);
        if (snap.stage==='idle') assert.equal(snap.active+snap.queued,0);
      }
      if (clock || cave) {
        const audit=skillAudit.residency.find(s=>s.map===mapId && s.role===row.role);
        const peak=audit.parallel?.rgba.rgba ?? Math.max(...audit.pairs.map(pair=>pair.rgba));
        for(const s of results.timeline.filter(s=>s.stage==='playing-and-ready')) assert.equal(s.inUse,peak);
        if(extra.length) {
          assert.ok(results.delayed>0);
          assert.equal(results.timeline.find(s=>s.stage==='four-plus-two-tails').inUse,row.withEarlier);
        }
        assert.equal(results.peak.inUse,extra.length?row.withEarlier:peak);
        assert.ok(results.peak.raw<=results.config.maxRawBytes);
        assert.equal(results.timeline.at(-1).inUse,0);
      }
      assert.ok(results.peak.bytes<=results.config.maxDecodedBytes);
      t.diagnostic(JSON.stringify({role:row.role,...results.peak,idle:results.timeline.at(-1)}));
      report.rows.push(results);
    }
  } finally {await browser.close();}
  await mkdir(new URL('../.work/',import.meta.url),{recursive:true});
  await writeFile(new URL('../.work/'+output+'.json',import.meta.url),JSON.stringify(report,null,2));
}
