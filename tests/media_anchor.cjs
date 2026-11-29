"use strict";
const {test}=require("node:test"), assert=require("node:assert/strict");
const {musicURL,watchURL,pickTab,controller}=require("../media-anchor/background.js");
const home="https://music.youtube.com/";
const watch=home+"watch?v=abcdefghijk&list=abc";
test("exact origin and sanitized last track",()=>{
  assert.equal(musicURL(home),true);
  for(const url of ["https://www.youtube.com/","https://music.youtube.com.evil.test/","http://music.youtube.com/","https://x@music.youtube.com/"])assert.equal(musicURL(url),false);
  assert.equal(watchURL(watch+"&private=secret"),watch);
  assert.equal(watchURL(home),null);
});
test("sticky target wins over recently audible tab; private tabs excluded",()=>{
  const tabs=[{id:1,url:home},{id:2,url:home,audible:true},{id:3,url:home,incognito:true,audible:true},{id:4,url:"https://www.youtube.com/",audible:true}];
  assert.equal(pickTab(tabs,1).id,1);
  assert.equal(pickTab(tabs,null).id,2);
});
function mock(tabs){
  const calls=[],data={"elfshell-media-anchor-v1":{enabled:true}};
  let allowed=true;
  return {calls,data,deny:()=>allowed=false,api:{
    permissions:{contains:async()=>allowed},
    storage:{local:{get:async key=>({[key]:data[key]}),set:async x=>Object.assign(data,x)}},
    tabs:{query:async()=>tabs,get:async id=>tabs.find(x=>x.id===id),
      create:async opts=>{calls.push(["create",opts]);const tab={id:9,url:opts.url};tabs.push(tab);return tab;},
      update:async(id,opts)=>{calls.push(["update",id,opts]);Object.assign(tabs.find(t=>t.id===id),opts);}},
    scripting:{executeScript:async o=>{calls.push(["execute",o.target.tabId,o.args[0]]);return [{result:{ok:true}}];}}
  }};
}
test("P1-P3 route only to anchored music tab",async()=>{
  const m=mock([{id:1,url:watch},{id:2,url:"https://www.youtube.com/",audible:true}]);
  const c=controller(m.api,async()=>{});
  for(const action of ["play-pause","next","previous"])assert.equal((await c.command(action)).ok,true);
  assert.deepEqual(m.calls,[["execute",1,"play-pause"],["execute",1,"next"],["execute",1,"previous"]]);
  assert.equal(m.data["elfshell-media-anchor-last-watch-v1"],watch);
  m.deny();assert.equal((await c.command("play-pause")).ok,false);
  assert.equal(m.calls.length,3);
});
test("missing tab opens in background and explicitly plays",async()=>{
  const m=mock([]),c=controller(m.api,async()=>{});
  assert.equal((await c.command("next")).ok,false);
  assert.equal((await c.command("play-pause")).ok,true);
  assert.deepEqual(m.calls,[["create",{url:home,active:false}],["execute",9,"play"]]);
});
test("restored queue timeout falls back to saved watch URL",async()=>{
  const m=mock([]);m.data["elfshell-media-anchor-last-watch-v1"]=watch;
  let tries=0;
  m.api.scripting.executeScript=async()=>[{result:++tries<=20?{ok:false,retry:true}:{ok:true}}];
  const c=controller(m.api,async()=>{});
  assert.equal((await c.command("play-pause")).ok,true);
  assert.deepEqual(m.calls,[["create",{url:home,active:false}],["update",9,{url:watch}]]);
});
