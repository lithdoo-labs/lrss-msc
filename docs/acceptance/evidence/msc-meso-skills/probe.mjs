// Headless reference measurement only. A rendering constructor is a test failure.
// No game modules are rewritten. The probe reports visual and sound requests, not pixels.
import {pathToFileURL} from 'node:url';
const opath=(p)=>pathToFileURL(process.argv[2]+'/client/src/'+p+'.js')
const load = p => import(opath(p))
import {registerHooks} from 'node:module'
const disabled = 'data:text/javascript,' + encodeURIComponent(`
 class Disabled { constructor(){throw Error("Graphics disabled for reference measurements")} }
 export { Disabled as Container, Disabled as Sprite, Disabled as Texture, Disabled as Text,
 Disabled as Graphics, Disabled as ImageSource, Disabled as Rectangle, Disabled as Assets,
 Disabled as Application, Disabled as BitmapText, Disabled as RenderTexture, Disabled as Matrix,
 Disabled as ColorMatrixFilter, Disabled as Point, Disabled as Mesh, Disabled as TilingSprite };
`)
registerHooks({resolve(name,ctx,next){return name==='pixi.js'?{url:disabled,shortCircuit:true}:next(name,ctx)}});

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const {SkillAttack}=await load('skills/skill-attack')
const {SkillTargetController}=await load('skills/skill-target-controller')
const {SkillStateController,skillBuffSpecification}=await load('skills/skill-state-controller')
const {SkillSystem}=await load('skills/skill-system')
const {DropSystem}=await load('world/drop-system')
const {skillNumberDelay}=await load('combat/combat-presentation')
const {TemporaryStats,temporaryState,durationFrame}=await load('skills/temporary-stats')
const {weaponActionDuration,weaponActionRelease}=await load('combat/weapon-usage')
const {skillDamagePercent}=await load('skills/skill-damage')
const {mesoTouches}=await load('skills/skill-target-rules')
const P=4211003, B=4211006
const cases={}
const pick={id:P,properties:{},actions:['alert4']}
const bomb={id:B,properties:{},actions:['prone2']}
const point=(x,y=120)=>({x,y})
const fresh=()=>new DropSystem({schemaVersion:1,mobs:{}},{id:42,profile:{hp:1,meso:0}},
  [{x1:-500,y1:120,x2:500,y2:120,layer:0,group:1}])

const data = JSON.parse(readFileSync(0,'utf8'))
const pp=data.skills[P].levels[20]
const be=data.skills[B].levels[30]
const halfHeights=JSON.parse(readFileSync(new URL('../msc-drops/cms079.json',import.meta.url))).items.map(
  item=>Math.trunc(item.frames[0].height/2))


