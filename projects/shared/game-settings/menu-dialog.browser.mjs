import {controlsDialog} from '../../../src/presentation/settings/modal-style.mjs';

// Each page has its own element and native dialog. The Settings Frame owns
// removal for every exit, including controller input and runtime cancellation.
export class MenuDialog extends HTMLElement {
  constructor(markup, channel) {
    super();
    this.routing = {broadcast: 'top-frame', channel};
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
    clearTimeout(this.cancelRetry);
    document.removeEventListener('beforetoggle', this.preventOverlay, true);
    this.dialog.close();
  }

  open() {
    if (!this.isConnected || !this.context || !this.data || this.dialog.open || this.done) return;
    if (this.blockedByControls || document.querySelector(controlsDialog + '[open]')) {
      // The first render can precede the Frame's input subscription. Removal
      // acknowledges cancellation, even if Controls closes in the meantime.
      this.blockedByControls = true;
      clearTimeout(this.cancelRetry);
      this.cancelRetry = setTimeout(() => this.open(), 80);
      return this.send('settings.cancel', {});
    }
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
    this.context.emitCustomEvent(name, data, this.routing);
  }
  cancel() { this.send('settings.cancel', {}, true); }
}
