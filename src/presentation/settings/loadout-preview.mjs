import {getRenderResourceService} from '../resources/render-resource-service.mjs';
import {seekClipPresentation, nextClipBoundaryMs} from '../components/ms-avatar/src/presentation-timing.mjs';

import {skillButtons as buttons} from './control-labels.mjs';
const labels = {normal: '普通形态', transform: '超人变形', super: '超级变身', armed: '武装'};

export const previewStyle = `
  /* Reserve three form rows so changing jobs doesn't move the selector. */
  .preview{display:grid;grid-template-columns:1fr min(65%,260px);align-items:center;min-height:229px;margin:0 0 18px}
  .preview+p{display:none}
  .stage{position:relative;height:120px;background:radial-gradient(ellipse,#74e6c91c,transparent 70%)}
  .stage:has([action=stand2]){--origin:max(50%,84px)}
  .stage:before{content:"";position:absolute;top:93px;left:var(--origin,50%);transform:translateX(-50%);
    width:70px;height:9px;border-radius:50%;background:#070b1380}
  .stage ms-avatar{left:var(--origin,50%);top:97px}
  .skills{display:grid;grid-template-columns:1fr 1fr;row-gap:12px;font-size:12px;text-align:center}
  .group{display:grid;grid-template-columns:repeat(2,1fr);row-gap:6px}
  .group:first-child,.group.charged,.group.common{grid-column:1/-1;grid-template-columns:repeat(4,1fr)}
  .group.common{grid-template-columns:repeat(2,1fr)}
  .group:last-child:not(:first-child){border-left:1px solid #364256}
  .group.transform,.group.super,.group.energy{grid-column:1/-1;grid-template-columns:repeat(4,minmax(0,1fr));border:0}
  .skills:has(.transform),.skills:has(.energy){row-gap:5px;line-height:16px}
  .skills:has(.transform) .group,.skills:has(.energy) .group{row-gap:4px}
  .skill .off{display:grid;place-items:center;width:32px;height:32px;border-radius:5px;font-size:20px;background:#26384c;color:#9aecda}
  .group.armed:last-child{grid-column:1/-1;border:0;padding-inline:15%}
  .group strong{grid-column:1/-1;color:#acb9cb;font-weight:500}
  .jump-hint{grid-column:1/-1;display:flex;align-items:center;justify-content:center;gap:6px;color:#c6d4e4}
  .jump-hint canvas{width:22px;height:22px;border-radius:4px}
  .skill{position:relative;display:grid;justify-items:center;gap:5px;white-space:nowrap}
  .skill canvas{image-rendering:pixelated;border-radius:5px}
  .skill kbd{position:absolute;top:21px;left:50%;font-size:10px;line-height:13px;padding:0 4px;
    color:#9aecda;background:#192932;border:1px solid #47625f}
  .skills:has(.charged) .jump-hint {line-height:1.35}
  @media(max-height:420px){
    .preview{min-height:170px}
    .skills:has(.charged){row-gap:6px}
    .skills:has(.charged) .group,.skills:has(.charged) .skill{row-gap:3px}
    .skills:has(.charged) .jump-hint{font-size:11px}
  }
  @media(max-width:445px){
    .stage:has([action=stand2]){--origin:max(50%,71px)}
    .stage ms-avatar{transform:scale(.85)}
  }
  @media(max-width:395px){
    .preview{grid-template-columns:1fr 68%}
    .skills{font-size:11px}
  }
  @media(max-width:330px){
    .preview{grid-template-columns:1fr}
    .stage{margin-top:-10px}
  }
`;

function idleAvatar(context, actor) {
  const avatar = document.createElement('ms-avatar');
  const action = document.createElement('ms-action');
  action.setAttribute('name', actor.action);
  action.receiveRenderData({clip: actor.clip});
  avatar.append(action);
  avatar.setAttribute('action', actor.action);
  avatar.setAttribute('expression', 'default');
  avatar.setAttribute('facing', 'right');
  avatar.receiveRenderContext(context);
  avatar.receiveRenderData(actor.data);
  return avatar;
}