// Use the actual resolver, including resolveStatus and onPositiveHit.
// HP is a deterministic fixture. No stun rolls, venom, chain, real player stats or loot grants.
const invokePick=(skillId, damage, rolls, initial=10000, boss=false, active=true, stale=false)=>{
  const proc=Object.create(SkillAttack.prototype)
  const drops=fresh()
  let draws=0, lethal=null
  const roll=()=>{assert.ok(draws<rolls.length);return rolls[draws++]}
  const mob={...point(50),movement:"stationary-special",alive:true,hp:initial,deaths:Number(stale),template:{info:{boss}}}
  const damageTarget=(target,amount,hit)=>{
    if(!target.alive) return
    target.hp=Math.max(0,target.hp-amount)
    if(!target.hp){target.alive=false;lethal=hit.line+1}
  }
  const hooks={derivedStats:()=>({pickpocket:active?P:0}),skillLevel:id=>id===P?20:0,
    skillInfo:()=>pp,drops:()=>drops}
  Object.assign(proc,{field:{simulation:point(0),damageGenerator:{next:roll},hooks,damageTarget},
    context:{generator:{next:()=>99}},chain:{queue(){}}})
  proc.resolve({target:mob,generation:0,skill:{id:skillId,properties:{}},info:{prop:0},count:damage.length,
    damage,hit:{},critical:[],facing:1})
  const initialStates=drops.slots.slice(0,drops.count).map(s=>s.state)
  let first=null,land=null
  for(let time=30;time<=1050;time+=30){
    drops.step(30)
    if(drops.count && drops.slots[0].state==='launching') first??=time
    if(drops.count && drops.slots[0].state==='grounded') land??=time
  }
  return {skillId,damage,rolls,initial,boss,active,stale,draws,lethal,initialStates,
    ground:drops.slots.slice(0,drops.count).map(s=>[s.groundX,s.groundY]),first,land}
}
const six=Array(6).fill(120)
const success=Array(6).fill(0)
cases.proc={
  assaulter:invokePick(4211002,[150],[59]),
  all:invokePick(4201005,six,success),
  edges:invokePick(4201005,six,[59,60,0,99,10,61]),
  mixed:invokePick(4201005,[110,0,0,0,0,140],[1,2]),
  miss:invokePick(4201005,Array(6).fill(0),[]),
  lethal:invokePick(4201005,six,success,210),
  boss:invokePick(4201005,six,success,10000,true),
  bomb:invokePick(B,six,[]),
  off:invokePick(4201005,six,[],10000,false,false),
  stale:invokePick(4201005,six,[],10000,false,true,true)
}
assert.deepEqual(Object.values(cases.proc).map(row=>row.ground.length),[1,6,3,2,0,6,6,0,0,0])
assert.equal(cases.proc.lethal.lethal,2)


// Real temporary stats, state dispatch and expiry. Vitals and the avatar renderer are observers.
{
 const effects=new TemporaryStats()
 const calls=[]
 const system=Object.assign(Object.create(SkillSystem.prototype),{
   effects, catalog:{[P]:{classification:{hooks:[]}}}, time:0,wallTime:0,store:{profile:{skills:{[P]:{expiresAt:null}}}},
   states:new Map([[P,temporaryState("skill",P)]]),hooks:{startAction:name=>calls.push([name,effects.derived.pickpocket])},
   recompute(){effects.recompute()},resources:{},utilityController:{},combatController:{onDeath(){}},worldController:{onDeath(){}}
 })
 const state=Object.assign(Object.create(SkillStateController.prototype),{system,syncVitals(){},onDeath(){}})
 system.stateController=state
 const start=()=>state.cast(pick,pp,20)
 const s=system.states.get(P)
 const sample=()=>[s.remaining,effects.derived.pickpocket,durationFrame(s),effects.count]
 start()
 const sampled=[sample()]
 for(const delta of [11250,1,157499,11249,1]){
   system.advanceTimers(delta)
   sampled.push(sample())
 }
 assert.equal(effects.count,0)
 start()
 const cancel=state.cancel(P)
 assert.equal(effects.derived.pickpocket,0)
 start()
 system.onDeath()
 assert.equal(effects.count,0)
 cases.buff={spec:skillBuffSpecification(pick,pp),calls,sampled,cancel,death:effects.count}
}


