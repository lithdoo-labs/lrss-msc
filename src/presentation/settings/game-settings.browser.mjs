import {previewStyle, showLoadout} from './loadout-preview.mjs';
import {getRenderResourceService} from '../resources/render-resource-service.mjs';

const controlsDialog = 'dialog[data-game-controls-fullscreen-overlay]';
const chevron = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const sliders = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg>';
const base = `
  :host{font:15px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#f5f7fc;user-select:none}
  *{box-sizing:border-box}
  svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  button{display:grid;place-items:center;color:inherit;background:transparent;border:0;padding:0;
    width:36px;height:36px;border-radius:10px;cursor:pointer;touch-action:manipulation}
  button:hover{color:#74e6c9;background:#74e6c91a}
  button:active{background:#74e6c932}
`;

const template = document.createElement('template');
template.innerHTML = `
  <style>${base}
    ${previewStyle}
    dialog{width:min(472px,100% - 24px);max-width:none;max-height:calc(100dvh - 24px);padding:0;
      background:#181e29;color:inherit;font:inherit;border:1px solid #343e50;border-radius:20px;
      box-shadow:0 18px 60px #0006;color-scheme:dark;overflow:hidden}
    dialog[open]{display:flex;flex-direction:column}
    dialog::backdrop{background:#040810c2;backdrop-filter:blur(6px)}
    header,footer,.line,.title,.selector,.keys{display:flex;align-items:center}
    footer,.line{justify-content:space-between}
    header{padding:17px 17px 8px 24px;gap:10px}
    h2{display:flex;align-items:center;gap:10px;font-size:21px;font-weight:650;margin:0;flex:none}
    h2 svg,.selected .line{color:#74e6c9}
    small{font-size:12px;font-weight:400;color:#acb9cb;margin-left:6px}
    .notice{color:#74e6c9;font-size:14px;font-weight:700;word-break:keep-all;overflow-wrap:anywhere}
    .notice:empty{display:none}
    header button{color:#b3bdd1;margin-left:auto;flex:none}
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
    footer{margin:0 22px;padding:14px 0 17px;color:#acb9cb;font-size:13px;flex-wrap:wrap;gap:6px 12px}
    .keys{gap:5px}
    kbd{font:600 12px/1.5 system-ui;color:#e5edf7;padding:1px 6px;background:#293243;border-radius:5px}
    @media(max-height:450px),(max-width:375px){
      header{padding:6px 8px 2px 14px} h2{font-size:18px} .notice{font-size:12px}
      form{padding:0 12px} footer{margin:0 12px;padding:7px 0;font-size:12px;gap:3px 6px}
      .line{min-height:46px;font-size:15px} p{margin:0 0 10px 22px;font-size:13px}
      .value{min-width:3.6em} .title{gap:3px}
      dl{gap:2px 8px;margin:0 5px 10px 22px;font-size:13px}
    }
    @media(max-height:240px){footer .keys:first-child{display:none} header{padding-block:0} footer{padding-block:2px}}
    @media(prefers-reduced-motion:reduce){.title svg,.details{transition:none}}
  </style>
  <dialog aria-labelledby="heading" aria-modal="true">
    <header>
      <h2 id="heading">${sliders}游戏配置</h2>
      <span class="notice" role="status"></span>
      <button type="button" tabindex="-1" aria-label="关闭并保存"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg></button>
    </header>
    <form></form>
    <footer>
      <span class="keys"><kbd>↑ ↓</kbd>选择 <kbd>← →</kbd>调整</span>
      <span class="keys"><kbd>Start</kbd><span class="action"></span></span>
    </footer>
  </dialog>`;

export function registerGameSettings({tag, channel, storageKey, knownSettings, validSettings}) {
  const routing = {broadcast: 'top-frame', channel};
  class SettingsLauncher extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({mode: 'open'}).innerHTML = `
        <style>${base}
          :host{position:fixed;top:calc(10px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));z-index:8}
          button{background:#111928cf;border:1px solid #fff3;box-shadow:0 2px 8px #0003}
          button:hover{background:#181e29}
          .buff{position:absolute;right:48px;top:1px;width:32px;height:32px;background:#111928cf;
            box-shadow:0 0 0 1px #ffffff70,0 2px 5px #0007;border-radius:4px;overflow:hidden;pointer-events:none}
          .buff canvas{image-rendering:pixelated}
          .buff:before{content:"";position:absolute;inset:0;background:#060a1da8;height:var(--elapsed)}
          .buff span{position:absolute;inset:auto 0 0;color:#fff;font:bold 12px/14px Arial;text-align:center;
            text-shadow:1px 1px #000,-1px 1px #000,0 -1px #000;background:linear-gradient(transparent,#0009)}
          output:not(:empty){position:absolute;right:0;top:44px;width:max-content;max-width:80vw;
            background:#181e29;border-radius:10px;padding:10px 14px;box-shadow:0 4px 12px #0005}
        </style>
        <button type="button" tabindex="-1" aria-label="游戏配置" title="游戏配置 · Start / Enter">${sliders}</button>
        <div class="buff" hidden><canvas width="32" height="32"></canvas><span></span></div>
        <output role="status"></output>`;
      const button = this.shadowRoot.querySelector('button');
      button.onmousedown = event => event.preventDefault();
      button.onclick = () => {
        button.blur();
        this.context?.emitCustomEvent('settings.open', {}, routing);
      };
    }
    receiveRenderContext(context) { this.context = context; this.restore(); }
    connectedCallback() { this.restore(); }
    restore() {
      if (!this.isConnected || !this.context || this.restored) return;
      this.restored = true;
      let values = {};
      try { values = knownSettings(JSON.parse(localStorage.getItem(storageKey))); }
      catch { /* Missing permission or invalid JSON leaves defaults in effect. */ }
      this.context.emitCustomEvent('settings.loaded', {values}, routing);
    }
    disconnectedCallback() { clearTimeout(this.timer); this.icon?.release(); this.icon = null; }
    async showBuff({seconds,step,icon}) {
      const box = this.shadowRoot.querySelector('.buff');
      box.hidden = !seconds;
      if (!seconds) return;
      box.setAttribute('aria-label','敛财术 剩余' + seconds + '秒');
      box.querySelector('span').textContent = seconds;
      box.style.setProperty('--elapsed',(15-step)*100/16 + '%');
      if (this.icon || this.drawn) return;
      const {width,height,resource} = icon;
      const lease = this.icon = getRenderResourceService(this.context.resources).acquire(resource,
        {width,height,exactSize:true,mime:'image/png'});
      try {
        const bitmap = await lease.ready;
        if (lease === this.icon) {
          box.querySelector('canvas').getContext('2d').drawImage(bitmap,0,0,32,32);
          this.drawn = true;
        }
      } catch { /* Keep the timer visible if the icon cannot be loaded. */ }
      finally { if (lease === this.icon) { lease.release(); this.icon = null; } }
    }
    receiveRenderEvent({name, data}) {
      if (name === 'settings.pickpocket') void this.showBuff(data);
      if (name === 'settings.persist' && validSettings(data.values)) {
        try { localStorage.setItem(storageKey, JSON.stringify(data.values)); }
        catch { this.notify('无法写入本地存储，配置仅在本次游戏中保留。'); }
      }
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
