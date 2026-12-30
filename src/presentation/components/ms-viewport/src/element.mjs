import { npcPlanResources } from '../../ms-npc/src/plan-resources.mjs';
import { validateViewportData } from "./scene-presentation-contract.mjs";
import { TransitionOverlay } from "./transition-overlay.mjs";
import { ScenePresentationSession, sceneConnectionDiagnostics } from "./scene-presentation-session.mjs";
import { getRenderResourceService } from "../../../resources/render-resource-service.mjs";
import { ScenePreparation } from "./scene-preparation.mjs";
import { closeNpcFontContext } from '../../ms-npc/src/fonts.mjs';
import { NPC_RENDER_CATALOG } from '../../ms-npc/src/render-catalog.mjs';
import { prepareNpcTargetFrame } from '../../ms-npc/src/target-preparation.mjs';
import {
  resolveViewportFrame,
  VIEWPORT_RESOLUTION_CHANNEL,
  VIEWPORT_RESOLUTION_EVENT,
  viewportRangeAttributeNames,
  viewportRangeFromAttributes,
} from "./layout.mjs";

const HOST_STYLE = `
:host {
  position: fixed;
  inset: 0;
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  margin: 0;
  overflow: hidden;
}
.stage {
  position: absolute;
  left: 0;
  top: 0;
  transform-origin: 0 0;
  overflow: hidden;
}
.stage ::slotted(*) {
  display: block;
  width: 100%;
  height: 100%;
}
.loading {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  flex-direction: column; gap: 12px; background: #000; color: #eee; font: 16px system-ui;
}
.loading[hidden], .loading:not(.waiting) i, .loading:not(.waiting):has(button[hidden]) span { display: none; }
.loading button { min-height: 40px; padding: 6px 18px; border-radius: 8px; font: inherit; }
.loading button[hidden] + button { display: none; }
.loading.waiting span { display: flex; align-items: baseline; gap: 4px; animation: label-in 90ms ease-out; }
.loading i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; animation: pulse 900ms ease-in-out infinite; }
.loading i:nth-child(2) { animation-delay: -750ms; }
.loading i:nth-child(3) { animation-delay: -600ms; }
@keyframes label-in { from { opacity: 0; } }
@keyframes pulse { 0%, 60%, 100% { opacity: .35; } 30% { opacity: 1; transform: translateY(-3px); } }
@media (prefers-reduced-motion: reduce) { .loading.waiting span, .loading i { animation: none; } }
`;

function cssNumber(value) {
  if (Object.is(value, -0) || value === 0) return "0";
  return String(value);
}

export class MsViewportFrame extends HTMLElement {
  static get observedAttributes() {
    return viewportRangeAttributeNames();
  }

  constructor() {
    super();
    this._context = null;
    this._binding = null; this._session = null; this._sessionClient = null; this._bindingRoot = null; this._protocolScheduled = false; this._bindingInvalid = false;
    this._layout = null;
    this._screenWidth = 0;
    this._screenHeight = 0;
    this._state = "pending";
    this._emittedWidth = null;
    this._emittedHeight = null;
    this._observer = null;
    const shadow = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = HOST_STYLE;
    this._stage = document.createElement("div");
    this._stage.className = "stage";
    this._stage.style.opacity = "0";
    this._stage.append(document.createElement("slot"));
    this._loading = document.createElement("div");
    this._loading.className = "loading";
    this._loading.setAttribute("role", "status");
    const label = document.createElement("span");
    this._loadingText = document.createTextNode("Loading");
    label.append(this._loadingText);
    for (let i = 0; i < 3; i++) label.append(document.createElement("i"));
    this._retry = document.createElement("button");
    const zh = /^zh/i.test(this.ownerDocument.documentElement.lang || navigator.language);
    this._retry.textContent = zh ? "重试" : "Retry";
    this._retry.hidden = true;
    this._retry.addEventListener("click", () => this._preparation.retry());
    const restart = document.createElement("button");
    restart.textContent = zh ? "重新进入游戏" : "Re-enter game";
    restart.addEventListener("click", () => this.ownerDocument.defaultView.location.reload());
    this._loading.append(label, this._retry, restart);
    shadow.append(style, this._stage, this._loading);
    this._overlay = new TransitionOverlay(this);
    this._preparation = new ScenePreparation(this, (state, details) => {
      if (state === "ready") this.firstElementChild?.refreshPaints?.();
      this._reportPresentation(details);
    });
  }

  get sceneVisibility() {
    return this._preparation.state === 'ready' ? 1 - this._overlay.alpha : 0;
  }

