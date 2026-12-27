import {controlsDialog} from '../../../../src/presentation/settings/modal-style.mjs';
import {settings} from './settings.mjs';

const routing = {broadcast: 'top-frame', channel: settings.channel};
export const mapIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 5 6-3 8 3 6-3v17l-6 3-8-3-6 3zM8 2v17M16 5v17"/></svg>';

// Each page has its own element and native dialog. The Settings Frame owns
// removal for every exit, including controller input and runtime cancellation.
export class MenuDialog extends HTMLElement {
  constructor(markup) {
    super();
    this.attachShadow({mode: 'open'}).innerHTML = markup;
    this.dialog = this.shadowRoot.querySelector('dialog');
    this.focusTarget = this.dialog.querySelector('[autofocus]');
    this.preventOverlay = event => {
      if (event.newState === 'open' && event.target.matches(controlsDialog)) event.preventDefault();
    };
    this.dialog.oncancel = event => { event.preventDefault(); this.cancel(); };
    this.dialog.onclick = event => {
      if (event.target !== this.dialog) return;
      const {left, right, top, bottom} = this.dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) this.cancel();
    };
    // The controls producer suspends keyboard input while a native button has focus.
    this.dialog.onmousedown = event => { if (event.target.closest('button')) event.preventDefault(); };
  }

  connectedCallback() { this.open(); }
  receiveRenderContext(context) { this.context = context; this.open(); }
  receiveRenderData(data) { this.data = data; this.open(); }
  disconnectedCallback() {
    document.removeEventListener('beforetoggle', this.preventOverlay, true);
    this.dialog.close();
  }

  open() {
    if (!this.isConnected || !this.context || !this.data || this.dialog.open || this.done) return;
    if (document.querySelector(controlsDialog + '[open]')) return this.cancel();
    document.addEventListener('beforetoggle', this.preventOverlay, true);
    this.dialog.showModal();
    // The renderer can move the same root after Controls appends its overlay.
    // A DOM move drops native modality but must preserve this Frame's selection.
    this.select(this.selected ?? this.data.selected);
  }

  send(name, data, finish = false) {
    if (this.done || !this.isConnected) return;
    this.done = finish;
    if (this.dialog.open) this.focusTarget.focus({preventScroll: true});
    this.context.emitCustomEvent(name, data, routing);
  }
  cancel() { this.send('settings.cancel', {}, true); }
}
