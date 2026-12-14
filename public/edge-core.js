/* EDGE MVP 0.2 — browser-local intelligence, no external dependencies. */
const EdgeCore=(()=>{
const normalize=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const matches=(x,q)=>!normalize(q)||normalize([x.title,x.category,x.signal,x.value,x.description,x.source].join(' ')).includes(normalize(q));
const kind=x=>['OPEN POSITION','PROCUREMENT NOTICE','AUCTION NOTICE','AUTHORIZED LISTING','PRESALE','EVENT','NEW LISTING','PRICE DROP','UNDERVALUED','RARE FIND','TIME SENSITIVE','NEW ACCESS','OFF MARKET','ARBITRAGE'].includes(x.signal)?'opportunity':'signal';
const currentProcurement=x=>{
 const life=typeof x?.id==='string'&&x.id.startsWith('life-'),timed=['PROCUREMENT NOTICE','AUCTION NOTICE'].includes(x?.signal);
 if(!life&&!timed)return true;
 const now=Date.now(),seen=Date.parse(x.serverLastSeen||'');
 if(!Number.isFinite(seen)||seen>now+300000||now-seen>48*60*60*1000)return false;
 if(life&&!x.deadlineDate)return true;
 return typeof x.deadlineDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.deadlineDate)&&x.deadlineDate>new Date(now).toISOString().slice(0,10);
};
const valid=x=>x&&currentProcurement(x)&&typeof x.id==='string'&&x.id.length>0&&typeof x.title==='string'&&x.title.length>0&&!x.demo;
const unique=rows=>[...new Map((Array.isArray(rows)?rows:[]).filter(valid).map(x=>[x.id,x])).values()];
function ingest(rows,old={},at,baseline=false){
 const history=Object.assign(Object.create(null),old&&typeof old==='object'?old:{});
 const records=unique(rows).map(x=>{
  const p=Object.hasOwn(history,x.id)?history[x.id]:null;
  const value=String(x.value??'');const changed=!!p&&p.value!==value;
  const firstSeen=p?.firstSeen||at;
  const observations=Array.isArray(p?.observations)?p.observations.slice(-7):[];
  if(!p||changed)observations.push({at,value});
  const isNew=baseline&&!p;
  history[x.id]={firstSeen,lastSeen:at,value,observations};
  return {...x,kind:kind(x),firstSeen,lastSeen:at,isNew,changed,previousValue:changed?p.value:null,observations};
 });
 const retained=Object.entries(history).sort((a,b)=>String(b[1]?.lastSeen||'').localeCompare(String(a[1]?.lastSeen||''))).slice(0,600);
 return {records,history:Object.fromEntries(retained)};
}
function timeOf(x){
 const n=Date.parse(x.date||'');
 return Number.isFinite(n)?n:0;
}
function balanced(rows){
 const groups=new Map();
 for(const x of rows){if(!groups.has(x.category))groups.set(x.category,[]);groups.get(x.category).push(x)}
 for(const g of groups.values())g.sort((a,b)=>(Number(!!b.changed)-Number(!!a.changed))||(Number(!!b.isNew)-Number(!!a.isNew))||timeOf(b)-timeOf(a));
 const order=[...groups.keys()].sort((a,b)=>(a==='Career'?1:0)-(b==='Career'?1:0));
 const result=[];while(order.some(k=>groups.get(k).length)){for(const k of order){let x=groups.get(k).shift();if(x)result.push(x)}}return result;
}
const scoreOf=x=>{
 if(!x||x.demo)return null;
 const s=x.edgeScore;
 if(!s||s.version!=='1.0'||!Number.isInteger(s.score)||s.score<0||s.score>100||!Array.isArray(s.dimensions)||s.dimensions.length!==5)return null;
 if(!s.dimensions.every(d=>Number.isInteger(d.points)&&Number.isInteger(d.max)&&d.max>0&&d.points>=0&&d.points<=d.max))return null;
 if(s.dimensions.reduce((n,d)=>n+d.points,0)!==s.score||s.dimensions.reduce((n,d)=>n+d.max,0)!==100)return null;
 return s;
};
function select(rows,{cat='Todas',q='',type='all',sort='balanced'}={}){
 const list=(Array.isArray(rows)?rows:[]).filter(x=>(cat==='Todas'||x.category===cat)&&matches(x,q)&&(type==='all'||(type==='new'?(x.isNew||x.changed):kind(x)===type)));
 if(sort==='score')return list.slice().sort((a,b)=>(scoreOf(b)?.score??-1)-(scoreOf(a)?.score??-1)||timeOf(b)-timeOf(a)||String(a.id).localeCompare(String(b.id)));
 if(sort==='recent')return list.slice().sort((a,b)=>timeOf(b)-timeOf(a));
 if(sort==='category')return list.slice().sort((a,b)=>a.category.localeCompare(b.category)||a.title.localeCompare(b.title));
 return balanced(list);
}
const radarMatches=(rows,radars)=>unique(rows).filter(x=>(Array.isArray(radars)?radars:[]).some(r=>(r.category==='Todas'||r.category===x.category)&&matches(x,r.query)));
const describe=x=>{switch(kind(x)){case 'opportunity':return x.signal==='OPEN POSITION'?'Vacante publicada. Puedes revisar sus requisitos y postularte en el portal original.':x.signal==='AUCTION NOTICE'?'Subasta anunciada por la autoridad organizadora. Consulta inscripción, garantía y condiciones del lote.':x.signal==='PROCUREMENT NOTICE'?'Aviso de contratación. Confirma requisitos, elegibilidad y cierre en la fuente oficial.':x.signal==='PRESALE'?'Preventa publicada. Comprueba requisitos, vigencia y precio final.':'Oferta o acceso publicado. Verifica disponibilidad, costes y condiciones en la fuente.';default:return x.signal==='ECONOMIC DATA'||x.signal==='OFFICIAL DATA'?'Dato de contexto para comprender el mercado. No es una oportunidad de compra por sí mismo.':x.signal==='NEW PRODUCT'?'Proyecto que puede inspirar una investigación de mercado. La atención recibida no demuestra ventas ni demanda en México.':'Señal informativa que requiere investigación adicional antes de actuar.'}};

const INTEREST_TOPICS={"restaurants":"Restaurantes","japanese-food":"Gastronomía japonesa","cafes":"Cafeterías","gastronomy":"Gastronomía","fine-dining":"Cocina de autor","rentals":"Alquileres","furnished":"Espacios amueblados","architecture":"Arquitectura","interior-design":"Diseño de interiores","housing":"Vivienda","air-travel":"Viajes en avión","beaches":"Playas","city-breaks":"Escapadas urbanas","international-travel":"Viajes internacionales","boutique-hotels":"Hoteles boutique","nature-travel":"Viajes de naturaleza","live-music":"Música en vivo","jazz":"Jazz","cinema":"Cine","museums":"Museos","exhibitions":"Exposiciones","astronomy":"Astronomía","workshops":"Talleres","language-learning":"Idiomas","ai":"Inteligencia artificial","automation":"Automatización","software":"Software","data":"Datos y analítica","photography":"Fotografía","books":"Libros","running":"Running","cycling":"Ciclismo","football":"Fútbol","tennis":"Tenis","outdoors":"Aire libre","pets":"Mascotas","volunteering":"Voluntariado","community-events":"Encuentros","design":"Diseño","fashion":"Moda","watches":"Relojes","vehicles":"Vehículos","real-estate":"Inmuebles","auctions":"Subastas","price-comparison":"Comparación de precios","consumer-tools":"Herramientas de consumo","personal-finance":"Finanzas personales","training":"Formación","professional-events":"Eventos profesionales","business-services":"Servicios empresariales","public-contracts":"Contratación pública","environment":"Medio ambiente","water":"Agua y saneamiento","retail":"Comercio","gadgets":"Gadgets","creative-projects":"Proyectos creativos","live-events":"Eventos presenciales","courses-online":"Cursos en línea"};
const INTEREST_DESKS={"travel":"Viajes y escapadas","food":"Gastronomía y vida social","culture":"Arte, cultura y espectáculos","sports":"Deporte y movimiento","nature":"Naturaleza y aventura","wellbeing":"Bienestar y autocuidado","pets":"Mascotas y animales","family":"Familia y tiempo compartido","community":"Comunidad y conexiones","learning":"Aprendizaje y habilidades","technology":"IA, tecnología e innovación","career":"Carrera y desarrollo profesional","business":"Negocios y emprendimiento","money":"Dinero y decisiones financieras","shopping":"Compras inteligentes","home":"Hogar, diseño y reformas","style":"Moda, belleza y lujo","assets":"Inmuebles y patrimonio","mobility":"Autos y movilidad","collecting":"Coleccionismo y hallazgos","hobbies":"Aficiones y creatividad","world":"Entorno y cambios útiles"};
const INTEREST_TYPES={"recommendation":"Recomendaciones","new_opening":"Nuevas aperturas","new_rental":"Nuevos alquileres","experience":"Experiencias","launch":"Lanzamientos","offer":"Ofertas","resource":"Recursos","opportunity":"Oportunidades"};
const INTEREST_SCOPES=["local","national","global","digital"];
// Labels describe editorial content only, never a user's sensitive traits.
function interestFeatures(v){
 if(!v||typeof v!=='object'||!Object.hasOwn(INTEREST_DESKS,v.desk))return null;
 return {desk:v.desk,type:Object.hasOwn(INTEREST_TYPES,v.type)?v.type:null,topics:[...new Set((Array.isArray(v.topics)?v.topics:[]).filter(t=>typeof t==='string'&&Object.hasOwn(INTEREST_TOPICS,t)))].slice(0,6).sort(),scope:INTEREST_SCOPES.includes(v.scope)?v.scope:null};
}
const itemFeatures=x=>interestFeatures(x?.editorial?.interestFeatures);
function swipeDecisions(input){
 const map=new Map();
 for(const x of Array.isArray(input)?input:[]){
  if(x&&typeof x.id==='string'&&x.id.length<=250&&typeof x.category==='string'&&['like','pass'].includes(x.decision)&&!map.has(x.id))
   map.set(x.id,{id:x.id,category:x.category,decision:x.decision,at:typeof x.at==='string'?x.at:'',features:interestFeatures(x.features)});
 }
 return [...map.values()].slice(0,1000);
}
function swipeProfile(input){
 const decisions=swipeDecisions(input),stats=new Map();
 for(const x of decisions){const s=stats.get(x.category)||{likes:0,passes:0};s[x.decision==='like'?'likes':'passes']++;stats.set(x.category,s)}
 return {decisions,stats,likes:decisions.filter(x=>x.decision==='like').length,passes:decisions.filter(x=>x.decision==='pass').length};
}
const LIFE_DIMENSIONS={
 'Travel':'Experiencias y viajes','Luxury':'Estilo de vida','Shopping':'Dinero y consumo',
 'Money':'Dinero y consumo','Markets':'Dinero y consumo','Business':'Negocios y carrera',
 'Career':'Negocios y carrera','Startups':'Negocios y carrera','Trends':'Conocimiento e innovación',
 'Real Estate':'Activos y patrimonio','Automotive':'Activos y patrimonio','Auctions':'Activos y patrimonio',
 'Access':'Cultura y accesos','Global':'Entorno y sociedad'
};
const lifeDimension=c=>LIFE_DIMENSIONS[c]||'Otros descubrimientos';
const addSignal=(map,k,d,w)=>{if(!k)return;const s=map.get(k)||{likes:0,passes:0,positive:0,negative:0};if(d==='like'){s.likes++;s.positive+=w}else{s.passes++;s.negative+=w}map.set(k,s)};
const affinity=s=>s?(s.positive-0.65*s.negative)/(2.5+s.positive+s.negative):0;
function learningProfile(input,rows=[],now=Date.now()){
 const decisions=swipeDecisions(input);
 const items=new Map((Array.isArray(rows)?rows:[]).map(x=>[x.id,itemFeatures(x)]));
 const p={decisions,topics:new Map(),desks:new Map(),types:new Map(),categories:new Map(),dimensions:new Map(),recent:[]};
 for(const d of decisions){
  const f=d.features||items.get(d.id)||null,at=Date.parse(d.at||'');
  const days=Number.isFinite(at)?Math.max(0,(now-at)/86400000):90;
  const w=Number.isFinite(at)?Math.pow(.5,days/(d.decision==='pass'?1:45)):(d.decision==='pass'?0:.5);
  addSignal(p.categories,d.category,d.decision,w);
  addSignal(p.dimensions,lifeDimension(d.category),d.decision,w);
  if(f){addSignal(p.desks,f.desk,d.decision,w);addSignal(p.types,f.type,d.decision,w);for(const t of f.topics)addSignal(p.topics,t,d.decision,w)}
  if(p.recent.length<4)p.recent.push({category:d.category,desk:f?.desk||null,dimension:lifeDimension(d.category),type:f?.type||null,topics:f?.topics||[]});
 }
 const favoriteTopics=[...p.topics].filter(([,s])=>affinity(s)>0).sort((a,b)=>affinity(b[1])-affinity(a[1])||b[1].likes-a[1].likes||a[0].localeCompare(b[0])).map(([id,s])=>({id,label:INTEREST_TOPICS[id],likes:s.likes,passes:s.passes,affinity:affinity(s)}));
 return {...p,favoriteTopics};
}
// EDGE Context 2.4 — optional explicit settings and source-grounded content metadata.
const CONTEXT_CITIES={any:['Sin ciudad preferida',null],cdmx:['Ciudad de México','America/Mexico_City'],puebla:['Puebla','America/Mexico_City'],guadalajara:['Guadalajara','America/Mexico_City'],monterrey:['Monterrey','America/Monterrey'],merida:['Mérida','America/Merida'],queretaro:['Querétaro','America/Mexico_City'],tijuana:['Tijuana','America/Tijuana'],cancun:['Cancún','America/Cancun'],leon:['León','America/Mexico_City'],morelia:['Morelia','America/Mexico_City'],madrid:['Madrid','Europe/Madrid'],barcelona:['Barcelona','Europe/Madrid'],'san-francisco':['San Francisco','America/Los_Angeles']};
const GEO_COUNTRIES={cdmx:'MX',puebla:'MX',guadalajara:'MX',monterrey:'MX',merida:'MX',queretaro:'MX',tijuana:'MX',cancun:'MX',leon:'MX',morelia:'MX',madrid:'ES',barcelona:'ES','san-francisco':'US'};
const GEO_SCOPES={auto:'Mi ubicación e intereses',city:'Mi ciudad',country:'Mi país',digital:'Digital',world:'Internacional',all:'Sin filtro geográfico'};
const CONTEXT_MODES={auto:'Para mí',today:'Planes de hoy',weekend:'Fin de semana',learn:'Aprender algo',opportunities:'Oportunidades',surprise:'Sorpréndeme'};
const CONTEXT_BUDGETS={any:'Sin preferencia',free:'Gratis',500:'Hasta $500 MXN',1500:'Hasta $1,500 MXN',5000:'Hasta $5,000 MXN'};
function contextSettings(v={}){
 if(!v||typeof v!=='object')v={};
 return {city:Object.hasOwn(CONTEXT_CITIES,v.city)?v.city:'any',mode:Object.hasOwn(CONTEXT_MODES,v.mode)?v.mode:'auto',budget:Object.hasOwn(CONTEXT_BUDGETS,v.budget)?v.budget:'any',geoScope:Object.hasOwn(GEO_SCOPES,v.geoScope)?v.geoScope:'auto',useTime:v.useTime!==false};
}
const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const shiftDay=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
function contextClock(now,c){
 const cfg=contextSettings(c),tz=CONTEXT_CITIES[cfg.city][1];
 const opt={year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23',weekday:'short'};
 if(tz)opt.timeZone=tz;
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',opt).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const date=parts.year+'-'+parts.month+'-'+parts.day,h=Number(parts.hour),dow=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday);
 const weekend=dow===0||dow===6,weekStart=shiftDay(date,dow===0?-1:6-dow);
 return {date,hour:h,daypart:h<6?'night':h<12?'morning':h<18?'afternoon':'evening',weekend,weekStart,weekEnd:shiftDay(weekStart,1)};
}
function contextFeatures(x){
 const v=x?.editorial?.contextFeatures;if(!v||typeof v!=='object')return null;
 const cities=[...new Set((Array.isArray(v.cities)?v.cities:[]).filter(t=>typeof t==='string'&&t!=='any'&&Object.hasOwn(CONTEXT_CITIES,t)))].slice(0,6);
 const startsOn=validDay(v.startsOn)?v.startsOn:null,endsOn=validDay(v.endsOn)&&startsOn&&v.endsOn>=startsOn?v.endsOn:null;
 const c=v.cost,cost=c&&c.status==='published'&&c.currency==='MXN'&&['entry','course','activity','meal'].includes(c.basis)&&typeof c.amount==='number'&&Number.isFinite(c.amount)&&c.amount>=0&&c.amount<=10000000?{amount:c.amount,basis:c.basis}:null;
 const country=typeof v.country==='string'&&/^[A-Z]{2}$/.test(v.country)?v.country:null;
 const accessCountries=[...new Set((Array.isArray(v.accessCountries)?v.accessCountries:[]).filter(k=>typeof k==='string'&&/^[A-Z]{2}$/.test(k)))].slice(0,20);
 return {cities,country,accessCountries,startsOn,endsOn,cost};
}
// Geography is based on verified editorial metadata and a user-chosen city, never GPS or inferred nationality.
function geographicRelation(x,c){
 const cfg=contextSettings(c),selected=cfg.city,home=GEO_COUNTRIES[selected]||null,v=contextFeatures(x),f=itemFeatures(x);
 const cities=v?.cities||[],countries=[...new Set(cities.map(city=>GEO_COUNTRIES[city]).filter(Boolean))];
 const country=v?.country||(countries.length===1?countries[0]:null);
 // Conflicting country/city metadata cannot establish local relevance.
 if(v?.country&&countries.some(k=>k!==v.country))return {kind:'unknown',label:'Ubicación por verificar',country:null,tier:3};
 if(home&&v?.accessCountries.length&&!v.accessCountries.includes(home))return {kind:'restricted',label:'Acceso anunciado en otro país',country,tier:5};
 if(f?.scope==='digital')return {kind:'digital',label:'Digital · condiciones por confirmar',country,tier:1};
 if(home&&cities.includes(selected))return {kind:'local',label:CONTEXT_CITIES[selected][0],country:home,tier:0};
 if(home&&country===home){
  if(cities.length)return {kind:'other-city',label:cities.map(k=>CONTEXT_CITIES[k][0]).join(' / '),country,tier:3};
  if(f?.scope==='national')return {kind:'national',label:'En tu país',country,tier:1};
  return {kind:'unknown',label:'Ciudad por verificar',country,tier:2};
 }
 if(home&&country&&country!==home)return {kind:'world',label:'Internacional · '+country,country,tier:4};
 if(f?.scope==='global')return {kind:'world',label:'Internacional',country,tier:4};
 if(cities.length)return {kind:'other-city',label:cities.map(k=>CONTEXT_CITIES[k][0]).join(' / '),country,tier:3};
 return {kind:'unknown',label:'Ubicación por verificar',country,tier:2};
}
// A local area is a source-verified coarse venue/offer zone, never a private address.
function localArea(x){
 const a=x?.editorial?.contextFeatures?.localArea,c=contextFeatures(x),f=itemFeatures(x);
 if(!a||!c||!f||f.scope==='digital'||typeof a.city!=='string'||!c.cities.includes(a.city)||!Object.hasOwn(GEO_COUNTRIES,a.city)||c.country&&GEO_COUNTRIES[a.city]!==c.country)return null;
 if(typeof a.label!=='string'||!/^[\p{L}][\p{L} .-]{2,79}$/u.test(a.label))return null;
 return {city:a.city,label:a.label,key:normalize(a.label)};
}
function areaCounts(rows,c){
 const city=contextSettings(c).city,groups=new Map();
 for(const x of unique(rows)){
  const a=localArea(x);if(!a||a.city!==city||geographicRelation(x,c).kind!=='local')continue;
  const g=groups.get(a.key)||{key:a.key,label:a.label,count:0};g.count++;groups.set(a.key,g)
 }
 return [...groups.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'es'));
}
function geographicAllowed(g,c){
 const cfg=contextSettings(c),home=GEO_COUNTRIES[cfg.city];
 switch(cfg.geoScope){
  case 'city':return !!home&&g.kind==='local';
  case 'country':return !!home&&g.country===home&&['local','national','other-city'].includes(g.kind);
  case 'digital':return g.kind==='digital';
  case 'world':return g.kind==='world';
  case 'all':return true;
  default:return g.kind!=='restricted';
 }
}
// Public venue references only. Nearby location is transient and passed explicitly, not part of contextSettings.
const NEARBY_RADII=[5,10,25];
function nearbyPointValid(point,c,now=Date.now()){
 return !!(point&&point.city===contextSettings(c).city&&Object.hasOwn(GEO_COUNTRIES,point.city)&&
  [point.lat,point.lon,point.uncertaintyKm,point.expiresAt].every(Number.isFinite)&&Math.abs(point.lat)<=90&&Math.abs(point.lon)<=180&&
  Math.abs(point.lat*100-Math.round(point.lat*100))<1e-6&&Math.abs(point.lon*100-Math.round(point.lon*100))<1e-6&&
  point.uncertaintyKm>=.05&&point.uncertaintyKm<=3&&point.expiresAt>now&&point.expiresAt<=now+1800000);
}
function publicVenue(x){
 const v=x?.editorial?.contextFeatures?.publicVenue,c=contextFeatures(x),f=itemFeatures(x);
 if(!v||v.kind!=='public_venue'||!f||f.scope==='digital'||f.type==='new_rental'||!c?.cities.includes(v.city)||GEO_COUNTRIES[v.city]!==v.country||c.country&&c.country!==v.country)return null;
 if(typeof v.name!=='string'||v.name.trim().length<3||v.name.length>200||![v.lat,v.lon,v.precisionKm].every(Number.isFinite)||Math.abs(v.lat)>90||Math.abs(v.lon)>180||v.precisionKm<.05||v.precisionKm>2)return null;
 if(![v.sourceUrl,v.coordinateSourceUrl].every(u=>typeof u==='string'&&/^https:\/\/[^/\s]+\//.test(u)&&u.length<=3000))return null;
 return {name:v.name,city:v.city,country:v.country,lat:v.lat,lon:v.lon,precisionKm:v.precisionKm,sourceUrl:v.sourceUrl,coordinateSourceUrl:v.coordinateSourceUrl};
}
function nearbyInfo(x,point,c,radius=10,now=Date.now()){
 if(!NEARBY_RADII.includes(radius)||!nearbyPointValid(point,c,now)||geographicRelation(x,c).kind!=='local')return null;
 const v=publicVenue(x);if(!v||v.city!==point.city)return null;
 const rad=d=>d*Math.PI/180;
 const a=Math.sin(rad(v.lat-point.lat)/2)**2+Math.cos(rad(point.lat))*Math.cos(rad(v.lat))*Math.sin(rad(v.lon-point.lon)/2)**2;
 const km=12742*Math.asin(Math.sqrt(Math.max(0,Math.min(1,a)))),error=point.uncertaintyKm+v.precisionKm;
 const upper=km+error,lower=Math.max(0,km-error);
 if(upper>radius)return null;
 const low=Math.floor(lower),high=Math.ceil(upper);
 return {venue:v.name,km,lower,upper,label:'Aprox. '+low+'–'+high+' km en línea recta'};
}

const planDesks=new Set(['food','culture','sports','nature','family','community','hobbies','travel','wellbeing']);
const learnDesks=new Set(['learning','technology','hobbies']);
const opportunityDesks=new Set(['career','business','money','assets','mobility','shopping','collecting']);
function contextFit(x,c,clock){
 const cfg=contextSettings(c),f=itemFeatures(x),v=contextFeatures(x),desk=f?.desk, reasons=[];let score=0;
 const local=geographicRelation(x,cfg).kind==='local';
 if(local){score+=.34;reasons.push('En '+CONTEXT_CITIES[cfg.city][0])}
 else if(cfg.city!=='any'&&v?.cities.length&&f?.scope==='local')score-=.22;
 const overlap=(from,to)=>!!(v?.startsOn&&v.endsOn&&v.startsOn<=to&&v.endsOn>=from);
 const today=overlap(clock.date,clock.date),weekend=overlap(clock.weekStart,clock.weekEnd);
 if(cfg.mode==='today'||cfg.mode==='weekend'){
  if(planDesks.has(desk))score+=.18;
  if(cfg.mode==='today'&&today){score+=.34;reasons.push('Fecha anunciada para hoy')}
  if(cfg.mode==='weekend'&&weekend){score+=.34;reasons.push('Fecha anunciada para el fin de semana')}
  if(v?.startsOn&&v.endsOn&&!(cfg.mode==='today'?today:weekend))score-=.12;
 }else if(cfg.mode==='learn'&&learnDesks.has(desk)){score+=.34;reasons.push('Para aprender algo')}
 else if(cfg.mode==='opportunities'&&opportunityDesks.has(desk)){score+=.28;reasons.push('Relacionado con tus oportunidades')}
 if(cfg.budget!=='any'&&v?.cost){
  const max=cfg.budget==='free'?0:Number(cfg.budget);
  if(v.cost.amount<=max){score+=.25;reasons.push(v.cost.amount===0?'Acceso gratuito anunciado':'Coste publicado dentro de tu presupuesto')}
  else score-=.26;
 }
 if(cfg.useTime&&cfg.mode==='auto'){
  if(clock.weekend||clock.daypart==='evening'){if(planDesks.has(desk))score+=.12}
  else if(clock.daypart==='morning'){if(learnDesks.has(desk)||opportunityDesks.has(desk))score+=.10}
  else if(clock.daypart==='afternoon'){if(desk==='food'||desk==='culture'||desk==='business')score+=.07}
 }
 return {score,reasons,local};
}

// EDGE Serendipity 2.5. Editorial families group closely related labels so synonyms do not create false connections.
const TOPIC_FAMILIES={"restaurants":"food","japanese-food":"food","cafes":"food","gastronomy":"food","fine-dining":"food","rentals":"housing","furnished":"housing","housing":"housing","real-estate":"housing","architecture":"design","interior-design":"design","design":"design","air-travel":"travel","beaches":"travel","city-breaks":"travel","international-travel":"travel","boutique-hotels":"travel","nature-travel":"travel","live-music":"music","jazz":"music","cinema":"culture","museums":"culture","exhibitions":"culture","books":"culture","astronomy":"science","environment":"science","water":"science","workshops":"learning","language-learning":"learning","training":"learning","courses-online":"learning","ai":"technology","automation":"technology","software":"technology","data":"technology","gadgets":"technology","photography":"creative","creative-projects":"creative","running":"sports","cycling":"sports","football":"sports","tennis":"sports","outdoors":"nature","pets":"animals","volunteering":"community","community-events":"community","live-events":"community","fashion":"style","watches":"style","vehicles":"assets","auctions":"assets","price-comparison":"consumption","consumer-tools":"consumption","personal-finance":"consumption","retail":"consumption","professional-events":"business","business-services":"business","public-contracts":"business"};
function connectionWitnesses(decisions,now){
 const out=new Map();
 // Only persisted, explicit likes with a reliable date count. Legacy records without labels do not.
 for(const d of decisions){
  const f=d.features,t=Date.parse(d.at||''),age=(now-t)/86400000;
  if(d.decision!=='like'||!f||!Number.isFinite(t)||age<-(5/1440)||age>90)continue;
  const weight=Math.pow(.5,Math.max(0,age)/45);
  for(const topic of f.topics){
   const deskMap=out.get(topic)||new Map(),prior=deskMap.get(f.desk);
   if(!prior||weight>prior.weight)deskMap.set(f.desk,{id:d.id,desk:f.desk,weight});
   out.set(topic,deskMap);
  }
 }
 return out;
}
function connectionEvidence(x,p,witnesses,now){
 const b=x?.editorial,f=itemFeatures(x),seen=Date.parse(x?.serverLastSeen||''),reviewed=Date.parse(b?.reviewedAt||''),expires=Date.parse(b?.expiresAt||'');
 if(!f||x.demo||b?.version!=='1.0'||b.economicEvidence!=='not_verified'||!Number.isFinite(seen)||seen>now+300000||now-seen>172800000||!(reviewed<=now&&expires>now))return null;
 if(!['headline','summary','whyOpportunity','audience','cta','basis'].every(k=>typeof b[k]==='string'&&b[k].trim())||!['advantages','risks','unknowns','steps'].every(k=>Array.isArray(b[k])&&b[k].length&&b[k].every(t=>typeof t==='string'&&t.trim())))return null;
 const viable=f.topics.filter(t=>TOPIC_FAMILIES[t]&&affinity(p.topics.get(t))>=.08&&witnesses.has(t));
 let best=null;
 for(let i=0;i<viable.length;i++)for(let j=i+1;j<viable.length;j++){
  const a=viable[i],b=viable[j];
  if(TOPIC_FAMILIES[a]===TOPIC_FAMILIES[b])continue;
  for(const wa of witnesses.get(a).values())for(const wb of witnesses.get(b).values()){
   if(wa.id===wb.id||wa.desk===wb.desk)continue;
   const strength=(affinity(p.topics.get(a))+affinity(p.topics.get(b)))/2;
   const score=strength*(.5+.25*(wa.weight+wb.weight));
   if(!best||score>best.strength)best={topics:[a,b],labels:[INTEREST_TOPICS[a],INTEREST_TOPICS[b]],strength:score};
  }
 }
 return best;
}
function serendipityMatch(x,input,{now=Date.now()}={}){
 const p=learningProfile(input,[],now);
 return connectionEvidence(x,p,connectionWitnesses(p.decisions,now),now);
}
// EDGE Anticipation 2.6. Original publication/event/access dates are not ingestion or review timestamps.
const ANTICIPATION_ZONES=new Set(['UTC','America/Mexico_City','America/Monterrey','America/Merida','America/Tijuana','America/Los_Angeles','Europe/Madrid','America/Santo_Domingo','America/Sao_Paulo']);
const ANTICIPATION_KINDS={event:'Evento anunciado',opening:'Apertura anunciada',launch:'Lanzamiento anunciado',presale:'Preventa anunciada',listing:'Anuncio reciente',deadline:'Convocatoria con plazo'};
const dayDistance=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
function anticipationInfo(x,now=Date.now()){
 const b=x?.editorial,v=b?.anticipationFeatures,f=itemFeatures(x),seen=Date.parse(x?.serverLastSeen||''),reviewed=Date.parse(b?.reviewedAt||''),expires=Date.parse(b?.expiresAt||'');
 if(!x||x.demo||!v||typeof v!=='object'||!Object.hasOwn(ANTICIPATION_KINDS,v.kind)||!ANTICIPATION_ZONES.has(v.timezone)||typeof x.url!=='string'||!/^https:\/\//.test(x.url)||v.sourceUrl!==x.url||typeof v.evidence!=='string'||!v.evidence.trim())return null;
 if(b.version!=='1.0'||b.economicEvidence!=='not_verified'||!Number.isFinite(seen)||seen>now+300000||now-seen>172800000||!(reviewed<=now&&expires>now))return null;
 if(!['headline','summary','whyOpportunity','audience','cta','basis'].every(k=>typeof b[k]==='string'&&b[k].trim())||!['advantages','risks','unknowns','steps'].every(k=>Array.isArray(b[k])&&b[k].length&&b[k].every(t=>typeof t==='string'&&t.trim())))return null;
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:v.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(t=>[t.type,t.value]));
 const today=p.year+'-'+p.month+'-'+p.day,utcToday=new Date(now).toISOString().slice(0,10);
 const fields=['announcedOn','milestoneOn','opensOn','closesOn','listingPublishedOn'];
 if(fields.some(k=>v[k]!=null&&!validDay(v[k])))return null;
 const announced=v.announcedOn||null,milestone=v.milestoneOn||null,opens=v.opensOn||null,closes=v.closesOn||null,listed=v.listingPublishedOn||null;
 const access=['registration','presale','application'].includes(v.accessKind)?v.accessKind:null;
 if(announced&&announced>today||opens&&closes&&opens>closes||announced&&milestone&&announced>milestone)return null;
 if(x.deadlineDate&&(!validDay(x.deadlineDate)||x.deadlineDate<=utcToday))return null;
 // Dates without an exact closing time use a conservative cutoff. No claim of stock or remaining places.
 if(closes&&closes<=utcToday)return null;
 const milestoneDays=milestone?dayDistance(today,milestone):null,openDays=opens?dayDistance(today,opens):null,closeDays=closes?dayDistance(today,closes):null;
 const common={kind:v.kind,announcedOn:announced,milestoneOn:milestone,opensOn:opens,closesOn:closes,listingPublishedOn:listed,timezone:v.timezone,evidence:v.evidence.slice(0,1500),sourceUrl:v.sourceUrl};
 if(v.kind==='listing'){
  // A repost/updated date, firstSeen or a recent ingestion is never an original listing date.
  if(!f||f.type!=='new_rental'||v.originalPublication!==true||!listed||listed>today||x.date!==listed)return null;
  const age=dayDistance(listed,today);if(age>7)return null;
  return {...common,label:'Alquiler anunciado recientemente',days:age,focusOn:listed,status:'recent_listing',priority:.09+(7-age)*.008};
 }
 if(v.kind==='deadline'){
  if(!access||!closes||closeDays<1||closeDays>30)return null;
  if(opens&&opens>today)return {...common,label:'Próxima convocatoria',days:openDays,focusOn:opens,status:'upcoming_access',priority:.09};
  return {...common,label:'Plazo anunciado',days:closeDays,focusOn:closes,status:'closing',priority:.12};
 }
 if(access&&opens&&openDays>0&&openDays<=90)return {...common,label:access==='presale'?'Próxima preventa':'Próxima inscripción',days:openDays,focusOn:opens,status:'upcoming_access',priority:.12};
 if(access&&opens&&opens<=today&&closes&&closes>utcToday&&closeDays<=90){
  return {...common,label:access==='presale'?'Periodo de preventa anunciado':access==='application'?'Periodo de postulación anunciado':'Periodo de inscripción anunciado',days:closeDays,focusOn:closes,status:'access_window',priority:.12};
 }
 if(milestone&&milestoneDays>0&&milestoneDays<=90)return {...common,label:ANTICIPATION_KINDS[v.kind],days:milestoneDays,focusOn:milestone,status:'upcoming',priority:.08+Math.max(0,30-milestoneDays)*.002};
 return null;
}

// EDGE Combinations: two independent editorial topics must both exist on the SAME item.
// No inferred tags, invented experiences, or user profile data are required.
function mixTopics(key){
 if(typeof key!=='string'||key.length>100)return null;
 const a=key.split('+');
 if(a.length!==2||a[0]===a[1]||!a.every(t=>Object.hasOwn(TOPIC_FAMILIES,t))||TOPIC_FAMILIES[a[0]]===TOPIC_FAMILIES[a[1]])return null;
 return a.sort();
}
function mixPairs(x){
 const topics=itemFeatures(x)?.topics||[],out=[];
 for(let i=0;i<topics.length;i++)for(let j=i+1;j<topics.length;j++){
  const pair=mixTopics([topics[i],topics[j]].sort().join('+'));
  if(pair)out.push({key:pair.join('+'),topics:pair,label:pair.map(t=>INTEREST_TOPICS[t]).join(' + ')});
 }
 return out;
}
function mixMatches(x,key){
 const a=mixTopics(key),topics=itemFeatures(x)?.topics||[];
 return !!a&&a.every(t=>topics.includes(t));
}
function combinationCounts(rows,input=[],context={}){
 const seen=new Set(swipeDecisions(input).map(d=>d.id)),groups=new Map(),cfg=contextSettings(context);
 for(const x of unique(rows)){
  const geo=geographicRelation(x,cfg);
  if(!geographicAllowed(geo,cfg))continue;
  for(const pair of mixPairs(x)){
   const g=groups.get(pair.key)||{...pair,count:0,unseen:0,local:0,localUnseen:0};
   g.count++;if(!seen.has(x.id))g.unseen++;
   if(geo.kind==='local'){g.local++;if(!seen.has(x.id))g.localUnseen++}
   groups.set(pair.key,g);
  }
 }
 return [...groups.values()].sort((a,b)=>b.localUnseen-a.localUnseen||b.unseen-a.unseen||b.count-a.count||a.label.localeCompare(b.label,'es'));
}
const discoveryCycle=['direct','related','direct','explore','direct','related','direct','explore','related','direct'];
function learningRank(rows,input,{interests=[],cat='Todas',q='',currentId=null,now=Date.now(),context=null,connectionsOnly=false,earlyOnly=false,nearbyOnly=false,nearbyPoint=null,nearbyRadius=10,areaKey='',mixKey=''}={}){
 const p=learningProfile(input,rows,now),seen=new Set(p.decisions.map(x=>x.id));
 const candidates=unique(rows).filter(x=>!seen.has(x.id)&&(cat==='Todas'||x.category===cat)&&matches(x,q)&&(!mixKey||mixMatches(x,mixKey)));
 if(!candidates.length)return [];
 const order=new Map(balanced(candidates).map((x,i)=>[x.id,i]));
 const cfg=context?contextSettings(context):null,clock=cfg?contextClock(now,cfg):null;
 const slot=earlyOnly?'anticipation':connectionsOnly?'connection':cfg?.mode==='surprise'?'explore':p.decisions.length===0?'cold':discoveryCycle[p.decisions.length%discoveryCycle.length];
 const witnesses=connectionWitnesses(p.decisions,now);
 const entries=candidates.map(x=>{
  const f=itemFeatures(x),topicScores=(f?.topics||[]).map(t=>({id:t,value:affinity(p.topics.get(t))})).sort((a,b)=>b.value-a.value);
  const positive=topicScores.filter(t=>t.value>0),topic=topicScores.length?topicScores.reduce((a,t)=>a+t.value,0)/topicScores.length:0;
  const desk=affinity(p.desks.get(f?.desk)),type=affinity(p.types.get(f?.type)),category=affinity(p.categories.get(x.category));
  const dimension=lifeDimension(x.category),dim=affinity(p.dimensions.get(dimension)),explicit=interests.includes(x.category);
  const score=.45*topic+.30*desk+.15*type+.10*category+(explicit?.14:0);
  const exposure=(p.desks.get(f?.desk)?.likes||0)+(p.desks.get(f?.desk)?.passes||0);
  const catExposure=(p.categories.get(x.category)?.likes||0)+(p.categories.get(x.category)?.passes||0);
  const recent=p.recent.filter(r=>f?.desk?r.desk===f.desk:r.dimension===dimension).length;
  const last=p.recent[0],families=new Set((f?.topics||[]).map(t=>TOPIC_FAMILIES[t]));
  const sameFamily=!!last?.topics?.some(t=>families.has(TOPIC_FAMILIES[t]));
  const sameType=!!f?.type&&last?.type===f.type;
  const repeat=cat==='Todas'&&!mixKey?(recent*.055+(last&&(f?.desk?last.desk===f.desk:last.dimension===dimension)?.10:0)+(sameFamily?.055:0)+(sameType?.025:0)):0;
  const direct=positive.length>0||desk>0||category>0||explicit;
  const related=!direct&&(dim>0||type>0);
  const bucket=direct?'direct':related?'related':'explore';
  const fit=cfg?contextFit(x,cfg,clock):{score:0,reasons:[]},geo=geographicRelation(x,cfg||{});
  const connection=connectionEvidence(x,p,witnesses,now),connectionBoost=connection&&slot!=='explore'?Math.min(.20,.08+connection.strength*.25):0;
  const anticipation=anticipationInfo(x,now),timingBoost=anticipation&&slot!=='explore'?anticipation.priority*(earlyOnly?1:.45):0;
  const near=nearbyOnly?nearbyInfo(x,nearbyPoint,cfg||{},nearbyRadius,now):null;
  return {item:x,bucket,slot,connection,anticipation,geo,nearby:near,score:score-repeat+fit.score+connectionBoost+timingBoost+(near?Math.max(0,1-near.upper/nearbyRadius)*.18:0),contextFit:fit,topic:positive[0]?.id||null,desk:f?.desk||null,deskAffinity:desk,type:f?.type||null,typeAffinity:type,categoryAffinity:category,explicit,exposure:f?exposure:catExposure,repeat,order:order.get(x.id)};
 });
 const primary=e=>slot==='cold'||slot==='connection'||slot==='anticipation'?0:slot==='related'&&e.connection?0:e.bucket===slot?0:slot==='direct'?(e.bucket==='related'?1:2):slot==='related'?(e.bucket==='direct'?1:2):(e.bucket==='related'?1:2);
 const ranked=entries.filter(e=>(!cfg||geographicAllowed(e.geo,cfg))&&(!connectionsOnly||e.connection)&&(!earlyOnly||e.anticipation)&&(!nearbyOnly||e.nearby)&&(!areaKey||(e.geo.kind==='local'&&localArea(e.item)?.city===cfg?.city&&localArea(e.item)?.key===areaKey)));
 const prioritizeGeo=cfg&&cfg.city!=='any'&&['auto','country'].includes(cfg.geoScope);
 ranked.sort((a,b)=>(prioritizeGeo?a.geo.tier-b.geo.tier:0)||primary(a)-primary(b)||(slot==='explore'?(a.exposure-b.exposure||b.contextFit.score-a.contextFit.score||a.repeat-b.repeat):b.score-a.score)||a.order-b.order);
 const i=currentId?ranked.findIndex(x=>x.item.id===currentId):-1;
 if(i>0)ranked.unshift(ranked.splice(i,1)[0]);
 return ranked;
}
function swipeQueue(rows,input,opts={}){return learningRank(rows,input,opts).map(e=>e.item)}
function interestReason(x,rows,input,opts={}){
 const e=learningRank(rows,input,{...opts,currentId:x.id}).find(r=>r.item.id===x.id);
 if(!e)return 'Una posibilidad para descubrir';
 if(opts.mixKey&&mixMatches(x,opts.mixKey))return 'Combinación: '+mixTopics(opts.mixKey).map(t=>INTEREST_TOPICS[t]).join(' + ');
 if(opts.nearbyOnly&&e.nearby)return e.nearby.label;
 if(opts.context&&contextSettings(opts.context).geoScope==='city'&&e.geo.kind==='local')return 'En tu ciudad · '+e.geo.label;
 if(opts.earlyOnly&&e.anticipation)return e.anticipation.label+(e.contextFit.reasons[0]?' · '+e.contextFit.reasons[0]:'');
 if(e.connection)return 'Conecta tus gustos: '+e.connection.labels.join(' + ');
 if(opts.cat&&opts.cat!=='Todas')return 'Explorando tu selección';
 if(e.slot==='explore'&&e.bucket==='explore')return 'Descubrimiento inesperado'+(e.contextFit.reasons[0]?' · '+e.contextFit.reasons[0]:'');
 if(e.contextFit.reasons.length)return e.contextFit.reasons.slice(0,2).join(' · ');
 if(e.topic)return 'Afinidad: '+INTEREST_TOPICS[e.topic];
 if(e.deskAffinity>0&&e.desk)return 'Afinidad: '+INTEREST_DESKS[e.desk];
 if(e.explicit)return 'Un mercado que seleccionaste';
 if(e.bucket==='related'&&e.typeAffinity>0&&e.type)return 'Relacionado: '+INTEREST_TYPES[e.type].toLowerCase();
 if(e.bucket==='related')return 'Relacionado con tus intereses';
 if(e.categoryAffinity>0)return 'Relacionado con tus elecciones anteriores';
 return 'Explora algo diferente';
}
return {normalize,matches,kind,unique,ingest,select,radarMatches,describe,scoreOf,swipeDecisions,swipeProfile,swipeQueue,lifeDimension,interestFeatures,itemFeatures,learningProfile,learningRank,interestReason,contextSettings,contextClock,contextFeatures,contextFit,contextCities:CONTEXT_CITIES,contextModes:CONTEXT_MODES,contextBudgets:CONTEXT_BUDGETS,serendipityMatch,topicFamilies:TOPIC_FAMILIES,anticipationInfo,geographicRelation,geographicAllowed,geoScopes:GEO_SCOPES,geoCountries:GEO_COUNTRIES,publicVenue,nearbyPointValid,nearbyInfo,nearbyRadii:NEARBY_RADII,localArea,areaCounts,mixPairs,mixMatches,mixTopics,combinationCounts};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=EdgeCore;
