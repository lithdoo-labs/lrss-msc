import {chargeLimit} from '../../simulation/skills/crossbow.mjs';

// Send only visible timer changes. Time is owned by the field simulation.
export function pickpocketStatus(launcher) {
  let lastSeconds = 0, lastStep = 0, lastId, bird = false, count = 0;
  return (skill,ms,marksman) => {
    const phoenix = Boolean(marksman?.phoenix);
    const capacity = marksman?.chargeMs == null ? 0 : chargeLimit(marksman.chargeMs);
    if (phoenix !== bird || capacity !== count) {
      launcher.emit({targetKey:'settings-launcher',name:'settings.marksman',data:{phoenix,capacity}});
      bird = phoenix;
      count = capacity;
    }
    const seconds = skill && ms > 0 ? Math.ceil(ms/1000) : 0;
    const step = seconds ? Math.min(15,Math.floor(ms*16/skill.durationMs)) : 0;
    if (lastSeconds === seconds && lastStep === step && (!seconds || lastId === skill.id)) return;
    launcher.emit({targetKey:'settings-launcher',name:'settings.pickpocket',
      data:{seconds,step,...(seconds && {icon:skill.icon,...(skill.id==='4111002' && {partner:true})})}});
    lastId = skill?.id;
    lastSeconds = seconds;
    lastStep = step;
  };
}
