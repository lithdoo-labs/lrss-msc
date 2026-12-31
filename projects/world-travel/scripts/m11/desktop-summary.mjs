/** Summarize five pairs of actual desktop PWA runs. This does not certify a source build. */
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const json = async (dir,name)=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'));

export async function compareDesktop(directory,versions,ids,csv) {
  const rows = ['组别,版本,UTC,浏览器版本,视口,DPR,安装包ID,新装ms,断网重载ms,轮次,来源ID,目标ID,导航点,按键至就绪ms,页面帧数,P50ms,P95ms,P99ms,最大ms,超过40ms,超过100ms,页面堆字节,从按键至采样结束长任务数,调度警告数,本地证据'];
  const percentile = (xs,p) => xs.toSorted((a,b) => a-b)[Math.ceil(xs.length*p)-1];

  const runs = [[],[]];
  let previous = 0, environment;
  for (let trial=1;trial<=5;trial++) {
    for (const [i,version] of versions.entries()) {
      const file = 'ab-'+version+'-'+trial;
      const run = await json(directory,file);
      assert.equal(run.bundleId,ids[i]);
      assert.deepEqual(run.errors,[]);
      assert.ok(Date.parse(run.start)>previous, 'Expect original and candidate in alternating order');
      previous = Date.parse(run.start);
      environment ??= run.environment;
      assert.deepEqual(run.environment,environment);
      assert.equal(environment.visibility,'visible');
      assert.equal(run.runs.length,4);
      let source = '910000000';
      for (const [j,scene] of run.runs.entries()) {
        const {width,height,dpr} = environment;
        assert.equal(scene.mapId,j%2 ? '200020000':'200000000');
        assert.equal(scene.round,1+Math.floor(j/2));
        assert.ok(scene.count === scene.frames.length && scene.count>0);
        for (const p of [50,95,99]) assert.equal(scene['p'+p],percentile(scene.frames,p/100));
        for (const limit of [40,100]) assert.equal(scene['over'+limit],scene.frames.filter(x => x>limit).length);
        assert.equal(scene.max,Math.max(...scene.frames));
        rows.push([trial,version,run.start,run.browser,width+'x'+height,dpr,run.bundleId,run.installMs,
          run.offlineReloadMs,scene.round,source,scene.mapId,j%2?'13':'0',scene.holdToReadyMs,
          scene.count,scene.p50,scene.p95,scene.p99,scene.max,scene.over40,scene.over100,scene.pageHeapUsed,
          scene.tasks.length,run.schedulerWarnings.length,file+'.json'].join(','));
        source = scene.mapId;
      }
      runs[i].push(run);
    }
  }
  const summary = xs => ({p50:percentile(xs,.5),p95:percentile(xs,.95),max:Math.max(...xs)});
  for (const [i,list] of runs.entries()) {
    console.log(versions[i],JSON.stringify({install:summary(list.map(r=>r.installMs)),
      reload:summary(list.map(r=>r.offlineReloadMs)),warnings:list.flatMap(r=>r.schedulerWarnings)}));
  }
  for (let j=0;j<4;j++) {
    const data = runs.map(list=>list.map(r=>r.runs[j]));
    const stats = data.map(scenes=>({
      route:scenes[0].mapId,round:scenes[0].round,hold:summary(scenes.map(s=>s.holdToReadyMs)),
      p95:summary(scenes.map(s=>s.p95)),p99:summary(scenes.map(s=>s.p99)),
      max:Math.max(...scenes.map(s=>s.max)),over40:scenes.reduce((n,s)=>n+s.over40,0),
    }));
    const delta = k => 100*(stats[1][k].p50/stats[0][k].p50-1);
    console.log(JSON.stringify({stats,p95ChangePercent:delta('p95'),p99ChangePercent:delta('p99')}));
    if (delta('p95')>10 || delta('p99')>10) process.exitCode = 1;
  }
  if (csv) await writeFile(csv,rows.join('\n')+'\n',{flag:'wx'});
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [root,version,directory,csv]=process.argv.slice(2);
  assert.ok(version==='candidate' && directory,
    'Usage: node desktop-summary.mjs SNAPSHOTS REVISION RESULTS [NEW_ROUTES.csv]');
  const versions=['original',version];
  const ids=[];
  let content;
  for(const v of versions){
    const base=join(root,v);
    const installed=await json(base,'installation-index');
    content??=installed.content;
    assert.deepEqual(installed.content,content);
    ids.push((await json(base,'installation-launch')).bundleId);
  }
  assert.notEqual(...ids);
  await compareDesktop(directory,versions,ids,csv);
}