  sceneTime(now) { return this._overlay.sceneTime(now); }

  getRenderResourceService() { return getRenderResourceService(this._context.resources); }

  getScenePreparationStatus(root) {
    if (!root || root !== this.firstElementChild || root !== this._preparation.root) return null;
    const {state, token} = this._preparation;
    if (!this._sceneStatus || this._sceneStatus.state !== state || this._sceneStatus.token !== token) {
      this._sceneStatus = Object.freeze({state, token});
    }
    return this._sceneStatus;
  }

  configureResources(options) { this.getRenderResourceService().configure(options); }

  receiveRenderContext(context) {
    if (context === null || typeof context !== "object" || typeof context.emitCustomEvent !== "function") {
      throw new TypeError("Invalid WebPresentationContext");
    }
    if (this._context?.resources !== context.resources) {
      const request=this._npcRequest;
      this._npcTarget?.close();this._npcTarget=null;this._npcRequest=null;
      this._session?.close(); this._session = null; this._sessionClient = null;
      this._preparation.reset(null);
      if(request)context.emitCustomEvent('npc.preparation',{token:request.token,state:'error'},
        {broadcast:false,channel:'adventure.npc-preparation'});
    }
    this._context = context;
    this._preparation.schedule();
    this._schedulePresentation();
    this._publish();
  }

  receiveRenderData(data) {
    try {
      const binding = validateViewportData(data);
      const npcChanged=JSON.stringify(this._npcSource)!==JSON.stringify(data.npcSource);
      const request=Object.hasOwn(data,'npcPreparation')?data.npcPreparation:(npcChanged?null:this._npcRequest??null);
      if(npcChanged||JSON.stringify(request)!==JSON.stringify(this._npcRequest)){
        this._npcTarget?.close();this._npcTarget=null;this._npcRequest=request;this._npcSource=data.npcSource??null;
        if(request){const pending=prepareNpcTargetFrame(this,request);this._npcTarget=pending;
          pending.ready.then(()=>{if(this.isConnected&&this._npcTarget===pending)this._context.emitCustomEvent('npc.preparation',{token:request.token,state:'ready'},{broadcast:false,channel:'adventure.npc-preparation'});},()=>{
            if(this.isConnected&&this._npcTarget===pending)this._context.emitCustomEvent('npc.preparation',{token:request.token,state:'error'},{broadcast:false,channel:'adventure.npc-preparation'});
          });}
      }
      const changed = JSON.stringify(binding) !== JSON.stringify(this._binding);
      this._binding = binding; this._bindingInvalid = false;
      if (changed) this._bindingRoot = this.firstElementChild;
      this._overlay.set(data.transition);
      this._schedulePresentation();
    } catch (error) {
      this._bindingInvalid = true; this._session?.close(); this._session = null;
      this._preparation.fail(error.message);
    }
  }

  _schedulePresentation() {
    if (this._protocolScheduled) return;
    this._protocolScheduled = true;
    queueMicrotask(() => {
      this._protocolScheduled = false;
      if (!this.isConnected || !this._context?.resources || this._bindingInvalid) return;
      if (!this._binding) {this._session?.close();this._session=null;return;}
      try {
        if (!this._session) {
          this._sessionClient=this._context.resources;
          const context=this._context;
          this._session=new ScenePresentationSession(context.resources,(...args)=>context.emitCustomEvent(...args));
        }
        this._bindingRoot ??= this.firstElementChild;
        this._session.bind(this._binding);
        this._reportPresentation();
      } catch (error) {this._preparation.fail(error.message);}
    });
  }

  _reportPresentation(details) {
    const validRoot=this.firstElementChild?.localName==='ms-scene-view' && this.children.length===1
      && this.firstElementChild===this._bindingRoot && this._preparation.root===this.firstElementChild;
    const state=this._bindingInvalid || this._state==='invalid' || this._preparation.state==='error' ? 'error'
      : this._state==='ready' && validRoot && this._preparation.state==='ready' ? 'ready' : 'loading';
    // ScenePreparation observes removal of the PWA's install panel. Keep the
    // first scene paused until the player can see the start of the reveal.
    const startup = state === 'ready' && this._overlay.data && this.ownerDocument.querySelector('[data-map-startup]');
    this._session?.setState(startup ? 'loading' : state,details);
    this._overlay.sync();
  }

  connectedCallback() {
    this._preparation.connect();
    if (this._observer === null && typeof ResizeObserver === "function") {
      this._observer = new ResizeObserver(() => this._apply());
      this._observer.observe(this);
    }
    this._apply();
    this._schedulePresentation();
  }