// Controlled sources for the actual target controller. Quantities are reference inputs only.
const hits=['case,mob,overlapIds,openmsDamagePileIds,openmsLines,offsetsMs,model062MaskIds,model062DamageIds,model062GroupMembers,model062OffsetsMs']
const selection=['case,piles,mobs,facing,admitted,openmsOrder,spent,remaining,visuals,hitVoices,damagedMobs,numberLines']
const list=ids=>ids.join('|')||'-'
const ordinary=n=>Array.from({length:n},()=>({x:80,y:120,q:1}))
const target=(x=80,y=110)=>({active:true,left:x-5,right:x+5,top:y-5,bottom:y+5})
const mobs=n=>Array.from({length:n},()=>target())
async function run(name,input,bodies,options={}){
 const drops=fresh(), facing=options.left?-1:1
 let cursor=0
 const events=[],positions=[],resolved=[],ids=new Map()
 const resources={
  acquireSequence:async(skill,path,capacity)=>({path,capacity}),
  hasSlots:(seq,n)=>!options.busy && seq.capacity>=n,
  playSequence:(seq,p,props)=>{
    positions.push([seq.path,p.x,p.y,props.follow,props.facing])
    return {}
  },
  sound:(s,id)=>events.push(id),play:(s,id)=>events.push('draw-'+id)
 }
 for(const [i,d] of input.entries()){
   assert.ok(drops.spawnPickpocket(point(d.x),d.q??1))
   ids.set(drops.slots[i],i+1)
 }
 for(let i=0;i<35;i++) drops.step(30)
 for(const [i,d] of input.entries())Object.assign(drops.slots[i],{groundY:d.y??120,y:(d.y??120)+(d.bob??0)},d.patch)
 const system={resources,hooks:{drops:()=>drops,random:()=>options.oneVariant?0:((cursor++%9)+0.2)/9},hit(){throw Error('unexpected hit')}}
 const c=new SkillTargetController(system)
 c.mesoPresentation.halfHeights=halfHeights
 await c.mesoPresentation.prepare(bomb,{})
 const rect={left:be.lt[0],right:be.rb[0],top:be.lt[1],bottom:be.rb[1]}
 const record={skill:bomb,info:be,rectangle:rect}
 c.field={damageGenerator:{beginTarget(){}},skillAttackError:()=>null,simulation:{x:0,y:120,facing},skillCombat:{prepared:new Map([[B,record]])},
   hooks:{drops:()=>drops},beginTargetSkill(s,info,onHit){assert.equal(onHit,null);events.push('begin')}}
 c.mobs=bodies.map((body,i)=>({id:i+1,body}))
 const error=c.admissionError(bomb,be)
 const order=c.selected.slice(0,c.count).map(s=>ids.get(s))
 if(!error){
   c.cast(bomb,be,30)
   SkillSystem.prototype.publishCast.call({controllerFor:()=>c,states:new Map([[B,{}]]),
     scene:{simulation:c.field.simulation},resources},bomb,be,30)
   const frozen=JSON.stringify(positions)
   // Turn, move and reuse a world slot before impact. The cast must retain its own coordinates.
   c.field.simulation={x:450,y:105,facing:-facing}
   for(const s of c.selected.slice(0,c.count))s.groundX=480
   if(options.despawn) c.mobs[0].body={...c.mobs[0].body,active:false}
   if(options.moveTo) c.mobs[0].body=target(options.moveTo)
   const combat={context:{},prepareDamageContext(){},eligible:()=>true,
     reserveShot:(r,m)=>({id:m.id,damage:[],critical:[],mob:m}),damage:{generate(){return 1}},
     resolve:shot=>resolved.push({id:shot.id,count:shot.count})}
   assert.ok(c.handleImpact(record,combat))
   assert.equal(JSON.stringify(positions),frozen)
   assert.equal(c.pending,false)
 }
 const remaining=drops.slots.filter(s=>s.active).map(s=>ids.get(s))
 const total=resolved.reduce((n,s)=>n+s.count,0)
 const hitVoices=events.filter(e=>e==='Hit').length
 selection.push([name,input.length,bodies.length,facing,+!error,list(order),input.length-remaining.length,list(remaining),
   positions.length,hitVoices,resolved.length,total].join(','))
 // Separate diagnostic model for 062: input order up to limit, then quantity sorting for unique
 // amounts. Center point and only own grounded currency are used. Half-open R/B is an assumption.
 const sorted=input.map((s,i)=>({id:i+1,q:s.q??1,x:s.x,y:(s.y??120)-halfHeights[s.q>=1000?3:s.q>=100?2:s.q>=50?1:0],...s.patch}))
    .filter(s=>!s.itemId && (s.state??'grounded')==='grounded' && (s.ownerId??42)===42 &&
      s.x>=c.rectangle.left && s.x<c.rectangle.right && s.y>=c.rectangle.top && s.y<c.rectangle.bottom)
    .slice(0,be.attackCount).sort((a,b)=>a.q-b.q)
 let candidates=0
 for(const m of c.mobs){
   // In the 062 cast path geometry precedes the queued feedback. Use the original body.
   const original=bodies[m.id-1]
   const actual=resolved.find(s=>s.id===m.id)?.count??0
   const overlaps=order.filter((id,i)=>!error && mesoTouches(c.piles[i],m.body))
   const eligible=overlaps.filter(id=>order.indexOf(id)<15)
   if(actual)assert.equal(actual,eligible.length)
   const offsets=Array.from({length:actual},(_,i)=>skillNumberDelay(B,i))
   const mask=candidates<be.mobCount && !options.busy ? sorted.filter(s=>mesoTouches(s,original)).slice(0,15) : []
   if(mask.length)candidates++
   const damage=mask.filter(s=>sorted.indexOf(s)<15)
   const grouped=Array.from({length:Math.min(5,damage.length)},(_,i)=>damage.filter((s,n)=>n%5===i).map(s=>s.id).join('+'))
   if(name==='only16') assert.deepEqual([mask.length,damage.length],[1,0])
   hits.push([name,m.id,list(overlaps),list(actual?eligible:[]),actual,list(offsets),list(mask.map(s=>s.id)),list(damage.map(s=>s.id)),list(grouped),list(grouped.map((_,i)=>120*i))].join(','))
 }
 return {error,order,remaining,positions,events,resolved,modelOrder:sorted.map(s=>s.id)}
}
for(const n of [0,1,15,16,20,21])for(const m of [0,1,6,7]){
 const r=await run('p'+n+'m'+m,ordinary(n),mobs(m))
 assert.equal(r.positions.length,Math.min(n,20))
 assert.equal(r.resolved.length,n?Math.min(m,6):0)
 assert.ok(r.resolved.every(s=>s.count===Math.min(n,15)))
 if(n===20 && m===0) cases.twentyNoMob=r
}
{
 const only16=ordinary(16)
 only16[15].x=240
 const r=await run('only16',only16,[target(240)])
 assert.equal(r.positions.length,16)
 assert.equal(r.resolved.length,0)
 const late=await run('lateFirst',only16,[target(240),...mobs(6)])
 assert.deepEqual(late.resolved.map(r=>r.id),[2,3,4,5,6,7])
 cases.moveOut=await run('moveOut',ordinary(1),[target()],{moveTo:240})
 cases.moveIn=await run('moveIn',ordinary(1),[target(240)],{moveTo:80})
 assert.deepEqual(cases.moveOut.resolved,[])
 assert.deepEqual(cases.moveIn.resolved,[{id:1,count:1}])
 const only15=ordinary(16)
 only15[14].x=240
 assert.equal((await run('only15',only15,[target(240)])).resolved[0].count,1)
 const distinct=ordinary(21).map((d,i)=>({...d,q:21-i}))
 const order=await run('descending21',distinct,[target()])
 assert.equal(order.remaining[0],1)
 cases.order={openms:order.order,model062:order.modelOrder}
 const coordinates=[1,50,100,1000].map((q,i)=>({q,x:40+60*i,bob:i-2,y:120}))
 for(const [title,patch] of Object.entries({zero:[],one:[target(100)],many:[target(40),target(155),target(220)]})){
   cases[title]=await run(title,coordinates,patch)
   assert.deepEqual(cases[title].positions.map(p=>p[2]),[108,108,105,105])
 }
 cases.turnLeft=await run('left',coordinates.map(d=>({...d,x:-d.x})),[target(-40)],{left:true})
 cases.despawn=await run('despawn',coordinates,[target()],{despawn:true})
 cases.overload=await run('capacity',coordinates,[],{busy:true})
 assert.equal(cases.overload.remaining.length,4)
 const same=await run('sameVariant',ordinary(20),[target()],{oneVariant:true})
 assert.ok(same.positions.length===20 && same.positions.every(p=>p[0]==='hit/0'))
 assert.deepEqual(cases.zero.positions,cases.many.positions)
 assert.deepEqual(cases.despawn.resolved,[])
 assert.equal(cases.twentyNoMob.events.filter(e=>e==='Hit').length,1)
 cases.ownership=await run('states',[
   {x:30,patch:{ownerId:99}}, {x:40,patch:{itemId:101}}, {x:50,patch:{state:'launching'}},
   {x:60,patch:{state:'collecting'}},{x:70,patch:{state:'falling'}},{x:80}
 ],[target()])
 cases.air=await run('air',[{x:80,patch:{state:'launching'}}],[])
 cases.bounds=await run('bounds',[{x:-1},{x:0},{x:299},{x:300},{x:301},
   {x:10,y:0},{x:10,y:11},{x:10,y:12},{x:10,y:170},{x:10,y:171},
   {x:10,y:181},{x:10,y:182},{x:10,y:0,bob:-2}],[])
 assert.deepEqual(cases.ownership.order,[1,6])
 assert.deepEqual(cases.ownership.modelOrder,[6])
 cases.touch=await run('touch',ordinary(1),[target(135),target(134),target(80,60),target(80,170)])
}


