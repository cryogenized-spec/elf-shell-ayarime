"use strict";
const PREF="elfshell-media-anchor-v1",LAST="elfshell-media-anchor-last-watch-v1";
const required={permissions:["nativeMessaging","scripting"],origins:["https://music.youtube.com/*"]};
const status=document.getElementById("status");
async function render(){
  const pref=(await browser.storage.local.get(PREF))[PREF];
  status.textContent=pref?.enabled && await browser.permissions.contains(required) ? "Enabled. Run ytmctl status to check the native connection." : "Disabled.";
}
document.getElementById("enable").addEventListener("click",async()=>{
  try{
    if(!await browser.permissions.request(required)){status.textContent="Permission not granted.";return;}
    await browser.storage.local.set({[PREF]:{enabled:true,revision:Date.now()}});
    await render();
  }catch(e){status.textContent=e.message;}
});
document.getElementById("disable").addEventListener("click",async()=>{
  // Shared grants may still be required by RSS, telemetry or the assistant.
  await browser.storage.local.set({[PREF]:{enabled:false}});
  await render();
});
document.getElementById("forget").addEventListener("click",async()=>{
  await browser.storage.local.remove(LAST);status.textContent="Stored track forgotten.";
});
render().catch(e=>status.textContent=e.message);
