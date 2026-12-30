(() => {
  "use strict";
  if (location.pathname.startsWith("/analytics") || !window.crypto?.randomUUID) return;
  const key = "tysm-analytics-consent-v1";
  let consent = null; try { consent = localStorage.getItem(key); } catch {}
  let active=false, timer=0, visit=null, session=null, last=performance.now(), path=location.pathname;
  const route = p => p === "/" ? "/" : /^\/commons(?:\/|$)/.test(p) ? "/commons" : /^\/start(?:\/|$)/.test(p) ? "/start" : /^\/gravelink(?:\/|$)/.test(p) ? "/gravelink" : /^\/checkout(?:\/|$)/.test(p) ? "/checkout" : "/other";
  const source=()=>{try{const host=new URL(document.referrer).hostname;if(host===location.hostname)return "direct";if(/google\.|bing\.|duckduckgo\.|yahoo\./i.test(host))return "search";if(/facebook\.|instagram\.|linkedin\.|tiktok\.|reddit\.|twitter\.|^x\.com$/i.test(host))return "social";return "referral";}catch{return "direct";}};
  let origin=source();
  function newVisit(){visit={consent:true,session,visit:crypto.randomUUID(),path:route(location.pathname),seconds:0,clicks:{},source:origin};last=performance.now();path=location.pathname;}
  function tick(){const now=performance.now();if(document.visibilityState==="visible"&&visit)visit.seconds+=Math.min(10,(now-last)/1000);last=now;}
  function flush(){if(!active||!visit)return;const body=JSON.stringify({...visit,seconds:Math.floor(visit.seconds)});fetch("/api/visitor-analytics",{method:"POST",headers:{"Content-Type":"application/json"},body,keepalive:true,credentials:"same-origin"}).catch(()=>{});}
  function toggle(on){active=on;try{localStorage.setItem(key,on?"yes":"no");}catch{}if(on){try{session=sessionStorage.getItem(key+"-session");if(!session){session=crypto.randomUUID();sessionStorage.setItem(key+"-session",session)}}catch{session=crypto.randomUUID()}newVisit();flush();clearInterval(timer);let t=0;timer=setInterval(()=>{if(location.pathname!==path){tick();flush();newVisit();flush();}else tick();if(++t%60===0)flush();},1000);}else{clearInterval(timer);visit=null;try{sessionStorage.removeItem(key+"-session")}catch{}}}
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden"){flush();}last=performance.now();});
  window.addEventListener("pagehide",flush);
  document.addEventListener("click",event=>{
    if(!active||!visit||!(event.target instanceof Element))return;
    const el=event.target.closest("button,a");if(!el||el.closest("#tysm-analytics-preferences,form,[contenteditable]"))return;
    // Classify a fixed, public action vocabulary; never send text, input values, URLs or selectors.
    const label=(el.getAttribute("aria-label")||el.textContent||"").trim().toLowerCase();
    const action=/request.*meeting|book.*meeting|schedule.*meeting/.test(label)?"request-meeting":/ai front desk/.test(label)?"ai-front-desk":/workflow automation/.test(label)?"workflow-automation":/company knowledge/.test(label)?"company-knowledge":/private ai/.test(label)?"private-ai":/commons/.test(label)?"commons":el.closest("nav")?"navigation":el.tagName==="A"?"link":"button";
    visit.clicks[action]=(visit.clicks[action]||0)+1;
  },true);
  function mount(){
    const root=document.createElement("aside");root.id="tysm-analytics-preferences";root.setAttribute("aria-label","Analytics privacy preferences");
    root.style.cssText="position:fixed;bottom:12px;left:12px;z-index:10000;font:13px system-ui,sans-serif;color:#222;background:#fff;border:1px solid #bbb;border-radius:8px;max-width:min(320px,calc(100vw - 24px));padding:10px;box-shadow:0 3px 14px #0002";
    const p=document.createElement("p");p.textContent="Allow anonymous site analytics? We measure pages, navigation, active time and approximate network information. No form entries or exact IP addresses are stored.";
    const yes=document.createElement("button"),no=document.createElement("button"),settings=document.createElement("button");
    yes.textContent="Allow";no.textContent="Decline";settings.textContent="Analytics preferences";
    for(const b of [yes,no,settings]){b.type="button";b.style.cssText="font:inherit;padding:7px 10px;margin:2px;border:1px solid #999;background:white;color:#222;border-radius:5px;cursor:pointer";}
    function show(open){p.hidden=!open;yes.hidden=!open;no.hidden=!open;settings.hidden=open;}
    yes.onclick=()=>{toggle(true);show(false);};no.onclick=()=>{toggle(false);show(false);};settings.onclick=()=>show(true);
    root.append(p,yes,no,settings);document.body.append(root);show(consent!=="yes"&&consent!=="no");if(consent==="yes")toggle(true);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();