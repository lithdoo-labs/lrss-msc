import {base, modalStyle, sliders} from '../../../../src/presentation/settings/modal-style.mjs';
import {MenuDialog} from '../menu-dialog.browser.mjs';

export function registerBasicMenu({tag, channel, choices}, rightIcon) {
  const markup = `
  <style>${base}${modalStyle}
    dialog{width:min(428px,100% - 32px);background:none;border:0;border-radius:0;box-shadow:none}
    .choices{display:grid;grid-template-columns:1fr 1fr;gap:clamp(10px,3vw,20px);outline:none}
    button{width:100%;height:min(158px,100dvh - 32px);border-radius:20px;border:1px solid #455168;
      background:#1c2432;color:#e2e9f5;font:650 clamp(17px,4vw,21px)/1.3 system-ui,"Microsoft YaHei",sans-serif;
      align-content:center;gap:clamp(6px,3dvh,18px);transition:color .12s,background .12s}
    button svg{width:clamp(28px,7vw,40px);height:auto;stroke-width:1.65}
    button:hover{background:#28374a;border-color:#74e6c9}
    button[aria-pressed=true]{background:#74e6c9;border-color:#a6f5df;color:#102d2c}
    button:active{filter:brightness(.9)}
    @media(prefers-reduced-motion:reduce){button{transition:none}}
  </style>
  <dialog aria-label="暂停菜单" aria-modal="true">
    <div class="choices" tabindex="-1" autofocus>
      <button type="button" tabindex="-1">${sliders}</button>
      <button type="button" tabindex="-1">${rightIcon}</button>
    </div>
  </dialog>`;

  class BasicMenu extends MenuDialog {
    constructor() {
      super(markup, channel);
      this.buttons = this.dialog.querySelectorAll('button');
      this.buttons.forEach((button, index) => {
        const {key, label} = choices[index];
        button.dataset.key = key;
        button.append(label);
        button.onclick = () => this.send('basic.choose', {key}, true);
      });
    }
    select(key) {
      this.selected = key;
      for (const button of this.buttons) button.setAttribute('aria-pressed', button.dataset.key === key);
    }
    receiveRenderEvent({name, data}) {
      if (name === 'basic.selected') this.select(data.selected);
    }
  }

  customElements.define(tag, BasicMenu);
}