  disconnectedCallback() {
    this._npcTarget?.close();this._npcTarget=null;
    closeNpcFontContext(this);
    this._session?.close(); this._session=null;this._sessionClient=null;
    this._preparation.disconnect();
    this._overlay.cancel();
    this._observer?.disconnect();
    this._observer = null;
  }
  getNpcSourceTask(){const p=NPC_RENDER_CATALOG.plans[this._npcSource?.planStamp];if(!p)return [];
    return [{id:'npc-resources',mapId:p.mapId,planStamp:this._npcSource.planStamp,sceneEpoch:this._npcSource.sceneEpoch,
      resources:npcPlanResources(p)}];}

  attributeChangedCallback() {
    this._apply();
  }

  diagnostics({ includeResources = false } = {}) {
    return {
      state: this._state,
      mode: this._layout?.mode ?? null,
      width: this._layout?.width ?? null,
      height: this._layout?.height ?? null,
      scaleX: this._layout?.scaleX ?? null,
      scaleY: this._layout?.scaleY ?? null,
      screenWidth: this._screenWidth,
      screenHeight: this._screenHeight,
      preparation: this._preparation.diagnostics(),
      transition: this._overlay.diagnostics(),
      presentation: this._session ? {binding:this._session.binding,connection:this._session.connection,attempt:this._session.attempt,
        sequence:this._session.sequence,state:this._session.state,accepted:this._session.accepted,
        registry:sceneConnectionDiagnostics(this._sessionClient)} : null,
      ...(includeResources ? { resources: this._context?.resources ? this.getRenderResourceService().diagnostics() : null } : {}),
    };
  }

  _apply() {
    if (!this.isConnected) return;
    const range = viewportRangeFromAttributes({
      "min-width": this.getAttribute("min-width"),
      "max-width": this.getAttribute("max-width"),
      "min-height": this.getAttribute("min-height"),
      "max-height": this.getAttribute("max-height"),
    });
    this._screenWidth = this.clientWidth;
    this._screenHeight = this.clientHeight;
    if (range === null) {
      this._layout = null;
      this._state = "invalid";
      this._stage.hidden = true;
      this._writeDiagnostics();
      return;
    }
    if (this._screenWidth <= 0 || this._screenHeight <= 0) {
      this._layout = null;
      this._state = "pending";
      this._stage.hidden = true;
      this._writeDiagnostics();
      return;
    }
    const layout = resolveViewportFrame(this._screenWidth, this._screenHeight, range);
    if (layout === null) {
      this._layout = null;
      this._state = "invalid";
      this._stage.hidden = true;
      this._writeDiagnostics();
      return;
    }
    this._layout = layout;
    this._state = "ready";
    this._stage.hidden = false;
    const offsetX = (this._screenWidth - layout.width * layout.scaleX) / 2;
    const offsetY = (this._screenHeight - layout.height * layout.scaleY) / 2;
    this._stage.style.width = `${layout.width}px`;
    this._stage.style.height = `${layout.height}px`;
    this._stage.style.transform = `translate(${cssNumber(offsetX)}px, ${cssNumber(offsetY)}px) scale(${cssNumber(layout.scaleX)}, ${cssNumber(layout.scaleY)})`;
    this._writeDiagnostics();
    this.firstElementChild?.refreshPaints?.();
    this._publish();
  }

  _writeDiagnostics() {
    this._reportPresentation({restart:this._previousLayoutState==='invalid' && this._state!=='invalid'});
    this._previousLayoutState=this._state;
    this.setAttribute("data-viewport-state", this._state);
    if (this._layout === null) {
      this.removeAttribute("data-viewport-mode");
      this.removeAttribute("data-viewport-width");
      this.removeAttribute("data-viewport-height");
      return;
    }
    this.setAttribute("data-viewport-mode", this._layout.mode);
    this.setAttribute("data-viewport-width", String(this._layout.width));
    this.setAttribute("data-viewport-height", String(this._layout.height));
  }

  _publish() {
    const layout = this._layout;
    if (this._context === null || layout === null) return;
    if (layout.width === this._emittedWidth && layout.height === this._emittedHeight) return;
    this._context.emitCustomEvent(
      VIEWPORT_RESOLUTION_EVENT,
      { width: layout.width, height: layout.height },
      { broadcast: false, channel: VIEWPORT_RESOLUTION_CHANNEL },
    );
    this._emittedWidth = layout.width;
    this._emittedHeight = layout.height;
  }
}

if (globalThis.customElements?.get("ms-viewport-frame") === undefined) {
  globalThis.customElements.define("ms-viewport-frame", MsViewportFrame);
}
