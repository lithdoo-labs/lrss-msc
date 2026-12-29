import {previewStyle, showLoadout} from './loadout-preview.mjs';
import {getRenderResourceService} from '../resources/render-resource-service.mjs';

import {base, modalStyle, closeIcon, sliders, controlsDialog} from './modal-style.mjs';

const chevron = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const template = document.createElement('template');
template.innerHTML = `
  <style>${base}
    ${modalStyle}
    ${previewStyle}
    .line,.title,.selector{display:flex;align-items:center}
    .line{justify-content:space-between}
    h2 svg,.selected .line{color:#74e6c9}
    small{font-size:12px;font-weight:400;color:#acb9cb;margin-left:6px}
    .notice{color:#74e6c9;font-size:14px;font-weight:700;word-break:keep-all;overflow-wrap:anywhere}
    .notice:empty{display:none}
    form{padding:0 22px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#435169 transparent}
    section+section,footer{border-top:1px solid #303946}
    .line{min-height:62px;font-size:16px;font-weight:600}
    .title{gap:7px;flex:1;align-self:stretch;outline:none;cursor:pointer;touch-action:manipulation}
    .title svg{width:18px;height:18px;transition:transform .16s}
    .selected .title svg{transform:rotate(90deg)}
    .selector{color:#bdc9da;font-size:15px;white-space:nowrap;font-variant-numeric:tabular-nums}
    .selected .selector{color:inherit}
    .value{min-width:4.5em;text-align:center}
    .selector button[hidden]{display:none}
    .prev svg{transform:rotate(180deg)}
    .details{display:grid;grid-template-rows:0fr;transition:grid-template-rows .16s ease}
    .selected .details{grid-template-rows:1fr}
    .clip{overflow:hidden}
    p{margin:0 10px 16px 25px;color:#b5c1d4;line-height:1.7;font-size:14px}
    dl{display:grid;grid-template-columns:1fr auto;gap:4px 12px;margin:-4px 10px 16px 25px;font-size:14px}
    dl:empty,small:empty{display:none}
    dt{color:#b5c1d4}
    dd{margin:0;text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
    @media(max-height:450px),(max-width:375px){
      .notice{font-size:12px}
      form{padding:0 12px}
      .line{min-height:46px;font-size:15px} p{margin:0 0 10px 22px;font-size:13px}
      .value{min-width:3.6em} .title{gap:3px}
      dl{gap:2px 8px;margin:0 5px 10px 22px;font-size:13px}
    }
    @media(max-height:240px){footer .keys:first-child{display:none}}
    @media(prefers-reduced-motion:reduce){.title svg,.details{transition:none}}
  </style>
  <dialog aria-labelledby="heading" aria-modal="true">
    <header>
      <h2 id="heading">${sliders}游戏配置</h2>
      <span class="notice" role="status"></span>
      <button type="button" tabindex="-1" aria-label="关闭并保存">${closeIcon}</button>
    </header>
    <form></form>
    <footer>
      <span class="keys"><kbd>↑ ↓</kbd>选择 <kbd>← →</kbd>调整</span>
      <span class="keys"><kbd>Start</kbd><span class="action"></span></span>
    </footer>
  </dialog>`;

