import assert from 'node:assert/strict';

// Exercise the real scene subscription, owner identity and request/acknowledgement protocol.
export function createSessionEventHarness() {
  const listeners = [];
  return {
    listeners,
    client: Object.freeze({
      publish() {},
      subscribe(channels, listener) {
        const entry = { channels: [...channels], listener, closed: false };
        listeners.push(entry);
        return {
          close() { entry.closed = true; },
          closed: (channels.includes('adventure.skill-handoff')||channels.includes('adventure.npc-preparation')) ? new Promise(()=>{}) : Promise.resolve({ reason: "closed" }),
        };
      },
    }),
    dispatch(channel, type, payload) {
      for (const entry of listeners) {
        if (entry.closed || !entry.channels.includes(channel)) continue;
        entry.listener({ channel, type, payload, source: { subsystemKey: "adventure-map" } });
      }
    },
  };
}

export function openContactGate(h) {
  const start=h.domain().updates.length;
  const binding=(h.domain().replacements?.at(-1) ?? h.domain().initialState).roots.find(root=>root.tag==='ms-viewport-frame').data.presentation;
  const send=(type,data)=>h.sessionHarness.dispatch('adventure.scene',type,{domainId:'field',targetKey:'viewport:frame',data});
  send('scene.presentation.request',{...binding,requestId:'runtime-test'});
  const acknowledged=h.domain().updates.slice(start).flatMap(u=>u.nodes).filter(n=>n.data?.set?.presentation).at(-1)?.data.set.presentation;
  assert.equal(acknowledged?.requestId,'runtime-test');
  assert.equal(acknowledged.sceneEpoch,binding.sceneEpoch);
  const status={...acknowledged,connection:1,attempt:0,sequence:1,state:'loading'};
  send('scene.presentation',status);send('scene.presentation',{...status,sequence:2,state:'ready'});
  let sequence=2,attempt=0;
  const close=()=>send('scene.presentation',{...status,attempt:++attempt,sequence:++sequence,state:'loading'});
  close.ready=()=>send('scene.presentation',{...status,attempt,sequence:++sequence,state:'ready'});
  close.error=()=>send('scene.presentation',{...status,attempt,sequence:++sequence,state:'error'});
  return close;
}
