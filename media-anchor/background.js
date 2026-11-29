/* MPL-2.0 — optional local YouTube Music bridge. */
"use strict";
(() => {
  const ORIGIN = "https://music.youtube.com";
  const MATCH = ORIGIN + "/*";
  const PREF = "elfshell-media-anchor-v1";
  const LAST = "elfshell-media-anchor-last-watch-v1";
  const HOST = "com.elfshell.ayarime.media_anchor";
  const REQUIRED = {permissions:["nativeMessaging","scripting"], origins:[MATCH]};
  const actions = new Set(["play-pause","next","previous"]);
  function musicURL(raw) {
    try { const u = new URL(raw); return u.origin === ORIGIN && !u.username && !u.password; }
    catch { return false; }
  }
  function watchURL(raw) {
    if (!musicURL(raw)) return null;
    const u = new URL(raw);
    const v = u.searchParams.get("v");
    if (u.pathname !== "/watch" || !v || !/^[A-Za-z0-9_-]{11}$/.test(v)) return null;
    const out = new URL("/watch",ORIGIN);
    out.searchParams.set("v",v);
    for (const k of ["list","index"]) {
      const s=u.searchParams.get(k);
      if(s && /^[A-Za-z0-9_-]{1,150}$/.test(s)) out.searchParams.set(k,s);
    }
    return out.href;
  }
  function pickTab(tabs, anchored) {
    const eligible=tabs.filter(t=>!t.incognito && musicURL(t.url));
    return eligible.find(t=>t.id===anchored) ||
      eligible.sort((a,b)=>Number(!!b.audible)-Number(!!a.audible) || (b.lastAccessed||0)-(a.lastAccessed||0) || a.id-b.id)[0];
  }
  // Executed only in the approved origin, in Firefox's isolated extension world.
  async function pageAction(action) {
    if (location.origin !== "https://music.youtube.com") return {ok:false,error:"Wrong origin"};
    const bar=document.querySelector("ytmusic-player-bar");
    const media=[...document.querySelectorAll("video,audio")].find(m=>m.currentSrc || m.src);
    if (!bar || !media) return {ok:false,retry:true,error:"Player not ready"};
    const button = selector => bar.querySelector(selector);
    if (action === "next" || action === "previous") {
      const b=button(action==="next"?".next-button":".previous-button");
      if (!b || b.disabled || b.getAttribute("aria-disabled")==="true") return {ok:false,error:"Track navigation unavailable"};
      b.click(); return {ok:true};
    }
    if (action === "play-pause" && !media.paused && !media.ended) {
      const b=button(".play-pause-button");
      if(b) b.click(); else media.pause();
      return {ok:true};
    }
    if (!media.paused && !media.ended) return {ok:true};
    const b=button(".play-pause-button");
    if (b && !b.disabled && b.getAttribute("aria-disabled")!=="true") {
      b.click();
      await new Promise(resolve=>setTimeout(resolve,350));
      if (!media.paused && !media.ended) return {ok:true};
    }
    try { await media.play(); return {ok:true}; }
    catch { return {ok:false,error:"Playback blocked or unavailable; allow autoplay for music.youtube.com and check sign-in/queue"}; }
  }
  function controller(api, sleep=ms=>new Promise(r=>setTimeout(r,ms))) {
    let anchor=null;
    async function remember(tab) {
      if (tab?.id!==anchor || tab.incognito || !(await api.storage.local.get(PREF))[PREF]?.enabled) return;
      const url=watchURL(tab.url);
      if(url) await api.storage.local.set({[LAST]:url});
    }
    async function act(id, action, attempts=1, opening=false) {
      for(let i=0;i<attempts;i++){
        if (!await api.permissions.contains(REQUIRED) || !(await api.storage.local.get(PREF))[PREF]?.enabled) return {ok:false,error:"Media Anchor disabled or permission revoked"};
        let tab;
        try { tab=await api.tabs.get(id); } catch { return {ok:false,error:"Music tab closed"}; }
        if(tab.incognito) return {ok:false,error:"Private tab excluded"};
        if(!musicURL(tab.url)) {
          if(opening && (!tab.url || tab.url==="about:blank") && i+1<attempts){await sleep(500);continue;}
          return {ok:false,error:"Music tab navigated away"};
        }
        let result;
        try {
          const rows=await api.scripting.executeScript({target:{tabId:id},func:pageAction,args:[action]});
          result=rows[0]?.result;
        } catch { result={ok:false,retry:true,error:"Music page loading"}; }
        if(result && !result.retry) return result;
        if(i+1<attempts) await sleep(500);
      }
      return {ok:false,retry:true,error:"Music player did not initialize"};
    }
    async function command(action) {
      if(!actions.has(action)) return {ok:false,error:"Unsupported action"};
      if(!await api.permissions.contains(REQUIRED)) return {ok:false,error:"Enable Media Anchor in Ayarime preferences"};
      const pref=(await api.storage.local.get(PREF))[PREF];
      if(!pref?.enabled) return {ok:false,error:"Media Anchor disabled"};
      const tabs=await api.tabs.query({url:MATCH});
      let target=pickTab(tabs,anchor);
      if(target) {
        anchor=target.id; await remember(target);
        const existing=await act(anchor,action,8);
        if(action!=="play-pause" || !existing.retry) return existing;
        const last=watchURL((await api.storage.local.get(LAST))[LAST]);
        const live=await api.tabs.get(anchor);
        if(!last || live.incognito || !musicURL(live.url) || watchURL(live.url)) return existing;
        await api.tabs.update(anchor,{url:last});
        return act(anchor,"play",20,true);
      }
      if(action!=="play-pause") return {ok:false,error:"No YouTube Music tab; press P1 first"};
      // Let the service restore its own queue first; use a stored watch URL only if it cannot.
      const last=watchURL((await api.storage.local.get(LAST))[LAST]);
      target=await api.tabs.create({url:ORIGIN+"/",active:false});
      anchor=target.id;
      let result=await act(anchor,"play",20,true);
      if(result.retry && last) {
        const live=await api.tabs.get(anchor);
        if(live.incognito || !musicURL(live.url)) return {ok:false,error:"Music tab navigated away"};
        await api.tabs.update(anchor,{url:last});
        result=await act(anchor,"play",20,true);
      }
      if(result.ok) await remember(await api.tabs.get(anchor));
      return result;
    }
    return {command,remember,removed:id=>{if(id===anchor)anchor=null;}};
  }
  if(typeof module!=="undefined" && module.exports) {
    module.exports={musicURL,watchURL,pickTab,controller,pageAction}; return;
  }
  const ctl=controller(browser);
  let port=null, chain=Promise.resolve(), generation=0;
  async function refresh() {
    const seq=++generation;
    const pref=(await browser.storage.local.get(PREF))[PREF];
    const granted=await browser.permissions.contains(REQUIRED);
    if(seq!==generation) return;
    if(!pref?.enabled || !granted) {
      if(port){const old=port;port=null;old.disconnect();}
      return;
    }
    if(port) return;
    try {
      const connection=browser.runtime.connectNative(HOST); port=connection;
      connection.onMessage.addListener(message=>{
        if(connection!==port || !message || typeof message.id!=="string" || !actions.has(message.action)) return;
        chain=chain.then(async()=>{
          const result=await ctl.command(message.action);
          if(port===connection) connection.postMessage({id:message.id,...result});
        }).catch(error=>{if(port===connection) connection.postMessage({id:message.id,ok:false,error:String(error.message||error)});});
      });
      connection.onDisconnect.addListener(()=>{
        if(port===connection) port=null;
        // Read lastError while the callback is active. Re-enable in preferences or restart Firefox to reconnect.
        if(connection.error) console.warn("Media Anchor host disconnected:",connection.error.message);
      });
    } catch(error) { console.warn("Media Anchor unavailable:",error.message); }
  }
  const safeRefresh=()=>refresh().catch(e=>console.warn("Media Anchor:",e.message));
  browser.runtime.onStartup.addListener(safeRefresh);
  browser.runtime.onInstalled.addListener(safeRefresh);
  browser.storage.onChanged.addListener((changes,area)=>{if(area==="local" && changes[PREF])safeRefresh();});
  browser.permissions.onAdded.addListener(safeRefresh);
  browser.permissions.onRemoved.addListener(safeRefresh);
  browser.tabs.onRemoved.addListener(ctl.removed);
  browser.tabs.onUpdated.addListener((_id,change,tab)=>{
    if(change.url && musicURL(tab.url)) ctl.remember(tab).catch(()=>{});
  },{urls:[MATCH],properties:["url"]});
  safeRefresh();
})();
