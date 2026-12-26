import {base, modalStyle, closeIcon} from '../../../../../src/presentation/settings/modal-style.mjs';
import {mapIcon, MenuDialog} from '../menu-dialog.browser.mjs';
import './world-map.browser.mjs';

const markup = `
  <style>${base}${modalStyle}
    /* Match the form with its first row expanded, including the compact preview. */
    dialog{height:491px}
    h2 svg{color:#74e6c9}
    [role=tablist]{display:flex;flex:none;margin:6px 18px 0;overflow-x:auto;scrollbar-width:none;
      overscroll-behavior-x:contain;border-bottom:1px solid #303946;outline:none}
    [role=tab]{width:auto;flex:1 0 auto;height:44px;padding:0 10px;white-space:nowrap;
      font:600 14px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#acb9cb;
      border-radius:9px 9px 0 0;touch-action:pan-x}
    [role=tab]:hover{color:#e5edf7}
    [role=tab][aria-selected=true]{color:#74e6c9;background:#74e6c915;box-shadow:inset 0 -2px #74e6c9}
    [role=tabpanel]{flex:1;min-width:0;min-height:0;margin:4px 18px}
    footer{position:relative;border-top:1px solid #303946;flex-wrap:nowrap;white-space:nowrap}
    .progress{position:absolute;inset:-2px 0 auto;height:4px;border-radius:3px;
      background:#74e6c9;transform-origin:left;transform:scaleX(0)}
    .place{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;color:#fff4ba;font-weight:600}
    .action{color:#74e6c9}
    .action:empty{display:none}
    @media(max-width:420px){.switch{display:none}}
    @media(max-height:450px),(max-width:375px){
      dialog{height:409px}
      [role=tablist]{margin:4px 12px 0}
      [role=tab]{height:38px}
      [role=tabpanel]{margin:4px 12px}
    }
    @media(max-width:330px){dialog{height:513px}}
  </style>
  <dialog aria-labelledby="heading" aria-modal="true">
    <header>
      <h2 id="heading">${mapIcon}地图导航</h2>
      <button type="button" tabindex="-1" aria-label="关闭">${closeIcon}</button>
    </header>
    <div role="tablist" aria-label="地图" tabindex="-1" autofocus></div>
    <div role="tabpanel" id="region" aria-live="polite"><wt-world-map></wt-world-map></div>
    <footer>
      <div class="progress" aria-hidden="true"></div>
      <span class="place" role="status"></span>
      <span class="action"></span>
      <span class="keys switch"><kbd>LB</kbd><kbd>RB</kbd></span>
      <span class="keys"><kbd>East</kbd>关闭</span>
    </footer>
  </dialog>`;

class MapRouter extends MenuDialog {
  constructor() {
    super(markup);
    this.dialog.querySelector('header button').onclick = () => this.cancel();
    this.panel = this.dialog.querySelector('[role=tabpanel]');
    this.map = this.panel.querySelector('wt-world-map');
    this.place = this.dialog.querySelector('.place');
    this.action = this.dialog.querySelector('.action');
    this.progress = this.dialog.querySelector('.progress');
    this.request = 0;
    this.report = () => {
      if (!this.isConnected || !this.dialog.open) return;
      const ready = Boolean(this.map.shown && document.hasFocus() && !document.hidden);
      const request = ++this.request;
      clearTimeout(this.retry);
      this.showSelection(false);
      if (!ready) this.animateHold(0);
      // Cached images can be ready before the new Frame accepts events.
      // Announce this exact view until its owner acknowledges the selection.
      const announce = () => {
        if (this.done || !this.isConnected || this.request !== request) return;
        if (ready) this.retry = setTimeout(announce, 80);
        this.send('map.visibility', {id: this.selected, revision: this.revision, ready, request});
      };
      announce();
    };
    this.map.onVisibility = this.report;
    this.resize = new ResizeObserver(() => this.reveal());
  }
  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('blur', this.report);
    window.addEventListener('focus', this.report);
  }
  disconnectedCallback() {
    clearTimeout(this.retry);
    window.removeEventListener('blur', this.report);
    window.removeEventListener('focus', this.report);
    this.animateHold(0);
    this.resize.disconnect();
    super.disconnectedCallback();
  }
  select(id) {
    this.selected = id;
    this.revision ??= this.data.revision;
    this.cursor ??= this.data.cursor;
    const list = this.focusTarget;
    if (!list.childElementCount) {
      for (const tab of this.data.tabs) {
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = -1;
        button.id = tab.id;
        button.textContent = tab.name;
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-controls', this.panel.id);
        button.onclick = () => this.send('map.select', {id: tab.id});
        list.append(button);
      }
    }
    this.resize.observe(list);
    for (const button of list.children) button.setAttribute('aria-selected', button.id === id);
    this.current = this.shadowRoot.getElementById(id);
    this.panel.setAttribute('aria-labelledby', id);
    const {tabs, plan, mapId} = this.data;
    this.map.receiveRenderContext(this.context);
    this.map.receiveRenderData({
      tab: tabs.find(tab => tab.id === id), region: plan?.regions?.[id], mapImage: plan?.mapImage,
      mapId, curPos: plan?.curPos, cursor: this.cursor,
    });
    this.reveal();
  }
  showSelection(ready) {
    const spot = ready && this.cursor;
    this.map.selectSpot(spot?.spotId);
    this.place.textContent = this.place.title = spot?.name ?? '';
    this.action.textContent = spot?.here ? '已在此地图' :
      spot?.action?.kind === 'region' ? 'South 长按进入子地图' :
      spot?.action?.kind === 'field' ? 'South 长按传送' : '';
  }
  animateHold(duration) {
    this.animation?.cancel();
    this.animation = duration ? this.progress.animate([{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}],
      {duration, fill: 'forwards'}) : null;
  }
  reveal() {
    const list = this.focusTarget;
    const tab = this.current.getBoundingClientRect(), box = list.getBoundingClientRect();
    if (tab.left < box.left) list.scrollLeft -= Math.ceil(box.left - tab.left);
    if (tab.right > box.right) list.scrollLeft += Math.ceil(tab.right - box.right);
  }
  receiveRenderEvent({name, data}) {
    if (name === 'map.ready' && this.request === data.request) {
      clearTimeout(this.retry);
      this.showSelection(true);
    }
    if (name === 'map.hold') this.animateHold(data.duration);
    if (name === 'map.selected') {
      this.cursor = data.cursor;
      this.revision = data.revision;
      this.select(data.selected);
    }
    if (name === 'map.cursor') {
      this.cursor = data;
      this.showSelection(this.map.shown);
    }
  }
}

customElements.define('wt-map-router', MapRouter);