export function registerGameSettings({tag, channel, storageKey, knownSettings, validSettings},
  {launcherTitle = '游戏配置 · Start / Enter'} = {}) {
  const routing = {broadcast: 'top-frame', channel};
  class SettingsLauncher extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({mode: 'open'}).innerHTML = `
        <style>${base}
          :host{position:fixed;top:calc(10px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));z-index:8}
          button{background:#111928cf;border:1px solid #fff3;box-shadow:0 2px 8px #0003}
          button:hover{background:#181e29}
          .buff,.stance{position:absolute;right:48px;top:1px;width:32px;height:32px;background:#111928cf;
            box-shadow:0 0 0 1px #ffffff70,0 2px 5px #0007;border-radius:4px;overflow:hidden;pointer-events:none}
          .stance{right:87px}
          .buff[hidden]+.stance{right:48px}
          .buff canvas,.stance canvas{image-rendering:pixelated}
          .marksman{position:absolute;right:46px;top:2px;display:flex;gap:6px;white-space:nowrap;pointer-events:none}
          .marksman span{box-sizing:border-box;height:30px;padding:0 9px;color:#e6f8ff;
            border:1px solid #acf1ff61;border-radius:6px;background:#102239e8;box-shadow:0 2px 6px #0004;
            font-family:inherit;font-size:13px;font-weight:600;line-height:28px}
          .marksman .bird{color:#97eaff}
          .capacity{position:relative;overflow:hidden;font-variant-numeric:tabular-nums}
          .capacity:after{content:'';position:absolute;bottom:0;left:0;height:3px;width:var(--fill);background:#6edbff}
          .capacity[data-full]{color:#ffe5a4;border-color:#ffd073}
          .capacity[data-full]:after{background:#ffd073}
          .buff:before{content:"";position:absolute;inset:0;background:#060a1da8;height:var(--elapsed)}
          .buff span,.stance span{position:absolute;inset:auto 0 0;color:#fff;font:bold 12px/14px Arial;text-align:center;
            text-shadow:1px 1px #000,-1px 1px #000,0 -1px #000;background:linear-gradient(transparent,#0009)}
          .charge{position:absolute;right:87px;top:2px;display:grid;justify-items:end;align-content:center;
            gap:4px;height:30px;pointer-events:none;font-size:12px;color:#e7f8ff;white-space:nowrap}
          .charge:has(+ .buff[hidden]){right:48px}
          .charge:has(~ .stance:not([hidden])){right:126px}
          .next:not(:empty),.magnet{padding:2px 6px;background:#101c2cdb;border-radius:5px;box-shadow:0 1px 4px #0004}
          .magnet{width:68px;height:7px;padding:3px 4px}
          .magnet:before{display:block;content:"";height:100%;border-radius:2px;
            background:linear-gradient(to right,#7bf1d5 var(--filled),#54677a var(--filled));
            mask:repeating-linear-gradient(to right,#000 0 10px,transparent 10px 12px)}
          output:not(:empty){position:absolute;right:0;top:44px;width:max-content;max-width:80vw;
            background:#181e29;border-radius:10px;padding:10px 14px;box-shadow:0 4px 12px #0005}
        </style>
        <button type="button" tabindex="-1" aria-label="游戏配置">${sliders}</button>
        <div class="charge"><span class="next"></span><div class="magnet" role="status" hidden></div></div>
        <div class="buff" hidden><canvas width="32" height="32"></canvas><span></span></div>
        <div class="stance" hidden><canvas width="32" height="32"></canvas><span></span></div>
        <div class="marksman" role="status">
          <span class="bird" hidden>冰凤凰</span><span class="capacity" hidden></span>
        </div>
        <output role="status"></output>`;
      this.cancelCharge = () => this.context?.emitCustomEvent('settings.cancelCharge',{},routing);
      const button = this.shadowRoot.querySelector('button');
      button.title = launcherTitle;
      button.onmousedown = event => event.preventDefault();
      button.onclick = () => {
        button.blur();
        this.context?.emitCustomEvent('settings.open', {}, routing);
      };
    }
    receiveRenderContext(context) { this.context = context; this.restore(); }
    connectedCallback() {
      this.restore();
      window.addEventListener('gamepaddisconnected',this.cancelCharge);
      window.addEventListener('blur',this.cancelCharge);
    }
    restore() {
      if (!this.isConnected || !this.context || this.restored) return;
      this.restored = true;
      let values = {};
      try { values = knownSettings(JSON.parse(localStorage.getItem(storageKey))); }
      catch { /* Missing permission or invalid JSON leaves defaults in effect. */ }
      this.context.emitCustomEvent('settings.loaded', {values}, routing);
    }
    disconnectedCallback() {
      window.removeEventListener('gamepaddisconnected',this.cancelCharge);
      window.removeEventListener('blur',this.cancelCharge);
      clearTimeout(this.timer);
      for (const box of this.shadowRoot.querySelectorAll('.buff,.stance')) {
        box.icon?.release();
        box.icon=null;
      }
    }
    showBuff({seconds,step,icon,partner,orbs,symbol,name,next,limit,stance,hint}) {
      this.shadowRoot.querySelector('.next').textContent = next ? 'V → '+next : hint ?? '';
      const timer = this.shadowRoot.querySelector('.stance');
      timer.hidden = !stance;
      if (stance) {
        timer.setAttribute('aria-label','稳如泰山 剩余'+stance.seconds+'秒');
        timer.querySelector('span').textContent = stance.seconds;
      }
      this.showIcon(timer,stance?.icon);
      const meter = this.shadowRoot.querySelector('.magnet');
      meter.hidden = !limit;
      if (limit) {
        meter.setAttribute('aria-label','磁石 '+limit+' / 6');
        meter.style.setProperty('--filled',(12*limit-2)+'px');
      }
      const box = this.shadowRoot.querySelector('.buff');
      box.hidden = !seconds && orbs===undefined && !symbol;
      if (box.hidden) return this.showIcon(box);
      box.setAttribute('aria-label',name ?? (orbs!==undefined ? '斗气集中 '+orbs+' / 10' : (partner ? '影分身' : '敛财术') + ' 剩余' + seconds + '秒'));
      box.querySelector('span').textContent = symbol ?? (orbs!==undefined ? orbs+'/10' : seconds);
      box.style.setProperty('--elapsed',seconds ? (15-step)*100/16 + '%' : '0%');
      this.showIcon(box,icon);
    }
    async showIcon(box, icon) {
      if (box.hidden) {
        box.icon?.release();
        box.icon = null;
        return;
      }
      if (box.iconKey !== icon.resource.key) {
        box.icon?.release();
        box.icon = null;
        box.drawn = false;
        box.iconKey = icon.resource.key;
        box.querySelector('canvas').getContext('2d').clearRect(0,0,32,32);
      }
      if (box.icon || box.drawn) return;
      const {width,height,resource} = icon;
      const lease = box.icon = getRenderResourceService(this.context.resources).acquire(resource,
        {width,height,exactSize:true,mime:'image/png'});
      try {
        const bitmap = await lease.ready;
        if (lease === box.icon) {
          box.querySelector('canvas').getContext('2d').drawImage(bitmap,0,0,32,32);
          box.drawn = true;
        }
      } catch { /* Keep the timer visible if the icon cannot be loaded. */ }
      finally { if (lease === box.icon) { lease.release(); box.icon = null; } }
    }
    receiveRenderEvent({name, data}) {
      if (name === 'settings.marksman') {
        const {phoenix,capacity} = data;
        this.shadowRoot.querySelector('.bird').hidden = !phoenix;
        const meter = this.shadowRoot.querySelector('.capacity');
        meter.hidden = !capacity;
        meter.textContent = capacity ? '穿透 '+capacity+' / 6' : '';
        meter.toggleAttribute('data-full',capacity===6);
        meter.style.setProperty('--fill',100*capacity/6+'%');
      }
      if (name === 'settings.pickpocket') void this.showBuff(data);
      if (name === 'settings.persist' && validSettings(data.values)) {
        try { localStorage.setItem(storageKey, JSON.stringify(data.values)); }
        catch { this.notify('无法写入本地存储，配置仅在本次游戏中保留。'); }
      }
      if (name === 'settings.travel-failed') this.notify('传送失败，仍在原地图');
      if (name === 'settings.retry') this.notify(data.market
        ? '换装失败，已保留选择。请重新打开配置并关闭以重试。' : '返回自由市场失败，请重新进入传送门。');
    }
    notify(message) {
      const output = this.shadowRoot.querySelector('output');
      output.textContent = message;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { output.textContent = ''; }, 5000);
    }
  }

  class SettingsDialog extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({mode: 'open'}).append(template.content.cloneNode(true));
      this.dialog = this.shadowRoot.querySelector('dialog');
      this.form = this.dialog.querySelector('form');
      this.dialog.oncancel = event => { event.preventDefault(); this.save(); };
      this.dialog.querySelector('header button').onclick = () => this.save();
      this.dialog.onclick = event => {
        if (event.target !== this.dialog) return;
        const {left, right, top, bottom} = this.dialog.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) this.save();
      };
      // Common Controls suspends keyboard capture on native buttons. Keep focus on the row.
      this.dialog.onmousedown = event => { if (event.target.closest('button,.title')) event.preventDefault(); };
      this.form.onfocusout = event => {
        if (this.dialog.open && !this.form.contains(event.relatedTarget)) this.expand(null);
      };
      this.form.onsubmit = event => event.preventDefault();
      this.keepVisible = new ResizeObserver(() => this.reveal());
      this.preventOverlay = event => {
        if (event.newState === 'open' && event.target.matches(controlsDialog)) event.preventDefault();
      };
    }

    connectedCallback() { this.open(); }
    receiveRenderContext(context) { this.context = context; this.open(); }
    receiveRenderData(data) { this.data = data; this.open(); }
    disconnectedCallback() {
      this.releasePreview?.();
      document.removeEventListener('beforetoggle', this.preventOverlay, true);
      this.keepVisible.disconnect();
      this.dialog.close();
    }

    open() {
      if (!this.isConnected || !this.context || !this.data || this.dialog.open || this.done) return;
      if (document.querySelector(controlsDialog + '[open]')) {
        this.done = true;
        this.context.emitCustomEvent('settings.cancel', {}, routing);
        return;
      }
      document.addEventListener('beforetoggle', this.preventOverlay, true);
      this.values = {...this.data.values};
      this.dialog.querySelector('.action').textContent = this.data.market ? '关闭并应用' : '保存并关闭';
      this.rows = this.data.fields.map((field, index) => {
        const row = document.createElement('section');
        row.innerHTML = `
          <div class="line">
            <div class="title" role="button" tabindex="-1" aria-controls="details-${index}">${chevron}<span></span><small></small></div>
            <div class="selector">
              <button class="prev" type="button" tabindex="-1">${chevron}</button>
              <span class="value" aria-live="polite"></span>
              <button class="next" type="button" tabindex="-1">${chevron}</button>
            </div>
          </div>
          <div class="details" id="details-${index}"><div class="clip"><p></p><dl></dl></div></div>`;
        const title = row.querySelector('.title');
        // Focusing the close button first would disable Enter and Tab for the entire shadow tree.
        if (index === 0) title.autofocus = true;
        title.onfocus = () => this.expand(index);
        title.querySelector('span').textContent = field.label;
        title.querySelector('small').textContent = field.hint ?? '';
        title.onclick = () => this.select(index);
        for (const [selector, step] of [['.prev', -1], ['.next', 1]]) {
          const button = row.querySelector(selector);
          button.setAttribute('aria-label', field.label + (step < 0 ? '上一项' : '下一项'));
          button.hidden = field.options.length === 1;
          button.onclick = () => this.change(step, index);
        }
        this.form.append(row);
        return {row, title, field};
      });
      this.rows.forEach((_, index) => this.renderValue(index));
      this.dialog.showModal();
      this.select(0);
      this.keepVisible.observe(this.form);
      for (const {row} of this.rows) this.keepVisible.observe(row);
    }

    select(index) {
      this.rows[index].title.focus({preventScroll: true});
      this.reveal();
    }

    expand(index) {
      if (index !== null) this.index = index;
      this.rows.forEach(({row, title}, i) => {
        row.classList.toggle('selected', i === index);
        title.setAttribute('aria-expanded', String(i === index));
        title.tabIndex = i === this.index ? 0 : -1;
        row.querySelector('.details').setAttribute('aria-hidden', String(i !== index));
      });
      this.preview(index);
    }

    preview(index) {
      this.releasePreview?.();
      this.releasePreview = null;
      const target = this.rows[index];
      if (target?.field.key !== 'loadout') return;
      const loadout = this.data.loadouts?.[this.values.loadout];
      if (loadout) this.releasePreview = showLoadout(target.row.querySelector('.clip'), this.context, loadout);
    }

    reveal() {
      if (!this.dialog.open || !this.rows[this.index]?.row.classList.contains('selected')) return;
      const box = this.form.getBoundingClientRect();
      const item = this.rows[this.index].row.getBoundingClientRect();
      if (item.top < box.top || item.height > box.height) this.form.scrollTop += item.top - box.top;
      else if (item.bottom > box.bottom) this.form.scrollTop += item.bottom - box.bottom;
    }

    renderValue(index) {
      const {field, row} = this.rows[index];
      const option = field.options.find(item => item.value === this.values[field.key]);
      row.querySelector('.value').textContent = option.label;
      row.querySelector('p').textContent = field.description ?? option.description;
      const list = row.querySelector('dl');
      list.replaceChildren();
      for (const {label, value} of option.stats ?? []) {
        const name = document.createElement('dt'), amount = document.createElement('dd');
        name.textContent = label;
        amount.textContent = value.toLocaleString('en-US');
        list.append(name, amount);
      }
      const pending = this.data.fields.some(({key}) => this.values[key] !== this.data.active[key]);
      this.dialog.querySelector('.notice').textContent = this.data.market ? '' :
        (pending ? '已调整 · 返回自由市场后生效' : '返回自由市场后生效');
    }

    change(step, index = this.index) {
      this.select(index);
      const {key, options} = this.rows[this.index].field;
      if (options.length === 1) return;
      const i = options.findIndex(item => item.value === this.values[key]);
      this.values[key] = options[(i + step + options.length) % options.length].value;
      this.renderValue(this.index);
      if (key === 'loadout') this.preview(this.index);
    }

    receiveRenderEvent({name, data}) {
      if (name !== 'navigate' || !this.dialog.open || this.done) return;
      const count = this.rows.length;
      switch (data.button) {
        case 'up': this.select((this.index + count - 1) % count); break;
        case 'down': this.select((this.index + 1) % count); break;
        case 'left': this.change(-1); break;
        case 'right': this.change(1); break;
        case 'start': this.save(); break;
      }
    }

    save() {
      if (this.done) return;
      this.done = true;
      this.context.emitCustomEvent('settings.save', {values: this.values}, routing);
    }
  }

  customElements.define(tag, SettingsDialog);
  customElements.define(tag + '-launcher', SettingsLauncher);
}
