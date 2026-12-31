/** Reconstruct individual spikes from the original windows, without combining clocks. */
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const [dir,csv,begin='1']=process.argv.slice(2);
const first=Number(begin);
if(!dir||!Number.isSafeInteger(first)||first<1)throw Error('Usage: node usb-events.mjs USB_DIR [NEW_EVENTS.csv] [FIRST_PAIR]');
const lines=['版本,组别,地图,窗口,时间线,开始ms,持续ms,之前按键,开始距按键ms,重叠页面长任务,附近怪物数,攻击中,特效节点,伤害数字,证据'];
// Original controls were also recorded for other revisions. Only include
// complete pairs from the five rounds used for this candidate's summary.
const records=readdirSync(dir).filter(f=>/^trial-(timing-)?(original|candidate)-[0-9]+-[0-9]+[.]json$/.test(f))
  .map(f=>[f,JSON.parse(readFileSync(join(dir,f),'utf8'))]).filter(([,r])=>!r.failure)
  .filter(([,r])=>r.n>=first&&r.n<first+5)
  .sort((a,b)=>a[1].start-b[1].start);
for(const mode of ['', 'timing-']){
  if(mode && !records.some(([,r])=>r.name.startsWith(mode)))continue;
  for(let n=first;n<first+5;n++)for(const name of ['original','candidate']){
    assert.equal(records.filter(([,r])=>r.name===mode+name&&r.n===n).length,1,'Incomplete pair '+n);
  }
}
const counts=new Map();
for(const [file,r] of records){
  for(const [i,{page,worker,offset,presented,raf,surface,label}] of r.windows.entries()){
    const keys=page.keys.filter(k=>k[1]==='keydown');
    function append(kind,start,duration){
      const key=keys.findLast(k=>k[0]<=start);
      const nearby=page.snapshots.findLast(s=>s[0]<=start);
      const tasks=page.tasks.filter(([t,d])=>t<start+duration && t+d>start);
      const group=[r.name,kind,label,key?.[2]??'-'].join('/');
      counts.set(group,(counts.get(group)??0)+1);
      lines.push([r.name,r.n,r.trips[i].id,label,kind,Math.round(start-page.start),duration.toFixed(2),
        key?.[2],key&&Math.round(start-key[0]),tasks.length,nearby?.[4],nearby?.[6],nearby?.[7],nearby?.[8],file].join(','));
    }
    for(const [kind,stamps,metrics,shift] of [['page',page.frames,raf,0],['surface',presented,surface,offset]]){
      let total=0;
      for(let j=1;j<stamps.length;j++){
        const ms=+(stamps[j]-stamps[j-1]).toFixed(2);
        if(ms<=100)continue;
        append(kind,stamps[j-1]+shift,ms);total++;
      }
      assert.equal(total,metrics.over100);
    }
    if(worker){
      for(const b of worker.log){
        const t=worker.origin+b.t;
        if(t<page.start || t+b.duration>page.end)continue;
        for(const [,at,ms] of b.ticks)if(ms>100)append('worker',worker.origin+at,ms);
      }
    }
  }
}
console.log(records.length,'runs,',lines.length-1,'intervals longer than 100 ms');
for(const [key,count] of counts)console.log(key,count);
if(csv)writeFileSync(csv,lines.join('\n')+'\n',{flag:'wx'});