// Pose estimates use 079 signed frames with the two timing functions from the reference.
// A state cast uses the unscaled pose duration. Its pre-action ratio does not gate activation.
cases.poses={}
for(const [name,frames] of Object.entries(data.body)){
 if(!['alert4','prone2'].includes(name))continue
 const action={frames:frames.map(row=>({alias:true,preAction:row.delay<0,delay:Math.abs(row.delay)}))}
 const raw=action.frames.reduce((n,r)=>n+r.delay,0)
 const duration=name==='alert4'?raw:weaponActionDuration(action,data.weapon.speed)
 cases.poses[name]={raw,duration,ratioMs:weaponActionRelease(action,duration),first20:Math.ceil(duration/20)*20}
}
assert.deepEqual(cases.poses.prone2,{raw:1000,duration:874,ratioMs:611,first20:880})
cases.openmsPercent=skillDamagePercent(bomb,be)
assert.equal(cases.openmsPercent,1000)
const delays=Array.from({length:15},(_,i)=>skillNumberDelay(B,i))
assert.deepEqual(delays,Array.from({length:15},(_,i)=>120*i))
cases.openmsDelays=delays

// 062 arithmetic derived from 007BBE94..007BBF87, before special target overrides.
const values=Array.from({length:15},(_,i)=>i+1)
cases.grouping=[1,4,5,6,12,15].map(n=>{
 const lines=Array(Math.min(n,5)).fill(0)
 values.slice(0,n).forEach((v,i)=>{lines[i%5]+=v})
 return {n,lines,offsetsMs:lines.map((_,i)=>i*120)}
})
assert.deepEqual(cases.grouping.at(-1).lines,[18,21,24,27,30])
// 004C9942 permits exactly 90 ms. These are due events, not the source's stagger schedule.
const soundStarts=events=>{
 let last=-Infinity
 return events.filter(t=>{if(t-last<90)return false;last=t;return true})
}
cases.hitGate=[0,89,90,91].map(gap=>({gap,starts:soundStarts([0,gap])}))
cases.soundBatch=soundStarts([0,0,0,0,89,90,91,179,180])
assert.deepEqual(cases.soundBatch,[0,90,180])
process.stdout.write(JSON.stringify({cases,hits:hits.join('\n')+'\n',selection:selection.join('\n')+'\n'}))
