'use strict';
const EdgeLife=(function lifeFactory(){
 const DAY=86400000;
 function validDate(s){if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const d=Date.parse(s+"T00:00:00Z");return Number.isFinite(d)&&new Date(d).toISOString().slice(0,10)===s?d:null}
 function day(now,tz){try{let p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:tz||"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now).map(x=>[x.type,x.value]));return validDate(p.year+"-"+p.month+"-"+p.day)}catch{return null}}
 function activeDecisions(rows,now=Date.now()){return (Array.isArray(rows)?rows:[]).filter(d=>d.decision==="like"||(d.decision==="pass"&&Number.isFinite(Date.parse(d.at))&&now-Date.parse(d.at)<DAY&&Date.parse(d.at)<=now))}
 function lifecycle(x,now=Date.now()){
  const b=x?.editorial||{},a=b.anticipationFeatures||{},c=b.contextFeatures||{},today=day(now,a.timezone||"America/Mexico_City"),start=validDate(c.startsOn)??validDate(a.milestoneOn),end=validDate(c.endsOn)??start,opening=validDate(a.opensOn),closing=validDate(a.closesOn);
  if(today===null)return {key:"evergreen",label:"Descubre",horizon:"atemporal"};
  const bucket=d=>d<=0?"ahora":d<=3?"pronto":d<=7?"semana":d<=90?"medio":"largo";
  if(end!==null&&end<today)return {key:"past",label:"Fecha anunciada pasada",horizon:"pasado"};
  if(opening!==null&&opening>today&&(closing===null||closing>=opening)&&(end===null||end>=opening)&&["presale","registration","application"].includes(a.accessKind)){const d=(opening-today)/DAY;if(d<=7)return {key:"before_access",label:a.accessKind==="presale"?"Próxima preventa":"Próximo acceso",horizon:bucket(d),days:d}}
  if(opening!==null&&closing!==null&&opening<=today&&closing>=today&&["presale","registration","application"].includes(a.accessKind))return {key:"access",label:a.accessKind==="presale"?"Periodo de preventa anunciado":"Inscripción o acceso anunciado",horizon:"ahora"};
  if(start!==null&&end!==null&&start<=today&&end>=today)return {key:"today",label:"Fecha anunciada para hoy",horizon:"ahora"};
  if(start!==null){const d=(start-today)/DAY;return {key:"upcoming",label:d<=3?"En los próximos días":d<=7?"Esta semana":d<=90?"Próximamente":"En el horizonte",horizon:bucket(d),days:d}}
  const deadline=validDate(x?.deadlineDate);if(deadline!==null&&deadline>=today){let d=(deadline-today)/DAY;return {key:"deadline",label:"Plazo anunciado",horizon:bucket(d),days:d}}
  return {key:"evergreen",label:"Descubrimiento",horizon:"atemporal"};
 }
 function rankMix(queue,{now=Date.now(),currentId=null,skipped=[],previous=[]}={}){
  const skip=new Set(skipped),seen=new Set(),rows=[];for(const x of queue||[]){if(!x?.id||seen.has(x.id)||skip.has(x.id)||lifecycle(x,now).key==="past")continue;seen.add(x.id);rows.push(x)}
  const result=[],recent=previous.slice(-2),desk=x=>x?.editorial?.interestFeatures?.desk||x?.category||"unknown";
  const add=x=>{result.push(x);recent.push(x);if(recent.length>2)recent.shift()};
  const pinned=rows.findIndex(x=>x.id===currentId);if(pinned>=0)add(rows.splice(pinned,1)[0]);
  while(rows.length){let idx=0,best=-Infinity;for(let i=0;i<Math.min(rows.length,8);i++){const x=rows[i],h=lifecycle(x,now).horizon;const score=1-i*.11+(h==="ahora"?.18:0)-recent.filter(y=>desk(y)===desk(x)).length*.65-recent.filter(y=>lifecycle(y,now).horizon===h).length*.21;if(score>best){best=score;idx=i}}add(rows.splice(idx,1)[0])}return result;
 }
 function clean(s){if(typeof s!=="string"||!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#]|$)/i.test(s))return null;if(typeof URL==="undefined")return s;try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null}catch{return null}}
 function sourceImage(x){const u=clean(x?.image),source=clean(x?.imageSourceUrl),licenseUrl=clean(x?.imageLicenseUrl);return u&&source&&licenseUrl&&typeof x?.imageAttribution==="string"&&x.imageAttribution.trim()&&typeof x.imageCaption==="string"&&x.imageCaption.trim()&&typeof x.imageLicense==="string"&&x.imageLicense.trim()&&["provider","artist_archive","venue_archive","event_archive","product"].includes(x.imageKind)&&x.imageRights==="authorized"?{url:u,attribution:x.imageAttribution,kind:x.imageKind,caption:x.imageCaption,source,license:x.imageLicense,licenseUrl}:null}
 function photoReady(rows){return (Array.isArray(rows)?rows:[]).filter(x=>sourceImage(x))}
 function related(root,rows,{now=Date.now(),city="any"}={}){
  const b=root?.editorial||{},c=b.contextFeatures||{},a=b.anticipationFeatures||{},f=b.interestFeatures||{};
  const start=validDate(c.startsOn)??validDate(a.milestoneOn),end=validDate(c.endsOn)??start,cities=new Set(c.cities||[]);
  if(!cities.size||start===null||end===null||!["culture","sports","travel","community","family","nature","learning","hobbies"].includes(f.desk))return [];
  const out=[];for(const x of rows||[]){const k=x?.editorial,g=k?.contextFeatures||{},ff=k?.interestFeatures||{};if(!k||x.id===root.id||x.url===root.url||!clean(x.url)||!["food","travel","mobility","culture","shopping","nature","sports","hobbies","family","community"].includes(ff.desk)||!(g.cities||[]).some(t=>cities.has(t))||(c.country&&g.country&&c.country!==g.country)||lifecycle(x,now).key==="past")continue;
   const s=validDate(g.startsOn)??validDate(k.anticipationFeatures?.milestoneOn),e=validDate(g.endsOn)??s,dated=s!==null&&e!==null&&s<=end+DAY&&e>=start-DAY,evergreen=s===null&&ff.type==="recommendation";if(!dated)continue;
   out.push({item:x,reason:"Coincide en ciudad y fechas próximas",rank:2,travel:city!=="any"&&!cities.has(city)&&ff.desk==="travel"});
  }
  out.sort((a,b)=>Number(b.travel)-Number(a.travel)||b.rank-a.rank);const desks=new Map();return out.filter(r=>{const d=r.item.editorial.interestFeatures.desk,n=desks.get(d)||0;desks.set(d,n+1);return n<2}).slice(0,6);
 }
 function planning(root,{city="any",now=Date.now()}={}){
  const b=root?.editorial||{},f=b.interestFeatures||{},c=b.contextFeatures||{},a=b.anticipationFeatures||{},p=lifecycle(root,now),out=[];
  const add=(label,steps)=>out.push({label,steps,status:"research_needed"});
  const event=["event","presale"].includes(a.kind)||["culture","sports","community","family"].includes(f.desk)&&f.type==="experience"&&!!c.startsOn;
  if(!event||p.key==="past")return out;
  if(["before_access","access","upcoming"].includes(p.key))add("Entradas y acceso",["Comprobar preventa, venta general, requisitos, precio final e inventario"]);
  if(city!=="any"&&Array.isArray(c.cities)&&c.cities.length&&!c.cities.includes(city)){add("Alojamiento",["Comparar hoteles y apartamentos en las fechas del evento"]);add("Viaje y transporte",["Consultar rutas desde tu ciudad, fechas y coste total"])}
  if(p.key==="today"||["pronto","semana"].includes(p.horizon)){add("Cómo disfrutar el momento",["Restaurantes y comida a domicilio","Pizza, alitas, hamburguesas y alternativas si encajan con el plan"]);add("Movilidad",["Comprobar transporte, accesos y horarios"])}
  if(f.desk==="sports"&&(p.key==="today"||p.horizon==="pronto"))add("Ver el partido",["Consultar transmisión oficial y establecimientos que confirmen el evento"]);
  return out;
 }
 function options(root,{city="any",now=Date.now()}={}){
  const seen=new Set(),out=[];
  for(const x of Array.isArray(root?.linkedOptions)?root.linkedOptions:[]){
   if(!x?.id||seen.has(x.id)||!clean(x.url)||!clean(x.evidenceUrl)||!(Date.parse(x.expiresAt)>now)||Date.parse(x.checkedAt)>now||(x.closesAt&&Date.parse(x.closesAt)<=now))continue;
   if(x.audience==="visitor"&&(city==="any"||city===x.city)||x.audience==="local"&&city!==x.city)continue;
   const b=root?.editorial||{},c=b.contextFeatures||{},a=b.anticipationFeatures||{},s=validDate(c.startsOn)??validDate(a.milestoneOn),e=validDate(c.endsOn)??s;
   if(s!==null&&e!==null&&["stay","transport","food","activities"].includes(x.group)){
    const os=validDate(x.serviceStartsOn),oe=validDate(x.serviceEndsOn);
    if(os===null||oe===null||oe<os||oe<s-DAY||os>e+DAY)continue;
   }
   seen.add(x.id);out.push({...x,status:x.opensAt&&Date.parse(x.opensAt)>now?"upcoming":"published"});
  }
  return out;
 }
 return {validDate,activeDecisions,lifecycle,rankMix,sourceImage,related,planning,options,photoReady};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=EdgeLife;
