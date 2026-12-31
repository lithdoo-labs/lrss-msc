// Product-local overlay. The simulation owns HP, stage changes and completion time.
(() => {
  const template = document.createElement('template');
  template.innerHTML = `
    <style>
      :host{display:block;position:fixed;z-index:6;pointer-events:none;user-select:none;container:hud / inline-size;
        inset:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);
        color:#fff3cd;font:700 clamp(14px,1.6vmin,24px)/1.2 "Microsoft YaHei",system-ui,sans-serif;text-shadow:0 1px 2px #100500}
      :host([departing="true"]){display:none}
      section{box-sizing:border-box;position:absolute;left:50%;top:clamp(6px,1.45vh,24px);
        transform:translateX(-50%);width:min(31.5em,100% - 28px);padding:.5em 1.14em .64em;border-radius:5px;
        border:1px solid #f1b256;box-shadow:0 0 0 2px #35180b,0 3px 10px #150000b0,inset 0 0 0 2px #613115;
        background:linear-gradient(#442322f5,#1b1117f5)}
      section::before,section::after{content:"";position:absolute;top:calc(50% - 5px);width:8px;height:8px;
        background:#ffcb65;border:2px solid #71320c;transform:rotate(45deg);box-shadow:0 0 0 1px #ffda7d}
      section::before{left:-6px}section::after{right:-6px}
      header{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px .7em;margin-bottom:.35em}
      b{letter-spacing:2px;font-size:1.14em}small{font-size:.86em;color:#ffce79;font-weight:600}
      output{margin-left:auto;font-variant-numeric:tabular-nums;font-size:.93em;white-space:nowrap}
      .track{height:.72em;background:#180d12;border:1px solid #9d6939;border-radius:3px;overflow:hidden;position:relative}
      i{display:block;height:100%;background:linear-gradient(#fff3a0,#ffab23 33%,#ed6615 68%,#ae3609)}
      .arms .track::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,
        transparent 0 calc(12.5% - 2px),#341919 calc(12.5% - 2px) 12.5%)}
      .stage1 i{background:linear-gradient(#fff694,#ffb015 35%,#e76b06)}
      .stage2 i{background:linear-gradient(#ffd498,#ff6845 35%,#dd3116)}
      .stage3 i{background:linear-gradient(#ffb9ae,#f64355 35%,#b51431)}
      /* Reserve the launcher, buff and end diamond on both sides of the safe area. */
      .duel{max-width:calc(100% - 204px)}
      .duel[data-long]{width:min(36em,100% - 28px)}
      @container hud (width < 610px){
        .duel{top:54px;max-width:none}
      }
      .pair{container:pair / inline-size}
      .pair .names,.pair .track{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
      .pair .names{position:relative;column-gap:1em;margin-bottom:.35em;min-height:1.14lh;align-items:center}
      .pair .names::after{content:"";position:absolute;inset:0;margin:auto;width:1px;height:.9em;background:#f1b256}
      .fish{margin:0;gap:1px .28em;align-items:center;white-space:nowrap;flex-wrap:nowrap}
      .fish b{font-size:1em;letter-spacing:0}
      .fish small{font-size:.82em;word-spacing:-.1em}
      .fish small:empty{display:none}
      .fish output{font:700 .85em/1.2 Arial,sans-serif;font-size-adjust:ch-width .55;word-spacing:-.14em}
      .fish[data-side=right]{flex-direction:row-reverse}
      .fish[data-side=right] output{margin:0 auto 0 0;text-align:right}
      .pair .track::after{content:"";position:absolute;inset:0 auto 0 50%;width:2px;margin-left:-1px;background:#341919}
      .pair .half:first-child i{background:linear-gradient(#a5fcff,#49d7ed 42%,#2893d6)}
      .pair .half:last-child i{margin-left:auto;background:linear-gradient(#fff3a0,#ffab23 42%,#ec6218)}
      .pair [data-shield="141"] small{color:#e3b3ff}
      .pair [data-shield="140"] small{color:#ffe298}
      .pair [data-down=true]{opacity:.72}
      @container pair (width < 28.6em){
        .fish{flex-wrap:wrap}
        .fish output{flex-basis:100%}
      }
      @container pair (width < 33em){
        [data-long] .fish{flex-wrap:wrap}
        [data-long] .fish output{flex-basis:100%}
      }
      .won{top:max(32%,4.6em);transform:translate(-50%,-50%);text-align:center;width:min(24.3em,100% - 28px);padding:1.35em .85em}
      .won strong{display:block;color:#ffd379;font-size:1.86em;letter-spacing:4px;margin:7px auto 10px}
      .won span{font-weight:500;font-size:.93em}
      .cleanse{position:absolute;top:calc(100% + .55em);left:0;width:100%;text-align:center;color:#fff6bd;text-shadow:0 1px 3px #000,0 0 5px #000}
      [hidden]{display:none}
      @media(max-width:420px),(max-height:420px){
        :host{font-size:13px}section{padding:4px 9px 5px}header{column-gap:6px}
        .combat header,.pair .names{margin-bottom:3px}
        .track{height:6px}.won{padding:10px}
      }
    </style>
    <section>
      <div class="combat">
        <header><b>扎昆</b><small></small><output></output></header>
        <div class="track" role="progressbar" aria-valuemin="0"><i></i></div>
      </div>
      <div class="pair" hidden><div class="names"></div><div class="track"></div></div>
      <div class="cleanse" role="status" hidden>按 C 键解除异常</div>
      <div class="result" hidden role="status">
        <small>扎 昆 的 祭 台</small><strong>挑战成功</strong><span></span>
      </div>
    </section>`;
  class AltarStatus extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({mode: 'open'}).append(template.content.cloneNode(true));
    }
    createPair() {
      const pair=this.shadowRoot.querySelector('.pair');
      return ['left','right'].map(side=>{
        const item=this.shadowRoot.querySelector('.combat header').cloneNode(true);
        const bar=this.shadowRoot.querySelector('.combat .track').cloneNode(true);
        item.className='fish';
        item.dataset.side=side;
        const name=side==='left' ? '左鱼王' : '右鱼王';
        item.querySelector('b').textContent=name;
        bar.className='half';
        bar.hidden=false;
        bar.setAttribute('aria-label',name);
        pair.querySelector('.names').append(item);
        pair.querySelector('.track').append(bar);
        return {side,item,bar,fill:bar.querySelector('i'),state:item.querySelector('small'),amount:item.querySelector('output')};
      });
    }
    receiveRenderData({status: data}) {
      const {phase, stage, hp, maxHP, count, total, elapsed} = data;
      const el = selector => this.shadowRoot.querySelector(selector);
      this.dataset.phase = phase;
      this.dataset.stage = String(stage);
      const sequence = data.stages !== undefined;
      el('section').hidden = !sequence && phase === 'waiting';
      el('.cleanse').hidden = !data.cleanse;
      const duel=data.parallel && phase!=='waiting' && phase!=='victory';
      el('section').toggleAttribute('data-long', duel && data.rightMax >= 1000000);
      el('.pair').hidden=!duel;
      if (duel) {
        this.fish ??= this.createPair();
        el('section').className='duel';
        el('.combat').hidden=true;
        el('.result').hidden=true;
        for (const {side,item,bar,fill,state,amount} of this.fish) {
          const value=data[side+'HP'], max=data[side+'Max'];
          const shield=data[side+'Shield'];
          item.dataset.down=String(!value);
          item.dataset.shield=shield || '';
          state.textContent=!value ? '已击败' : shield ?
            (shield===140 ? '物免 ' : '魔免 ')+data[side+'Seconds']+'秒' : '';
          amount.textContent=value.toLocaleString('en-US')+' / '+max.toLocaleString('en-US');
          bar.setAttribute('aria-valuenow',value);
          bar.setAttribute('aria-valuemax',max);
          fill.style.width=100*value/max+'%';
        }
        return;
      }
      const elapsedLabel = elapsed === undefined ? '' : [Math.floor(elapsed/60),elapsed%60].map(n=>String(n).padStart(2,'0')).join(':');
      el('header b').textContent = sequence ? data.label : '扎昆';
      el('.result small').textContent = sequence ? data.label : '扎 昆 的 祭 台';
      el('.track').hidden = phase === 'waiting';
      if (phase === 'waiting') {
        el('section').className = data.parallel ? 'duel' : '';
        el('.combat').hidden = false;
        el('.result').hidden = true;
        el('header small').textContent = '准备中';
        el('output').textContent = data.parallel ? '' : elapsedLabel;
        return;
      }
      const won = phase === 'victory';
      el('section').className = won ? 'won' : stage ? 'stage' + stage : 'arms';
      el('.combat').hidden = won;
      el('.result').hidden = !won;
      if (won) {
        el('.result span').textContent = '用时 ' + elapsedLabel + (data.side || data.parallel
          ? '　·　前往中央光门按 ↑ 返回' : '　·　前往左侧光门按 ↑ 返回');
        return;
      }
      const defense = data.immunity ? (data.immunity===140 ? '物免 ' : '魔免 ')+data.immuneSeconds+'秒　' : '';
      const label = data.side ? defense+elapsedLabel : sequence ? '阶段 '+stage+' / '+data.stages+'　'+elapsedLabel : stage ? '本体 ' + ['Ⅰ', 'Ⅱ', 'Ⅲ'][stage - 1] + ' / Ⅲ' : '剩余手臂';
      const current = stage ? hp : count, max = stage ? maxHP : total;
      el('header small').textContent = label;
      el('output').textContent = current.toLocaleString('en-US') + ' / ' + max.toLocaleString('en-US');
      const track = el('.track');
      track.setAttribute('aria-label', el('header b').textContent+' '+label);
      track.setAttribute('aria-valuenow', current);
      track.setAttribute('aria-valuemax', max);
      el('i').style.width = (100 * current / max) + '%';
    }
  }
  customElements.define('bb-altar-status', AltarStatus);
})();
