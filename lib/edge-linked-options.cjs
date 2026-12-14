'use strict';
const Linked=(function linkedFactory(){
 const DAY=86400000;
 const groups={tickets:"Entradas y preventas",extras:"Experiencias adicionales",stay:"Alojamiento",transport:"Movilidad",food:"Comida y bebida",streaming:"Dónde verlo",products:"Productos y accesorios",activities:"Otros planes"};
 const audience=new Set(["all","visitor","local"]);
 const clean=(s,max=300)=>typeof s==="string"?s.trim().slice(0,max):"";
 const https=s=>typeof s==="string"&&/^https:\/\/[a-z0-9.-]+(?:[/?#]|$)/i.test(s)&&!s.includes("\\")&&!/\s/.test(s);
 function instant(s){if(typeof s!=="string"||!/(Z|[+-]\d{2}:\d{2})$/.test(s))return null;const n=Date.parse(s);return Number.isFinite(n)?n:null}
 function normalize(s){if(!https(s))return null;const m=s.match(/^https:\/\/(?:www\.)?ticketmaster\.com\.mx\/[^?#]*\/event\/([a-z0-9]+)(?:[/?#]|$)/i);if(m)return "tm:"+m[1].toUpperCase();return s.replace(/#.*$/,"").replace(/\/$/,"")}
 function sanitize(o,now){
  if(!o||o.reviewStatus!=="approved"||!Object.hasOwn(groups,o.group)||!audience.has(o.audience)||!https(o.rootUrl)||!https(o.url)||!https(o.evidenceUrl))return null;
  const checked=instant(o.checkedAt),expires=instant(o.expiresAt);
  if(checked===null||expires===null||checked>now||expires<=now||expires>checked+DAY||expires<=checked)return null;
  const title=clean(o.title),description=clean(o.description,800),provider=clean(o.provider,100),conditions=clean(o.conditions,600),id=clean(o.id,160),city=clean(o.city,80);
  if(!id||!title||!description||!provider||!conditions||!city)return null;
  const opensAt=instant(o.opensAt),closesAt=instant(o.closesAt);
  if((o.opensAt!=null&&opensAt===null)||(o.closesAt!=null&&closesAt===null)||(opensAt!==null&&closesAt!==null&&closesAt<opensAt)||(closesAt!==null&&now>=closesAt))return null;
  const iso=s=>{if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const d=Date.parse(s+"T00:00:00Z");return Number.isFinite(d)&&new Date(d).toISOString().slice(0,10)===s?s:null};
  const serviceStartsOn=iso(o.serviceStartsOn),serviceEndsOn=iso(o.serviceEndsOn);
  if((o.serviceStartsOn!=null||o.serviceEndsOn!=null)&&(!serviceStartsOn||!serviceEndsOn||serviceStartsOn>serviceEndsOn))return null;
  let price=null;
  if(o.price!=null){const p=o.price;if(!p||!Number.isFinite(p.amount)||p.amount<0||!(/^[A-Z]{3}$/.test(p.currency||""))||!["entry","meal","night","activity","item","trip"].includes(p.basis)||!["fixed","from"].includes(p.kind)||p.status!=="published")return null;price={amount:p.amount,currency:p.currency,basis:p.basis,kind:p.kind,status:"published"}}
  return {id,group:o.group,audience:o.audience,city,title,description,provider,url:o.url,evidenceUrl:o.evidenceUrl,conditions,price,serviceStartsOn,serviceEndsOn,availability:"not_verified",checkedAt:new Date(checked).toISOString(),expiresAt:new Date(expires).toISOString(),opensAt:opensAt!==null?new Date(opensAt).toISOString():null,closesAt:closesAt!==null?new Date(closesAt).toISOString():null,status:opensAt!==null&&now<opensAt?"upcoming":"published",rootKey:normalize(o.rootUrl)};
 }
 function apply(snapshot,raw,now=Date.now()){
  let records=[];try{let j=JSON.parse(raw||"[]");if(Array.isArray(j))records=j.slice(0,1000)}catch{}
  let by=new Map();for(const row of records){let v=sanitize(row,now);if(!v)continue;let a=by.get(v.rootKey)||[];if(a.length>=32||a.some(x=>x.id===v.id))continue;a.push(v);by.set(v.rootKey,a)}
  return {...snapshot,items:(snapshot.items||[]).map(x=>({...x,linkedOptions:x.editorial?(by.get(normalize(x.url))||[]).filter(o=>(x.editorial.contextFeatures?.cities||[]).includes(o.city)).map(({rootKey,...v})=>v):[]}))};
 }
 return {groups,normalize,sanitize,apply};
})();
module.exports=Linked;
