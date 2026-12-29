import {chargeLimit} from '../../simulation/skills/crossbow.mjs';
import {HERO_MS_PER_ORB} from '../../simulation/skills/hero.mjs';
import {PALADIN,magnetLimit,nextCharge} from '../../simulation/skills/paladin.mjs';

const elements = {
  [PALADIN.fire]:['火','烈焰钝器'], [PALADIN.ice]:['冰','寒冰钝器'],
  [PALADIN.lightning]:['雷','雷电之击：钝器'], [PALADIN.holy]:['圣','圣灵之锤'],
};

// Emit only visible changes. The field owns cast time and persistent state.
export function pickpocketStatus(launcher) {
  let lastSeconds = 0, lastStep = 0, lastId, lastOrbs;
  let lastCharge, lastLimit = 0;
  let lastHero;
  let bird = false, count = 0;
  return (skill,ms,status,enchant,magnet,finalAttack) => {
    const combo = status?.orbs !== undefined ? status : null;
    const marksman = combo ? null : status;
    const phoenix = Boolean(marksman?.phoenix);
    const capacity = marksman?.chargeMs == null ? 0 : chargeLimit(marksman.chargeMs);
    if (phoenix !== bird || capacity !== count) {
      launcher.emit({targetKey:'settings-launcher',name:'settings.marksman',data:{phoenix,capacity}});
      bird = phoenix;
      count = capacity;
    }
    if (skill?.stance) {
      const seconds = Math.ceil((ms || 0)/1000);
      const orbs = combo?.orbs;
      const stamp = (combo ? orbs : finalAttack ? 'final' : 'off') + '/' + seconds;
      if (stamp===lastHero) return;
      lastHero=stamp;
      const data=combo ? {orbs,icon:skill.combo.icon} :
        finalAttack ? {name:'终极斧',symbol:'终',icon:skill.final.icon} : {};
      if (orbs) data.hint = 'X · '+(orbs*HERO_MS_PER_ORB/1000)+' 秒';
      if (seconds) data.stance = {seconds,icon:skill.stance.icon};
      launcher.emit({targetKey:'settings-launcher',name:'settings.pickpocket',data});
      return;
    }
    if (lastHero) {
      lastHero=undefined;
      lastCharge=lastOrbs=undefined;
      lastLimit=lastSeconds=-1;
    }
    if (skill?.charges) {
      const limit = magnet ? magnetLimit(magnet.elapsedMs) : 0;
      if (lastCharge===enchant && lastLimit===limit && lastOrbs===undefined && !lastSeconds) return;
      const active = skill.charges[enchant];
      const [symbol, name] = elements[enchant] ?? [];
      launcher.emit({targetKey:'settings-launcher',name:'settings.pickpocket',data:{
        limit,...(active && {icon:active.icon,symbol,name,next:elements[nextCharge(enchant)]?.[0] ?? '解除'}),
      }});
      lastCharge=enchant;
      lastLimit=limit;
      lastOrbs=undefined;
      lastSeconds=lastStep=0;
      return;
    }
    const clearCharge = lastCharge || lastLimit;
    lastCharge=undefined;
    lastLimit=0;
    if (combo) {
      if (combo.orbs===lastOrbs) return;
      launcher.emit({targetKey:'settings-launcher',name:'settings.pickpocket',
        data:{orbs:combo.orbs,icon:skill.icon}});
      lastOrbs=combo.orbs;
      return;
    }
    const seconds = skill && ms > 0 ? Math.ceil(ms/1000) : 0;
    const step = seconds ? Math.min(15,Math.floor(ms*16/skill.durationMs)) : 0;
    if (!clearCharge && lastOrbs===undefined && lastSeconds === seconds && lastStep === step && (!seconds || lastId === skill.id)) return;
    launcher.emit({targetKey:'settings-launcher',name:'settings.pickpocket',
      data:{seconds,step,...(seconds && {icon:skill.icon,...(skill.id==='4111002' && {partner:true})})}});
    lastOrbs=undefined;
    lastId = skill?.id;
    lastSeconds = seconds;
    lastStep = step;
  };
}