export function showLoadout(container, context, {actor, forms, skills, charged, enchanted, summonBindings}) {
  const view = document.createElement('div');
  view.className = 'preview';
  view.innerHTML = '<div class="stage"></div><div class="skills"></div>';
  const avatar = idleAvatar(context, actor);
  view.querySelector('.stage').append(avatar);
  const service = getRenderResourceService(context.resources);
  const pending = new Set();
  async function drawIcon(canvas, {resource, width, height}) {
    canvas.width = width;
    canvas.height = height;
    let lease;
    try {
      lease = service.acquire(resource, {width, height, exactSize: true, mime: 'image/png'});
      pending.add(lease);
      const bitmap = await lease.ready;
      if (pending.has(lease)) canvas.getContext('2d').drawImage(bitmap, 0, 0);
    } catch {
      if (pending.has(lease) || !lease) canvas.style.visibility = 'hidden';
    } finally {
      if (pending.delete(lease)) lease.release();
    }
  }
  const hero = charged && skills['1120003'];
  if (charged || enchanted) forms = {...forms, charged:{bindings:charged ?? enchanted}};
  const titles = forms.energy ? {normal:'普通状态',energy:'能量状态'} : enchanted ? {normal:'无附魔',charged:'附魔中'} :
    charged ? {normal:'斗气关闭',charged:'斗气开启'} : labels;
  const groups = summonBindings ? [
    ['common', '强化圣龙 · 再按取消', {north:forms.normal.bindings.north, east:forms.normal.bindings.east}],
    ['normal', '未召唤', {leftBumper:forms.normal.bindings.leftBumper, rightBumper:forms.normal.bindings.rightBumper}],
    ['summoned', '圣龙生效', summonBindings],
  ] : Object.entries(titles).filter(([form]) => forms[form]).map(([form,label]) => [form,label,forms[form].bindings]);
  for (const [form, label, bindings] of groups) {
    const group = document.createElement('div');
    group.className = 'group ' + form;
    group.innerHTML = '<strong>' + label + '</strong>';
    for (const [button, key] of Object.entries(buttons)) {
      const id = bindings[button];
      const fighter = forms.super || forms.energy;
      if (!id || id === 'inherit' || (id === 'cancel' && !fighter)) continue;
      if (id === 'cancel') {
        const item = document.createElement('div');
        item.className = 'skill';
        item.innerHTML = '<span class="off" aria-hidden="true">↶</span><kbd>' + key + '</kbd><span></span>';
        item.querySelector('span:last-child').textContent = forms.energy ? '关闭能量' : '恢复普通';
        item.title = key + ' · ' + item.querySelector('span:last-child').textContent;
        group.append(item);
        continue;
      }
      const toggle = id === '4211006' && skills['4211003'];
      const next = toggle ? skills[id] : id === '4001003' && skills['4221001'];
      const {name, level, icon} = toggle || skills[id];
      const item = document.createElement('div');
      item.className = 'skill';
      item.title = key + ' · ' + name + ' Lv.' + level;
      if (next) item.title += ' → ' + next.name + ' Lv.' + next.level;
      item.innerHTML = '<canvas aria-hidden="true"></canvas><kbd>' + key + '</kbd><span></span>';
      const cycle = enchanted && form==='charged' && button==='north';
      const cancel = hero && form==='charged' && button==='north';
      item.querySelector('span').textContent = cycle ? '切换附魔' : cancel ? '解除斗气' : id === '15100004' ? '开启能量' : name;
      if (cancel) item.title = key + ' · 解除斗气，保留稳如泰山';
      if (cycle) item.title = key + ' · 烈焰钝器 → 寒冰钝器 → 雷电之击 → 圣灵之锤 → 解除';
      group.append(item);
      drawIcon(item.querySelector('canvas'), icon);
    }
    view.querySelector('.skills').append(group);
  }
  if (enchanted) {
    const hint = document.createElement('div');
    hint.className = 'jump-hint';
    hint.textContent = buttons.north + ' 火→冰→雷→圣→解除　' + buttons.east + ' 蓄力聚怪';
    hint.title = '附魔持续到解除或驱散。按住 ' + buttons.east + ' 一秒后松开，最多吸引 6 只怪物。';
    view.querySelector('.skills').append(hint);
  } else if (charged) {
    const hint = document.createElement('div');
    hint.className = 'jump-hint';
    const icon = document.createElement('canvas');
    if (hero) {
      hint.append(icon,'进阶斗气 · 每球 5 秒');
      hint.title = buttons.north + ' 开启斗气并关闭终极。' + buttons.east + ' 消耗全部斗气，最多抵抗击退 50 秒。解除斗气后继续计时。';
    } else hint.append(icon,'进阶斗气 · 上限 10 球。' + buttons.north + ' 零球解除，有球施放恐慌后关闭');
    drawIcon(icon,(hero || skills['11110005']).icon);
    view.querySelector('.skills').append(hint);
  }
  const jump = skills['4111006'];
  if (jump) {
    const hint = document.createElement('div');
    hint.className = 'jump-hint';
    hint.title = jump.name + ' Lv.' + jump.level + ' · 水下仍为上浮';
    const icon = document.createElement('canvas');
    hint.append(icon, jump.name + ' · 跳起后再按一次跳跃键');
    view.querySelector('.skills').append(hint);
    drawIcon(icon, jump.icon);
  }
  container.prepend(view);

  // Advance only at idle frame boundaries, independently of the paused map.
  const start = performance.now();
  let timer;
  function tick() {
    const elapsed = Math.floor(performance.now() - start);
    const {frameIndex, elapsedWithinFrame} = seekClipPresentation(actor.clip, elapsed);
    avatar.setAttribute('frame-index', frameIndex);
    avatar.setAttribute('elapsed-ms', elapsedWithinFrame);
    const delay = nextClipBoundaryMs(actor.clip, elapsed);
    if (delay !== null) timer = setTimeout(tick, delay);
  }
  tick();
  return () => {
    clearTimeout(timer);
    view.remove();
    for (const lease of pending) lease.release();
    pending.clear();
  };
}
