export async function openLoadout(t, server, browser, settings, prefix, loadout, overrides = {}) {
  t.after(()=>browser.close());
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>{server.closeAllConnections();server.close();});
  const page=await browser.newPage({viewport:{width:1000,height:700}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if (msg.type()==='error') errors.push(msg.text().slice(0,260));});
  const values={loadout,speed:100,jump:100,...overrides};
  await page.addInitScript(({key,values})=>localStorage.setItem(key,JSON.stringify(values)),
    {key:settings.storageKey,values});
  const ready=id=>page.waitForFunction(id=>{
    const frame=document.querySelector('ms-viewport-frame')?.diagnostics();
    return frame?.presentation?.state==='ready' && frame.transition.phase==='idle' &&
      document.querySelector('ms-scene-view')?._data.mapId===id;
  },id,{timeout:180000});
  await page.goto('http://127.0.0.1:'+server.address().port+prefix);
  await ready('910000000');
  return {page,errors,ready};
}
