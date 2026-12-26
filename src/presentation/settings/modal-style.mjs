export const controlsDialog = 'dialog[data-game-controls-fullscreen-overlay]';
export const sliders = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg>';
export const base = `
  :host{font:15px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#f5f7fc;user-select:none}
  *{box-sizing:border-box}
  svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  button{display:grid;place-items:center;color:inherit;background:transparent;border:0;padding:0;
    width:36px;height:36px;border-radius:10px;cursor:pointer;touch-action:manipulation}
  button:hover{color:#74e6c9;background:#74e6c91a}
  button:active{background:#74e6c932}
`;

export const closeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg>';

// Keep the frame and controls identical across product dialogs.
export const modalStyle = `
    dialog{width:min(472px,100% - 24px);max-width:none;max-height:calc(100dvh - 24px);padding:0;
      background:#181e29;color:inherit;font:inherit;border:1px solid #343e50;border-radius:20px;
      box-shadow:0 18px 60px #0006;color-scheme:dark;overflow:hidden}
    dialog[open]{display:flex;flex-direction:column}
    dialog::backdrop{background:#040810c2;backdrop-filter:blur(6px)}
    header,footer,.keys{display:flex;align-items:center}
    footer{justify-content:space-between}
    header{padding:17px 17px 8px 24px;gap:10px}
    h2{display:flex;align-items:center;gap:10px;font-size:21px;font-weight:650;margin:0;flex:none}
    header button{color:#b3bdd1;margin-left:auto;flex:none}
    footer{margin:0 22px;padding:14px 0 17px;color:#acb9cb;font-size:13px;flex-wrap:wrap;gap:6px 12px}
    .keys{gap:5px}
    kbd{font:600 12px/1.5 system-ui;color:#e5edf7;padding:1px 6px;background:#293243;border-radius:5px}
    @media(max-height:450px),(max-width:375px){
      header{padding:6px 8px 2px 14px} h2{font-size:18px}
      footer{margin:0 12px;padding:7px 0;font-size:12px;gap:3px 6px}
    }
    @media(max-height:240px){header{padding-block:0} footer{padding-block:2px}}
`;
