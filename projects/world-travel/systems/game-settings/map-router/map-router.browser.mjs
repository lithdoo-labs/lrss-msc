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
    footer{border-top:1px solid #303946}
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
      <span class="keys"><kbd>LB</kbd><kbd>RB</kbd>切换地图</span>
      <span class="keys"><kbd>East</kbd>关闭</span>
    </footer>
  </dialog>`;

class MapRouter extends MenuDialog {
  constructor() {
    super(markup);
    this.dialog.querySelector('header button').onclick = () => this.cancel();
    this.panel = this.dialog.querySelector('[role=tabpanel]');
    this.map = this.panel.querySelector('wt-world-map');
    this.resize = new ResizeObserver(() => this.reveal());
  }
  disconnectedCallback() {
    this.resize.disconnect();
    super.disconnectedCallback();
  }
  select(id) {
    this.selected = id;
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
      mapId, curPos: plan?.curPos,
    });
    this.reveal();
  }
  reveal() {
    const list = this.focusTarget;
    const tab = this.current.getBoundingClientRect(), box = list.getBoundingClientRect();
    if (tab.left < box.left) list.scrollLeft -= Math.ceil(box.left - tab.left);
    if (tab.right > box.right) list.scrollLeft += Math.ceil(tab.right - box.right);
  }
  receiveRenderEvent({name, data}) {
    if (name === 'map.selected') this.select(data.selected);
  }
}

customElements.define('wt-map-router', MapRouter);
