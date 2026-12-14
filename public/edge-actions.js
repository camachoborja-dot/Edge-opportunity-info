'use strict';
const EdgeActions=(function actionsFactory(){
 const cities={cdmx:"Ciudad de México",puebla:"Puebla",guadalajara:"Guadalajara",monterrey:"Monterrey",merida:"Mérida",queretaro:"Querétaro",tijuana:"Tijuana",cancun:"Cancún",leon:"León",morelia:"Morelia",madrid:"Madrid",barcelona:"Barcelona","san-francisco":"San Francisco"};
 const paths={ticket:'<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M15 7v3m0 4v3M3 11h2m-2 2h2"/>',bed:'<path d="M3 18V5m18 13v-6a3 3 0 0 0-3-3H8v9M3 15h18M5 10h3M3 18v2m18-2v2"/>',plane:'<path d="M22 2 9 15l-5-1-2 2 5 2 2 4 2-2-1-5L22 2ZM8 12 2 8l2-2 8 2m0 8 4 6 2-2-2-8"/>',compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5L16 8Z"/>',map:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',food:'<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18m13-18c-3 2-4 5-4 9h4m0-9v18"/>',globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-4 4-4 14 0 18m0-18c4 4 4 14 0 18"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',shop:'<path d="M4 8h16l1 13H3L4 8Zm4 0V6a4 4 0 0 1 8 0v2"/>',learn:'<path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v6l6 3 6-3v-6"/>',play:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3V9Z"/>',home:'<path d="m3 11 9-8 9 8M5 10v11h14V10m-9 11v-7h4v7"/>'};
 const icon=k=>'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[k]||paths.globe)+'</svg>';
 const valid=s=>typeof s==="string"&&/^https:\/\/[a-z0-9.-]+(?:[/?#]|$)/i.test(s)&&!/[\\\s]/.test(s);
 const iso=s=>{if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const d=new Date(s+"T00:00:00Z");return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s?s:null};
 const shift=(s,n)=>{if(!iso(s))return null;const d=new Date(s+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 const enc=encodeURIComponent;
 const maps=q=>"https://www.google.com/maps/search/?api=1&query="+enc(q);
 const dates=(start,end)=>start?(start===end||!end?start:start+" – "+end):"Elige tus fechas";
 const localDate=(now,tz)=>{try{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:tz||"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(now)).map(v=>[v.type,v.value]));return iso(p.year+"-"+p.month+"-"+p.day)}catch{return null}};
 const search=q=>"https://www.google.com/search?q="+enc(q);
 function windowForItem(x,{now=Date.now()}={}){
  const b=x?.editorial||{},c=b.contextFeatures||{},a=b.anticipationFeatures||{};
  const start=iso(c.startsOn)||iso(a.milestoneOn)||iso(x?.startsOn),end=iso(c.endsOn)||iso(x?.endsOn)||start,today=localDate(now,a.timezone||c.timezone);
  if(!start||!end||end<start||!today||end<today)return null;
  // A one-day event gets a suggested trip window, not a claim about the user's itinerary.
  const from=start===end?(shift(start,-1)<today?today:shift(start,-1)):(start<today?today:start),to=start===end?shift(end,1):end;
  return {start,end,from,to,stay:start===end?{checkin:from,checkout:shift(end,1)}:null,today};
 }
 function plansForItem(x,rows,{now=Date.now()}={}){
  const w=windowForItem(x,{now});if(!w)return [];
  const b=x?.editorial||{},citiesOf=y=>y?.editorial?.contextFeatures?.cities||[y?.city].filter(Boolean),places=citiesOf(x);
  if(!places.length)return [];
  const kinds=new Set(["culture","sports","family","community","nature","food","hobbies","learning","travel","wellbeing"]);
  const seen=new Set(),out=[];
  for(const y of Array.isArray(rows)?rows:[]){
   if(!y||!y.editorial||y.id===x.id||y.url===x.url||!valid(y.url)||!kinds.has(y.editorial?.interestFeatures?.desk)||!citiesOf(y).some(k=>places.includes(k)))continue;
   const c=y.editorial.contextFeatures||{},a=y.editorial.anticipationFeatures||{},s=iso(c.startsOn)||iso(a.milestoneOn),e=iso(c.endsOn)||s;
   if(!s||!e||e<s||e<w.from||s>w.to||e<w.today)continue;
   if(seen.has(y.url))continue;seen.add(y.url);out.push({item:y,start:s,end:e});
  }
  return out.sort((a,b)=>a.start.localeCompare(b.start)).slice(0,12);
 }
 function forItem(x,{city="any",now=Date.now()}={}){
  const b=x?.editorial||{},f=b.interestFeatures||{},c=b.contextFeatures||{},a=b.anticipationFeatures||{},desk=f.desk||x?.desk;
  const destination=(c.cities||[x?.city]).find(k=>cities[k]),name=cities[destination],origin=cities[city],visitor=!!(name&&origin&&city!==destination);
  const window=windowForItem(x,{now}),start=window?.start||null,end=window?.end||null;
  const event=["event","presale"].includes(a.kind)||["culture","sports","family","community","hobbies","learning"].includes(desk)&&f.type==="experience"||x?.event===true;
  const u=valid(x?.url)?x.url:null,actions=[];
  const push=(key,label,provider,url,hint="",extra={})=>{if(valid(url)||extra.internal)actions.push({key,label,provider,url,hint,...extra})};
  const tm=u&&/^https:\/\/(?:www\.)?ticketmaster\.com\.mx\//i.test(u);
  const primary=tm?["ticket","Boletos"]:event?[ "ticket",desk==="learning"?"Inscripción":"Entradas"]:desk==="food"?["food","Menú"]:desk==="assets"?["home","Ver inmueble"]:desk==="shopping"||desk==="style"||desk==="home"?["shop","Ver producto"]:desk==="learning"?["learn","Ver curso"]:["globe","Fuente"];
  if(u)push(primary[0],primary[1],tm?"Ticketmaster":(x.source||x.provider||"Proveedor original"),u,"Consulta las condiciones");
  if(name&&event){
   const stay=window?.stay;
   const country=["madrid","barcelona"].includes(destination)?"España":destination==="san-francisco"?"Estados Unidos":"México";
   const target=name+", "+country, dateQuery=stay?"&checkin="+stay.checkin+"&checkout="+stay.checkout:"";
   const stayHint=stay?"Estancia sugerida: "+dates(stay.checkin,stay.checkout):window?"Selecciona noches dentro de "+dates(window.from,window.to):"Elige tus fechas";
   // Hotels and apartments are optional even for local users; no price or availability claim.
   push("bed","Hoteles","Booking.com","https://www.booking.com/searchresults.es-mx.html?ss="+enc(target)+dateQuery,stayHint);
   push("home","Airbnb","Airbnb","https://www.airbnb.mx/s/"+enc(name.replace(/\s+/g,"-")+"--"+country.replace(/\s+/g,"-"))+"/homes?query="+enc(target)+dateQuery,stayHint);
   if(visitor){
    const flightQuery="vuelos "+origin+" a "+name+(stay?" ida "+stay.checkin+" regreso "+stay.checkout:window?" entre "+window.from+" y "+window.to:"");
    push("plane","Vuelos","Buscar vuelos",search(flightQuery),origin+" → "+name+" · "+(window?dates(window.from,window.to):"Elige tus fechas")+" · confirma en el proveedor");
   }
   if(window){
    push("compass","Qué hacer","EDGE · agenda por fechas",null,name+" · "+dates(window.from,window.to),{internal:"destination_plans"});
    push("food","Dónde comer","Buscar restaurantes",maps("Restaurantes cerca de "+(x.venue||x.place||name)),"Para "+dates(window.from,window.to)+" · horarios y ofertas por confirmar");
   }else{
    push("compass","Qué hacer","Google Maps",maps("Lugares para visitar en "+name),"Recomendaciones generales; no son eventos con fecha");
    push("food","Dónde comer","Google Maps",maps("Restaurantes cerca de "+name),"Consulta horarios y precios");
   }
   if(!visitor)push("map","Cómo llegar","Google Maps",maps((x.venue||x.place||x.title||name)+" "+name),"Consulta la ruta");
   else push("map","Transporte","Google Maps",maps(name+" transporte público"),"Consulta opciones locales");
  }else if(name){
   push("map","Ubicación","Google Maps",maps((x.venue||x.place||x.title||name)+" "+name),"Consulta la ubicación");
   if(desk==="food"||desk==="travel"||desk==="nature"||desk==="hobbies")push("compass","Qué hacer","Google Maps",maps("Actividades en "+name),"Explora la ciudad");
  }
  return actions;
 }
 return {cities,icon,forItem,windowForItem,plansForItem};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=EdgeActions;
