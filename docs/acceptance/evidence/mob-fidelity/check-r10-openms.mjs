// #36. Exercise the pinned reference's hit-to-status path. No damage formulas are imported into WT.
import assert from 'node:assert/strict';
import {SkillAttack} from '../../../../.work/references/openms/client/src/skills/skill-attack.js';
import {SkillDamage} from '../../../../.work/references/openms/client/src/skills/skill-damage.js';
import {createMobSkillStatus,MOB_STATUS} from '../../../../.work/references/openms/client/src/combat/mob-skill-status.js';

const damage=new SkillDamage({}, {});
for(const [tid,elemAttr] of [[8140600,'F2H3'],[8140555,'F2I2L2S2']]){
  for(const immune of ['physicalImmune','magicImmune']){
    for(const id of [5121005,2211002]){
      const magic=id===2211002;
      const skill={id,properties:magic?{elemAttr:'i'}:{}};
      // One point is a deterministic sentinel after the immunity gate.
      const info={fixdamage:1,...(magic?{mad:90,time:2}:{damage:600,time:1})};
      const source={elemAttr,[immune]:true};
      const target={alive:true,hp:100,template:{info:source},skillStatus:createMobSkillStatus(source)};
      const total=damage.generate(skill,info,target,{});
      assert.equal(total,Number((immune==='magicImmune')!==magic));
      let draws=0;
      const receiver={context:{generator:{next(){draws++;return 0;}}},field:{hooks:{}},
        displaceImpact(){},onPositiveHit(){}};
      SkillAttack.prototype.resolveStatus.call(receiver,{target,skill,info,rank:30,summon:false},total);
      const freeze=target.skillStatus.remaining[MOB_STATUS.freeze];
      assert.equal(freeze,magic&&total&&tid===8140600?4000:0);
      const stun=target.skillStatus.remaining[MOB_STATUS.stun];
      assert.equal(stun,!magic&&total?1000:0);
      assert.equal(draws,Number(Boolean(freeze||stun)));
      console.log(tid,immune,id,'sentinel',total,'freeze',freeze,'stun',stun,'status draws',draws);
    }
  }
}
