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
  const w=Number.isFinite(at)?Math.pow(.5,days/45):.5;
  addSignal(p.categories,d.category,d.decision,w);
  addSignal(p.dimensions,lifeDimension(d.category),d.decision,w);
  if(f){addSignal(p.desks,f.desk,d.decision,w);addSignal(p.types,f.type,d.decision,w);for(const t of f.topics)addSignal(p.topics,t,d.decision,w)}
  if(p.recent.length<4)p.recent.push({category:d.category,desk:f?.desk||null,dimension:lifeDimension(d.category)});
 }
 const favoriteTopics=[...p.topics].filter(([,s])=>affinity(s)>0).sort((a,b)=>affinity(b[1])-affinity(a[1])||b[1].likes-a[1].likes||a[0].localeCompare(b[0])).map(([id,s])=>({id,label:INTEREST_TOPICS[id],likes:s.likes,passes:s.passes,affinity:affinity(s)}));
 return {...p,favoriteTopics};
}
// EDGE Context 2.4 — optional explicit settings and source-grounded content metadata.
const CONTEXT_CITIES={any:['Sin ciudad preferida',null],cdmx:['Ciudad de México','America/Mexico_City'],puebla:['Puebla','America/Mexico_City'],guadalajara:['Guadalajara','America/Mexico_City'],monterrey:['Monterrey','America/Monterrey'],merida:['Mérida','America/Merida'],queretaro:['Querétaro','America/Mexico_City'],tijuana:['Tijuana','America/Tijuana'],madrid:['Madrid','Europe/Madrid'],barcelona:['Barcelona','Europe/Madrid'],'san-francisco':['San Francisco','America/Los_Angeles']};
const CONTEXT_MODES={auto:'Para mí',today:'Planes de hoy',weekend:'Fin de semana',learn:'Aprender algo',opportunities:'Oportunidades',surprise:'Sorpréndeme'};
const CONTEXT_BUDGETS={any:'Sin preferencia',free:'Gratis',500:'Hasta $500 MXN',1500:'Hasta $1,500 MXN',5000:'Hasta $5,000 MXN'};
function contextSettings(v={}){
 if(!v||typeof v!=='object')v={};
 return {city:Object.hasOwn(CONTEXT_CITIES,v.city)?v.city:'any',mode:Object.hasOwn(CONTEXT_MODES,v.mode)?v.mode:'auto',budget:Object.hasOwn(CONTEXT_BUDGETS,v.budget)?v.budget:'any',useTime:v.useTime!==false};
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
 return {cities,startsOn,endsOn,cost};
}
const planDesks=new Set(['food','culture','sports','nature','family','community','hobbies','travel','wellbeing']);
const learnDesks=new Set(['learning','technology','hobbies']);
const opportunityDesks=new Set(['career','business','money','assets','mobility','shopping','collecting']);
function contextFit(x,c,clock){
 const cfg=contextSettings(c),f=itemFeatures(x),v=contextFeatures(x),desk=f?.desk, reasons=[];let score=0;
 const local=cfg.city!=='any'&&v?.cities.includes(cfg.city);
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

const discoveryCycle=['direct','related','direct','explore','direct','related','direct','explore','related','direct'];
function learningRank(rows,input,{interests=[],cat='Todas',q='',currentId=null,now=Date.now(),context=null}={}){
 const p=learningProfile(input,rows,now),seen=new Set(p.decisions.map(x=>x.id));
 const candidates=unique(rows).filter(x=>!seen.has(x.id)&&(cat==='Todas'||x.category===cat)&&matches(x,q));
 if(!candidates.length)return [];
 const order=new Map(balanced(candidates).map((x,i)=>[x.id,i]));
 const cfg=context?contextSettings(context):null,clock=cfg?contextClock(now,cfg):null;
 const slot=cfg?.mode==='surprise'?'explore':p.decisions.length===0?'cold':discoveryCycle[p.decisions.length%discoveryCycle.length];
 const entries=candidates.map(x=>{
  const f=itemFeatures(x),topicScores=(f?.topics||[]).map(t=>({id:t,value:affinity(p.topics.get(t))})).sort((a,b)=>b.value-a.value);
  const positive=topicScores.filter(t=>t.value>0),topic=topicScores.length?topicScores.reduce((a,t)=>a+t.value,0)/topicScores.length:0;
  const desk=affinity(p.desks.get(f?.desk)),type=affinity(p.types.get(f?.type)),category=affinity(p.categories.get(x.category));
  const dimension=lifeDimension(x.category),dim=affinity(p.dimensions.get(dimension)),explicit=interests.includes(x.category);
  const score=.45*topic+.30*desk+.15*type+.10*category+(explicit?.14:0);
  const exposure=(p.desks.get(f?.desk)?.likes||0)+(p.desks.get(f?.desk)?.passes||0);
  const catExposure=(p.categories.get(x.category)?.likes||0)+(p.categories.get(x.category)?.passes||0);
  const recent=p.recent.filter(r=>f?.desk?r.desk===f.desk:r.dimension===dimension).length;
  const repeat=cat==='Todas'?(recent*.055+(p.recent[0]&&(f?.desk?p.recent[0].desk===f.desk:p.recent[0].dimension===dimension)?.10:0)):0;
  const direct=positive.length>0||desk>0||category>0||explicit;
  const related=!direct&&(dim>0||type>0);
  const bucket=direct?'direct':related?'related':'explore';
  const fit=cfg?contextFit(x,cfg,clock):{score:0,reasons:[]};
  return {item:x,bucket,slot,score:score-repeat+fit.score,contextFit:fit,topic:positive[0]?.id||null,desk:f?.desk||null,deskAffinity:desk,type:f?.type||null,typeAffinity:type,categoryAffinity:category,explicit,exposure:f?exposure:catExposure,repeat,order:order.get(x.id)};
 });
 const primary=e=>slot==='cold'?0:e.bucket===slot?0:slot==='direct'?(e.bucket==='related'?1:2):slot==='related'?(e.bucket==='direct'?1:2):(e.bucket==='related'?1:2);
 entries.sort((a,b)=>primary(a)-primary(b)||(slot==='explore'?(a.exposure-b.exposure||b.contextFit.score-a.contextFit.score||a.repeat-b.repeat):b.score-a.score)||a.order-b.order);
 const i=currentId?entries.findIndex(x=>x.item.id===currentId):-1;
 if(i>0)entries.unshift(entries.splice(i,1)[0]);
 return entries;
}
function swipeQueue(rows,input,opts={}){return learningRank(rows,input,opts).map(e=>e.item)}
function interestReason(x,rows,input,opts={}){
 const e=learningRank(rows,input,{...opts,currentId:x.id}).find(r=>r.item.id===x.id);
 if(!e)return 'Una posibilidad para descubrir';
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
return {normalize,matches,kind,unique,ingest,select,radarMatches,describe,scoreOf,swipeDecisions,swipeProfile,swipeQueue,lifeDimension,interestFeatures,itemFeatures,learningProfile,learningRank,interestReason,contextSettings,contextClock,contextFeatures,contextFit,contextCities:CONTEXT_CITIES,contextModes:CONTEXT_MODES,contextBudgets:CONTEXT_BUDGETS};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=EdgeCore;
