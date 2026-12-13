// EDGE release smoke test: real Chromium, local mock APIs, no secrets or production traffic.
// Run from repository root with Node 22+ and Chrome/Chromium installed.
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve, extname, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const root=resolve('public'),now=Date.now(),iso=new Date(now).toISOString();
const future=new Date(now+5*86400000).toISOString().slice(0,10),past=new Date(now-5*86400000).toISOString().slice(0,10);
const review=(headline,cta)=>({version:'1.0',economicEvidence:'not_verified',headline,summary:'Fixture review summary',whyOpportunity:'Fixture: a defined opportunity to review',audience:'Fixture audience',advantages:['Source-backed fact'],risks:['Fixture risk'],unknowns:['Unknown market value'],steps:['Read conditions','Compare costs'],cta,basis:'Fixture editorial review',reviewedAt:new Date(now-60000).toISOString(),expiresAt:new Date(now+3600000).toISOString()});
const live={id:'indep-smoke-fixture',title:'SMOKE: verified auction fixture',category:'Auctions',signal:'AUCTION NOTICE',value:'Precio de salida de prueba',description:'Fixture for browser test only',source:'Fixture',url:'https://example.invalid',date:iso,serverLastSeen:iso,deadlineDate:future,editorial:review('SMOKE: verified auction fixture','Consultar convocatoria y bases')};
const expired={...live,id:'indep-expired-fixture',title:'SMOKE: expired auction fixture',deadlineDate:past};
const business={...live,id:'wbproc-smoke-fixture',title:'SMOKE: business fixture',category:'Business',signal:'PROCUREMENT NOTICE',date:new Date(now-86400000).toISOString(),editorial:review('SMOKE: business fixture','Consultar términos de referencia')};
const raw={...live,id:'lever-unreviewed-fixture',title:'SMOKE: unreviewed raw listing',category:'Career',signal:'OPEN POSITION',deadlineDate:null,editorial:null};
const staleReview={...live,id:'indep-stale-review-fixture',title:'SMOKE: stale editorial listing',editorial:{...review('SMOKE: stale editorial listing','Consultar fuente'),reviewedAt:new Date(now-3600000).toISOString(),expiresAt:new Date(now-1000).toISOString()}};
const reference={version:'1.0',currency:'MXN',rows:15,sold:12,paired:12,dataset:'SMOKE reference fixture',cutoff:'2026-09',firstDecision:'2026-01-01',lastDecision:'2026-09-01',source:'Fixture only',license:'CC BY 4.0',sourceUrl:'https://www.datos.gob.mx/dataset/resultado_eventos_comerciales_indep',method:'Fixture methodology',disclaimer:'Not live offers',groups:[{type:'Bienes Muebles',subtype:'Vehículo',rows:12,sold:12,paired:12,medianBase:100,medianSale:150,medianPremiumPct:50},{type:'Bienes Inmuebles',subtype:'Terreno',rows:3,sold:0,paired:0,medianBase:null,medianSale:null,medianPremiumPct:null}]};
const connectionItem={...live,id:'life-smoke-cross-interest',title:'SMOKE: cross-interest fixture',category:'Travel',signal:'EVENT',deadlineDate:null,value:'Fixture only',editorial:{...review('SMOKE: cross-interest fixture','Consultar fuente'),interestFeatures:{desk:'travel',type:'experience',topics:['architecture','japanese-food','boutique-hotels'],scope:'national'}}};
const anticipationItem={...live,id:'life-smoke-anticipation',title:'SMOKE: upcoming event fixture',category:'Access',signal:'EVENT',deadlineDate:null,date:new Date(now-86400000).toISOString().slice(0,10),value:'Fixture only',editorial:{...review('SMOKE: upcoming event fixture','Consultar fuente'),interestFeatures:{desk:'culture',type:'experience',topics:['jazz'],scope:'local'},anticipationFeatures:{kind:'event',timezone:'UTC',sourceUrl:live.url,announcedOn:new Date(now-86400000).toISOString().slice(0,10),milestoneOn:future,evidence:'Fixture: dates announced by the organizer.'}}};
const pastAnticipationItem={...anticipationItem,id:'life-smoke-past-anticipation',title:'SMOKE: past event fixture',editorial:{...anticipationItem.editorial,headline:'SMOKE: past event fixture',anticipationFeatures:{...anticipationItem.editorial.anticipationFeatures,announcedOn:new Date(now-10*86400000).toISOString().slice(0,10),milestoneOn:past}}};
const geoFixture=(id,city,country)=>({...live,id:'life-smoke-geo-'+id,title:'SMOKE: '+id+' local fixture',category:'Access',signal:'EVENT',deadlineDate:null,value:'Fixture only',editorial:{...review('SMOKE: '+id+' local fixture','Consultar fuente'),interestFeatures:{desk:'food',type:'recommendation',topics:['restaurants'],scope:'local'},contextFeatures:{cities:[city],country,localArea:{city,label:city==='monterrey'?'Obrera':city==='cdmx'?'Roma Norte':'Centro'}}}});
const geoItems=[geoFixture('cdmx','cdmx','MX'),geoFixture('monterrey','monterrey','MX'),geoFixture('madrid','madrid','ES')];
const nearFixture=(id,lat,lon)=>{const x=geoFixture(id,'cdmx','MX');x.editorial.contextFeatures.publicVenue={kind:'public_venue',name:'Fixture public venue '+id,city:'cdmx',country:'MX',lat,lon,precisionKm:.2,sourceUrl:'https://example.invalid/venue',coordinateSourceUrl:'https://example.invalid/coordinates'};return x};
const nearbyItems=[nearFixture('near',19.43,-99.13),nearFixture('far',19.56,-99.13),geoFixture('unknown','cdmx','MX')];
let referenceDown=false,editorialDown=false,connectionFixture=false,anticipationFixture=false,geographyFixture=false,nearbyFixture=false;
let editorialAdminFixture=false;
const adminCandidate={id:'eeeeeeee-0000-4000-8000-000000000888',revision:1,state:'pending',sourceCheckedAt:iso,updatedAt:iso,item:{category:'Access',title:'SMOKE: private editorial candidate',source:'Fixture publisher',url:'https://example.invalid/editorial',description:'Fixture only'},brief:{headline:'SMOKE: private editorial candidate',summary:'Fixture candidate summary',interestFeatures:{desk:'culture',type:'experience',topics:['jazz'],scope:'local'}},evidence:'Fixture: private evidence',reason:'Fixture only'};
const editorialDashboard=()=>({generatedAt:iso,metrics:{},categories:[],sources:[],runs:[],opportunities:[],users:[],audit:[],limits:{audit:30},editorial:{limit:100,counts:{pending:adminCandidate.state==='pending'?1:0,approved:adminCandidate.state==='approved'?1:0,rejected:0,withdrawn:adminCandidate.state==='withdrawn'?1:0,liveReviews:2,needsRecheck:0},candidates:[adminCandidate]}});
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg'};
const json=(res,status,obj)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://127.0.0.1');
  if(u.pathname==='/api/feed')return json(res,200,{storage:'supabase',items:[live,business,expired,raw,staleReview,...(connectionFixture?[connectionItem]:[]),...(anticipationFixture?[anticipationItem,pastAnticipationItem]:[]),...(geographyFixture?geoItems:[]),...(nearbyFixture?nearbyItems:[])],editorialStatus:editorialDown?'unavailable':'ok',statuses:[],fetchedAt:iso,stale:false});
  if(u.pathname==='/api/auction-reference')return json(res,referenceDown?503:200,referenceDown?{error:'Fixture outage'}:reference);
  if(u.pathname==='/api/account'){
   let raw='';for await(const chunk of req)raw+=chunk;
   const body=JSON.parse(raw||'{}'),{action}=body;
   if(editorialAdminFixture){
    if(action==='admin_access')return json(res,200,{admin:true,mfaVerified:true});
    if(action==='admin_dashboard')return json(res,200,{dashboard:editorialDashboard()});
    if(action==='admin_change'){
     const {operation,payload}=body;
     if(operation==='editorial_approve'&&payload.confirm===true&&payload.sourceConfirmed===true&&payload.id===adminCandidate.id&&payload.revision===adminCandidate.revision){adminCandidate.state='approved';adminCandidate.revision++;return json(res,200,{result:{ok:true},dashboard:editorialDashboard()})}
     if(operation==='editorial_withdraw'&&payload.confirm===true&&payload.id===adminCandidate.id&&payload.revision===adminCandidate.revision){adminCandidate.state='withdrawn';adminCandidate.revision++;return json(res,200,{result:{ok:true},dashboard:editorialDashboard()})}
     return json(res,400,{error:'Fixture: invalid editorial operation'});
    }
   }
   if(action==='state')return json(res,200,{user:null,signupEnabled:false});
   if(action==='plans')return json(res,200,{plans:[{id:'free',currency:'MXN',interval_unit:'month',amount_minor:0,billing_enabled:false},{id:'member',currency:'MXN',interval_unit:'month',amount_minor:19900,billing_enabled:false}],billingEnabled:false});
   return json(res,401,{error:'Fixture: restricted access'});
  }
  if(u.pathname.startsWith('/api/'))return json(res,404,{error:'Unexpected API'});
  const file=resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
  if(!file.startsWith(root+sep))return json(res,403,{error:'Invalid path'});
  const bytes=await readFile(file);
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch(e){res.writeHead(404);res.end('not found')}
});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=15000){
 const end=Date.now()+ms;
 while(Date.now()<end){try{const result=await fn();if(result)return result}catch{}await delay(150)}
 throw Error('Timeout: '+label);
}
const profile=await mkdtemp(join(tmpdir(),'edge-smoke-'));
let chrome,ws;
try{
 await new Promise((ok,bad)=>{server.on('error',bad);server.listen(0,'127.0.0.1',ok)});
 const origin='http://127.0.0.1:'+server.address().port;
 const binary=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
 if(!binary)throw Error('Chrome/Chromium not found');
 if(typeof WebSocket!=='function')throw Error('Node 22+ required');
 chrome=spawn(binary,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-sync','--no-first-run','--no-default-browser-check','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE localhost,EXCLUDE 127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 const port=await until(async()=>{const s=await readFile(join(profile,'DevToolsActivePort'),'utf8');return s.split('\n')[0]},'browser startup');
 const target=await until(async()=>{const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();return tabs.find(x=>x.type==='page'&&x.webSocketDebuggerUrl)},'page target');
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((ok,bad)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',bad,{once:true})});
 let seq=0;const pending=new Map(),exceptions=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown'){exceptions.push(m.params?.exceptionDetails?.exception?.description||m.params?.exceptionDetails?.text||'JS error')}});
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},12000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))});
 const evalJS=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('Evaluation failed: '+expression);return r.result?.value};
 const page=async(path,ready)=>{await call('Page.navigate',{url:origin+path});await until(()=>evalJS('location.pathname==='+JSON.stringify(new URL(path,origin).pathname)+' && ('+ready+')'),'load '+path)};
 await call('Page.enable');await call('Runtime.enable');
 await page('/','document.querySelector("#app")?.textContent.includes("SMOKE: verified auction fixture")');
 assert.equal(await evalJS('document.querySelector("#app").textContent.includes("SMOKE: expired auction fixture")'),false,'expired listing hidden');
 assert.equal(await evalJS('document.querySelector("#app").textContent.includes("SMOKE: unreviewed raw listing")'),false,'unreviewed excluded from selection');
 assert.equal(await evalJS('document.querySelector("#app").textContent.includes("SMOKE: stale editorial listing")'),false,'expired editorial excluded');
 await until(()=>evalJS('!document.querySelector("[data-swipe=like]")?.disabled'),'guest swipe ready');
 await until(()=>evalJS('document.querySelector("#locationConsent").open'),'first visit location permission invitation');
 assert.equal(await evalJS('document.querySelector("#locationApply").hidden'),true,'no city before permission');
 await evalJS('document.querySelector("#locationLater").click();true');
 await until(()=>evalJS('!document.querySelector("#locationConsent").open'),'continue without location');
 // Emulate a phone and use actual touch events to swipe right.
 await call('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true});
 await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 // Verify that the card is edge-to-edge and all four tabs fit in the available viewport.
 async function assertFullScreen(width,height){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  await until(()=>evalJS('innerWidth==='+width+' && innerHeight==='+height),'viewport '+width+'x'+height);
  const g=await evalJS('(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),card=r("#swipeCard"),nav=r("#bottom"),body=r(".edge-content"),header=r(".edge-progress"),dock=r(".edge-dock");return {w:innerWidth,h:innerHeight,x:card.left,y:card.top,right:card.right,end:card.bottom,navTop:nav.top,navEnd:nav.bottom,bodyTop:body.top,headerEnd:header.bottom,bodyButtonEnd:r(".edge-detail-open").bottom,dockTop:dock.top,navCount:document.querySelector("#bottom").children.length,scroll:document.documentElement.scrollHeight}})()');
  assert.ok(Math.abs(g.x)<2&&Math.abs(g.y)<2&&Math.abs(g.right-g.w)<2,'edge-to-edge '+JSON.stringify(g));
  assert.ok(Math.abs(g.end-g.navTop)<2&&Math.abs(g.navEnd-g.h)<2&&g.scroll<=g.h+2,'full available height '+JSON.stringify(g));
  assert.equal(g.navCount,4,'four primary destinations');
  assert.ok(g.bodyTop>=g.headerEnd-2&&g.bodyButtonEnd<=g.dockTop+2,'no overlapping content/actions '+JSON.stringify(g));
 }
 await assertFullScreen(393,852);
 await assertFullScreen(320,568);
 await assertFullScreen(852,393);
 await assertFullScreen(393,852);
 // Swipe up opens a scrollable full-viewport analysis without consuming a preference.
 const up=await evalJS('(()=>{const r=document.querySelector("#swipeCard").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height*.36}})()');
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:up.x,y:up.y}]});
 await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:up.x,y:up.y-52}]});
 await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:up.x,y:up.y-117}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await until(()=>evalJS('document.querySelector("#modal").open'),'vertical detail gesture');
 assert.equal(await evalJS('document.querySelector("#edgeDetailTitle").textContent'),'SMOKE: verified auction fixture');
 for(const heading of ['¿Por qué es una oportunidad?','Ventajas respaldadas por el registro','Riesgos que debes evaluar','Lo que todavía no sabemos','Cómo actuar']){
  assert.ok(await evalJS('document.querySelector("#modal").textContent.includes('+JSON.stringify(heading)+')'),'editorial detail: '+heading);
 }
 assert.ok(await evalJS('document.querySelector("#modal .detail-actions a")?.textContent.includes("Consultar convocatoria y bases")'),'specific CTA');
 assert.ok(await evalJS('(()=>{const d=document.querySelector("#modal"),r=d.getBoundingClientRect();return Math.abs(r.top)<2&&Math.abs(r.left)<2&&Math.abs(r.width-innerWidth)<2&&Math.abs(r.height-innerHeight)<2&&d.scrollHeight>d.clientHeight})()'),'full-screen scrollable analysis');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1")||"[]").length'),0,'detail does not decide');
 assert.equal(await evalJS('!!document.querySelector("#modal a[href=\\"/auction-intelligence.html\\"]")'),true,'auction references in analysis');
 await evalJS('document.querySelector("#modal [data-close]").click();true');
 await until(()=>evalJS('!document.querySelector("#modal").open'),'back to same card');
 const tap=await evalJS('(()=>{const r=document.querySelector("#swipeCard").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height*.32}})()');
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:tap.x,y:tap.y}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await until(()=>evalJS('document.querySelector("#modal").open'),'tap opens detail');
 await evalJS('document.querySelector("#modal [data-close]").click();true');
 await until(()=>evalJS('!document.querySelector("#modal").open'),'close tapped detail');
 const rect=await evalJS('(()=>{const r=document.querySelector("#swipeCard").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height*.32}})()');
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x,y:rect.y}]});
 await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:rect.x+55,y:rect.y+1}]});
 await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:rect.x+125,y:rect.y+2}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: business fixture")'),'right swipe advances');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1"))[0].decision'),'like','like stored');
 await evalJS('document.querySelector("[data-swipe-undo]").click();true');
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: verified auction fixture")'),'undo restores previous card');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1")).length'),0);
 // Horizontal left gesture with touch, then keyboard and button alternatives.
 const left=await evalJS('(()=>{const r=document.querySelector("#swipeCard").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height*.32}})()');
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:left.x,y:left.y}]});
 await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:left.x-55,y:left.y+1}]});
 await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:left.x-125,y:left.y+2}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: business fixture")'),'left swipe advances');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1"))[0].decision'),'pass');
 await evalJS('document.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));true');
 await until(()=>evalJS('!document.querySelector("#swipeCard")'),'all cards reviewed');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1")).length'),2);
 await evalJS('document.querySelector("[data-view=interests]").click();true');
 await until(()=>evalJS('document.querySelector("#app")?.textContent.includes("SMOKE: business fixture")'),'likes collection');
 assert.equal(await evalJS('document.querySelector("#app").textContent.includes("SMOKE: verified auction fixture")'),false);
 await evalJS('document.querySelector("[data-swipe-review=pass]").click();true');
 assert.equal(await evalJS('document.querySelector("#app").textContent.includes("SMOKE: verified auction fixture")'),true,'passes collection');
 await evalJS('document.querySelector("[data-swipe-remove]").click();true');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1")).length'),1,'remove decision');
 await call('Emulation.clearDeviceMetricsOverride');await call('Emulation.setTouchEmulationEnabled',{enabled:false});
 await page('/','document.querySelector("#swipeCard")?.textContent.includes("SMOKE: verified auction fixture")');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1")).length'),1,'reload retains guest choices');
 await evalJS('document.querySelector(".edge-context-button").click();true');
 await until(()=>evalJS('!!document.querySelector("#contextform")'),'context preferences accessible');
 await until(()=>evalJS('!document.querySelector("#contextform button[type=submit]").disabled'),'context account state ready');
 await evalJS('document.querySelector("#contextCity").value="cdmx";document.querySelector("#contextMode").value="weekend";document.querySelector("#contextBudget").value="500";document.querySelector("#contextTime").checked=false;document.querySelector("#contextform").requestSubmit();true');
 await until(()=>evalJS('document.querySelector(".edge-context-button")?.textContent.includes("Fin de semana")'),'context applied to Discover');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.context.v1")).city'),'cdmx','guest city stored');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.context.v1")).budget'),'500','guest activity budget stored');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1")).length'),1,'context preserves swipes');
 await page('/?view=context','!!document.querySelector("#contextCity")');
 await until(()=>evalJS('document.querySelector("#contextCity").value==="cdmx"'),'context restored on reload');
 await until(()=>evalJS('!document.querySelector("[data-context-reset]").disabled'),'context controls reenabled after hydration');
 await evalJS('document.querySelector("[data-context-reset]").click();true');
 await until(()=>evalJS('document.querySelector(".edge-context-button")?.textContent.includes("Para mí")'),'context reset');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.context.v1")).city'),'any','reset city');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.swipes.v1")).length'),1,'reset preserves swipes');

 await evalJS('document.querySelector("[data-view=discover]").click();true');
 assert.equal(await evalJS('!!document.querySelector(\'a[href="/auction-intelligence.html"]\')'),true,'reference link');
 assert.ok(await evalJS('document.querySelector("#app").textContent.includes("SMOKE: unreviewed raw listing")'),'unreviewed remains available in general discovery');
 editorialDown=true;
 await page('/','document.querySelector("#app")?.textContent.includes("Selección no disponible")');
 await until(()=>evalJS('!document.querySelector("#swipeCard") && document.querySelector("#app").textContent.includes("No podemos confirmar")'),'curation fails closed');
 editorialDown=false;
 await page('/auction-intelligence.html','document.querySelector("#status")?.textContent.includes("Referencia histórica verificada")');
 assert.equal(await evalJS('document.querySelectorAll("#rows tr").length'),2);
 assert.equal(await evalJS('document.querySelectorAll("#chart .chart-row").length'),1);
 await evalJS('document.querySelector("#type").value="Bienes Inmuebles";document.querySelector("#type").dispatchEvent(new Event("change"));true');
 assert.equal(await evalJS('document.querySelectorAll("#rows tr").length'),1);
 assert.equal(await evalJS('document.querySelector("#rows").textContent.includes("Terreno")'),true);
 referenceDown=true;await evalJS('document.querySelector("#refresh").click();true');
 await until(()=>evalJS('document.querySelector("#status").textContent.includes("No se muestran cifras de ejemplo")'),'reference failure');
 assert.equal(await evalJS('document.querySelector("#content").classList.contains("hidden")'),true);
 // Serendipity: controlled fixture flags add a source-reviewed cross-topic discovery.
 await evalJS('localStorage.setItem("edge.swipes.v1",JSON.stringify([{id:"fixture-food-like",category:"Access",decision:"like",at:new Date().toISOString(),features:{desk:"food",topics:["japanese-food"],type:"experience"}},{id:"fixture-design-like",category:"Shopping",decision:"like",at:new Date().toISOString(),features:{desk:"home",topics:["architecture"],type:"experience"}}]));true');
 connectionFixture=true;
 await page('/?view=interests','document.querySelector("[data-connections-toggle]")?.textContent.includes("Conecta mis gustos")');
 await until(()=>evalJS('document.querySelector("[data-connections-toggle]")?.textContent.includes("· 1")'),'cross-interest count');
 await evalJS('document.querySelector("[data-connections-toggle]").click();true');
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: cross-interest fixture")'),'cross-interest feed');
 assert.equal(await evalJS('document.querySelector(".edge-context")?.textContent.includes("Gastronomía japonesa")'),true,'specific match explanation');
 assert.equal(await evalJS('document.querySelector(".edge-context")?.textContent.includes("Arquitectura")'),true,'second independent topic');
 await evalJS('document.querySelector(".edge-detail-open").click();true');
 await until(()=>evalJS('document.querySelector("#modal").open'),'cross-interest detail');
 assert.ok(await evalJS('document.querySelector("#modal").textContent.includes("Por qué conecta contigo")'),'cross-interest reasoning in detail');
 await evalJS('document.querySelector("#modal [data-close]").click();true');
 await until(()=>evalJS('!document.querySelector("#modal").open'),'close connection detail');
 await evalJS('document.querySelector("[data-swipe=like]").click();true');
 await until(()=>evalJS('document.querySelector("#app").textContent.includes("Aún no hay nuevas conexiones.")'),'no fabricated recommendations after consumption');
 await evalJS('document.querySelector(".edge-empty [data-connections-toggle]").click();true');
 await until(()=>evalJS('!!document.querySelector("#swipeCard")'),'return to general discovery');
 connectionFixture=false;
 await evalJS('localStorage.removeItem("edge.swipes.v1");true');
 // Anticipation: only reviewed and source-dated future milestones enter the upcoming feed.
 anticipationFixture=true;
 await page('/','!!document.querySelector("[data-anticipation-toggle]")');
 await until(()=>evalJS('document.querySelector("[data-anticipation-toggle]").textContent.includes("· 1")'),'anticipation count excludes past event');
 await until(()=>evalJS('!document.querySelector("[data-swipe=like]").disabled'),'anticipation account ready');
 await evalJS('document.querySelector(".edge-menu summary").click();document.querySelector("[data-anticipation-toggle]").click();true');
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: upcoming event fixture")'),'upcoming feed selection');
 assert.equal(await evalJS('document.querySelector(".edge-context")?.textContent.includes("Evento anunciado")'),true,'real date signal');
 await evalJS('document.querySelector(".edge-detail-open").click();true');
 await until(()=>evalJS('document.querySelector("#modal").open'),'anticipation detail');
 assert.ok(await evalJS('document.querySelector("#modal").textContent.includes("Anticipación: Evento anunciado")'),'source timing explained');
 assert.ok(await evalJS('document.querySelector("#modal").textContent.includes("Fecha del evento o lanzamiento")'),'milestone displayed separately');
 await evalJS('document.querySelector("#modal [data-close]").click();true');
 await until(()=>evalJS('!document.querySelector("#modal").open'),'close timing detail');
 await evalJS('document.querySelector("[data-swipe=like]").click();true');
 await until(()=>evalJS('document.querySelector("#app").textContent.includes("Aún no hay próximos descubrimientos.")'),'anticipation queue exhausted without stale or invented offers');
 await evalJS('document.querySelector(".edge-empty [data-anticipation-toggle]").click();true');
 await until(()=>evalJS('!!document.querySelector("#swipeCard")'),'return to full discovery');
 anticipationFixture=false;
 await evalJS('localStorage.removeItem("edge.swipes.v1");true');
 // Native permission path: emulate denied and granted permissions without accessing real device data.
 await page('/?view=context','!!document.querySelector("[data-location-open]")');
 await until(()=>evalJS('!document.querySelector("#contextform [data-location-open]").disabled'),'location controls ready');
 await call('Browser.setPermission',{permission:{name:'geolocation'},setting:'denied',origin});
 await evalJS('document.querySelector("#contextform [data-location-open]").click();true');
 await until(()=>evalJS('document.querySelector("#locationConsent").open'),'open location request');
 await evalJS('document.querySelector("#locationAllow").click();true');
 await until(()=>evalJS('document.querySelector("#locationStatus").textContent.includes("No se concedió el permiso")'),'native permission denied');
 assert.equal(await evalJS('document.querySelector("#locationApply").hidden'),true,'no city guessed after denial');
 await call('Browser.setPermission',{permission:{name:'geolocation'},setting:'granted',origin});
 await call('Emulation.setGeolocationOverride',{latitude:19.43,longitude:-99.13,accuracy:80});
 await evalJS('document.querySelector("#locationAllow").click();true');
 await until(()=>evalJS('!document.querySelector("#locationApply").hidden && document.querySelector("#locationApply").textContent.includes("Ciudad de México")'),'granted position resolves locally');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.context.v1")).city'),'any','do not save unconfirmed city');
 await evalJS('document.querySelector("#locationApply").click();true');
 await until(()=>evalJS('!document.querySelector("#locationConsent").open && JSON.parse(localStorage.getItem("edge.context.v1")).city==="cdmx"'),'confirmed city applied');
 assert.deepEqual(await evalJS('Object.keys(JSON.parse(localStorage.getItem("edge.context.v1"))).sort()'),['budget','city','geoScope','mode','useTime'],'store only context, no coordinates');
 // Explicit Nearby consent keeps only coarse location in transient memory.
 nearbyFixture=true;
 await page('/?view=context','!!document.querySelector("#contextform [data-nearby-open]")');
 await until(()=>evalJS('!document.querySelector("#contextform [data-nearby-open]").disabled'),'nearby controls ready');
 await evalJS('document.querySelector("#contextform [data-nearby-open]").click();true');
 await until(()=>evalJS('document.querySelector("#locationConsent").open && document.querySelector("#locationDescription").textContent.includes("30 minutos")'),'nearby purpose disclosed');
 await evalJS('document.querySelector("#locationAllow").click();true');
 await until(()=>evalJS('!document.querySelector("#locationApply").hidden && document.querySelector("#locationApply").textContent.includes("Explorar cerca de mí")'),'nearby consent available');
 await evalJS('document.querySelector("#locationApply").click();true');
 await until(()=>evalJS('!!document.querySelector("#nearbyRadius") && document.querySelector("#swipeCard")?.textContent.includes("SMOKE: near local fixture")'),'default 10km excludes distant venues');
 await evalJS('document.querySelector("#nearbyRadius").value="5";document.querySelector("#nearbyRadius").dispatchEvent(new Event("change",{bubbles:true}));true');
 assert.equal(await evalJS('document.querySelector("#nearbyRadius").value'),'5','radius selected');
 assert.equal(await evalJS('document.querySelector(".edge-context")?.textContent.includes("km en línea recta")'),true,'distance explained');
 assert.deepEqual(await evalJS('Object.keys(JSON.parse(localStorage.getItem("edge.context.v1"))).sort()'),['budget','city','geoScope','mode','useTime'],'nearby coordinates not persisted');
 await evalJS('document.querySelector("[data-swipe=like]").click();true');
 await until(()=>evalJS('document.querySelector("#app").textContent.includes("Sin nuevos descubrimientos en este radio.")'),'no invented or unlocated fallback');
 await evalJS('document.querySelector("#nearbyRadius").value="25";document.querySelector("#nearbyRadius").dispatchEvent(new Event("change",{bubbles:true}));true');
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: far local fixture")'),'expand radius reveals farther public venue');
 await page('/','!!document.querySelector(".edge-context-button") && !document.querySelector("#nearbyRadius")');
 assert.equal(await evalJS('nearbySession===null'),true,'reload discards nearby session');
 nearbyFixture=false;
 await call('Browser.resetPermissions');
 // User-relative location: verified city match, no unrelated venue in local scope.
 geographyFixture=true;
 await page('/?view=context','!!document.querySelector("#contextGeoScope")');
 await until(()=>evalJS('!document.querySelector("#contextform button[type=submit]").disabled'),'geographic controls ready');
 await evalJS('document.querySelector("#contextCity").value="monterrey";document.querySelector("#contextGeoScope").value="city";document.querySelector("#contextform").requestSubmit();true');
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: monterrey local fixture")'),'Monterrey-only discovery');
 assert.equal(await evalJS('JSON.parse(localStorage.getItem("edge.context.v1")).geoScope'),'city','scope persisted');
 await page('/?view=zones','!!document.querySelector("[data-local-area=obrera]")');
 await until(()=>evalJS('!document.querySelector("[data-local-area=obrera]")?.disabled'),'zone control ready');
 assert.equal(await evalJS('!!document.querySelector("[data-local-area=\\"roma norte\\"]")'),false,'another city zone excluded');
 await evalJS('document.querySelector("[data-local-area=obrera]").click();true');
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: monterrey local fixture") && document.querySelector("[aria-label=\\"Cambiar zona\\"]")?.textContent.includes("Obrera")'),'neighborhood filter and label');
 await page('/','document.querySelector("#swipeCard")?.textContent.includes("SMOKE: monterrey local fixture")');

 await evalJS('document.querySelector("[data-swipe=like]").click();true');
 await until(()=>evalJS('document.querySelector("#app").textContent.includes("Sin nuevos descubrimientos en esta ubicación.")'),'no substitution from other cities');
 await evalJS('document.querySelector(".edge-context-button").click();true');
 await until(()=>evalJS('!!document.querySelector("#contextGeoScope")'),'change geographic context');
 await evalJS('document.querySelector("#contextCity").value="madrid";document.querySelector("#contextform").requestSubmit();true');
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: madrid local fixture")'),'locality relative to chosen city');
 await evalJS('document.querySelector(".edge-context-button").click();true');
 await until(()=>evalJS('!document.querySelector("[data-context-reset]")?.disabled'),'context reset ready');
 await evalJS('document.querySelector("[data-context-reset]").click();true');
 await until(()=>evalJS('document.querySelector(".edge-context-button")?.textContent.includes("Para mí")'),'geographic context reset');
 geographyFixture=false;
 await evalJS('localStorage.removeItem("edge.swipes.v1");true');
 // Explicit combinations do not depend on learned preferences; both tags must be on one card.
 connectionFixture=true;
 await page('/?view=mixes','!!document.querySelector("[data-mix-key]")');
 await until(()=>evalJS('!!document.querySelector("[data-mix-key=\\"architecture+japanese-food\\"]:not(:disabled)")'),'reviewed cross-topic pair available');
 assert.equal(await evalJS('!!document.querySelector("[data-mix-key=\\"architecture+architecture\\"]")'),false,'same topic never a pair');
 await evalJS('document.querySelector("[data-mix-key=\\"architecture+japanese-food\\"]").click();true');
 await until(()=>evalJS('document.querySelector("#swipeCard")?.textContent.includes("SMOKE: cross-interest fixture")'),'exact pair selected');
 assert.ok(await evalJS('document.querySelector(".edge-context").textContent.includes("Combinación:")'),'combination reason');
 await evalJS('document.querySelector("[data-swipe=like]").click();true');
 await until(()=>evalJS('document.querySelector("#app").textContent.includes("Sin nuevos descubrimientos en esta combinación.")'),'shared swipe prevents repeat');
 await evalJS('document.querySelector(".edge-empty [data-view=mixes]").click();true');
 await until(()=>evalJS('!!document.querySelector("[data-mix-key=\\"architecture+japanese-food\\"]:disabled")'),'consumed pair disabled');
 connectionFixture=false;
 await evalJS('localStorage.removeItem("edge.swipes.v1");true');
 await page('/account.html','document.querySelector("#message")?.textContent.includes("Inicia sesión")');
 assert.equal(await evalJS('document.querySelector("#signupTab").disabled'),true);
 await page('/membership.html','document.querySelector("#message")?.textContent.includes("plan gratuito")');
 assert.equal(await evalJS('document.querySelector("#memberAction a")?.getAttribute("href")'),'/account.html');
 await page('/admin.html','!document.querySelector("#gate")?.classList.contains("hidden") && document.querySelector("#message")?.textContent.includes("restricted")');
 assert.equal(await evalJS('document.querySelector("#app").classList.contains("hidden")'),true);
 assert.equal(await evalJS('document.querySelector("#nav").classList.contains("hidden")'),true);
 // Authenticated admin fixture: real UI, mocked data/actions only, no credentials.
 editorialAdminFixture=true;
 await page('/admin.html','!document.querySelector("#nav").classList.contains("hidden")');
 await evalJS('Array.from(document.querySelectorAll("#nav button")).find(b=>b.textContent==="Editorial Engine").click();true');
 await until(()=>evalJS('document.querySelector("#app").textContent.includes("SMOKE: private editorial candidate")'),'editorial panel shows pending candidate');
 assert.ok(await evalJS('!!document.querySelector("#editorialJson")'),'candidate import available');
 await evalJS('Array.from(document.querySelectorAll("#app button")).find(b=>b.textContent==="Aprobar y publicar").click();true');
 await until(()=>evalJS('document.querySelector("#confirmDialog").open'),'editorial confirmation opened');
 await evalJS('document.querySelector("#reason").value="Fixture approval";document.querySelector("#confirmCheck").checked=true;document.querySelector("#confirmForm").requestSubmit();true');
 assert.equal(await evalJS('document.querySelector("#confirmDialog").open'),true,'requires independent source verification');
 assert.ok(await evalJS('document.querySelector("#confirmMessage").textContent.includes("fuente original")'),'source confirmation prompt');
 await evalJS('document.querySelector("#sourceVerified").checked=true;document.querySelector("#confirmForm").requestSubmit();true');
 await until(()=>evalJS('!document.querySelector("#confirmDialog").open && document.querySelector("#app").textContent.includes("Retirar del feed")'),'editorial approval reflected');
 assert.equal(adminCandidate.state,'approved');
 await evalJS('Array.from(document.querySelectorAll("#app button")).find(b=>b.textContent==="Retirar del feed").click();true');
 await evalJS('document.querySelector("#reason").value="Fixture withdrawal";document.querySelector("#confirmCheck").checked=true;document.querySelector("#confirmForm").requestSubmit();true');
 await until(()=>evalJS('!document.querySelector("#confirmDialog").open && document.querySelector("#app").textContent.includes("Retirada")'),'editorial withdrawal reflected');
 assert.equal(adminCandidate.state,'withdrawn');
 assert.deepEqual(exceptions,[],'Uncaught browser exceptions');
 console.log('EDGE 2.0 smoke passed: three mobile/landscape viewport sizes, four-tab navigation, vertical/tap full-screen details, horizontal swipe, undo, keyboard, review/reload, Discover, Auction Intelligence and account access guards.');
}finally{
 if(ws)ws.close();if(chrome)chrome.kill('SIGTERM');server.close();await delay(250);await rm(profile,{recursive:true,force:true,maxRetries:3});
}
