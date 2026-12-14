/* EDGE Radar 4.7: a dated review, never a live inventory or a publishing client. */
(() => {
  'use strict';
  const $r = id => document.getElementById(id);
  const research = JSON.parse($r('edge-research-data').textContent);
  const H = window.EdgeHorizons;
  const snapshot = research.asOfLocal;
  const temporal = {now: snapshot, timeZone: research.timezone || 'America/Mexico_City'};
  const records = research.records.filter(item => H.describe(item, temporal).eligible);
  const byId = new Map(records.map(item => [item.id, item]));
  const state = {horizon:'all', desk:'all', city:'all', query:'', actionOnly:false, savedOnly:false};
  const chosen = new Set(), selected = new Map(), plans = new Map();
  let currentDetail = null, returnFocus = null, activeDialog = false;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const safeURL = value => {try {const u=new URL(value); return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';} catch (_) {return '';}};
  const url = (base, fields) => {const u=new URL(base); Object.entries(fields).forEach(([key,value])=>u.searchParams.set(key,value)); return u.href;};
  const money = (amount,currency='MXN') => new Intl.NumberFormat('es-MX',{style:'currency',currency,maximumFractionDigits:Number.isInteger(amount)?0:2}).format(amount)+' '+currency;
  const friendly = text => String(text||'').replace(/adult_add_on/g,'adicional por adulto').replace(/person_pass/g,'pase por persona').replace(/room_offer_from/g,'tarifa de habitación desde').replace(/room_per_night/g,'habitación por noche').replace(/person_per_night/g,'persona por noche').replace(/example_item/g,'producto de ejemplo').replace(/participant/g,'participante');
  const dayDate = value => new Date(value+'T12:00:00Z');
  const fmt = (value,year=true) => H.date(value)?new Intl.DateTimeFormat('es-MX',{day:'numeric',month:'short',...(year?{year:'numeric'}:{}),timeZone:'UTC'}).format(dayDate(value)).replace(/\./g,''):'';
  const shift = (value,days) => {const date=dayDate(value); date.setUTCDate(date.getUTCDate()+days); return date.toISOString().slice(0,10);};
  const dayDiff = (a,b) => Math.round((dayDate(b)-dayDate(a))/86400000);
  const dateRange = (start,end) => !start?'Sin fecha de uso confirmada':(!end||start===end?fmt(start):fmt(start)+' – '+fmt(end));
  const iconPaths = {
    culture:'<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="16" rx="3" ry="2"/>',
    sports:'<circle cx="14" cy="4" r="2"/><path d="m8 21 4-7-4-4 4-3 4 5 4 1M3 13l4-1M5 20l4-2m3-4 4 7"/>',
    travel:'<path d="M4 8h16v13H4zM9 8V4h6v4M8 8v13m8-13v13"/>',
    food:'<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18m13-18c-3 2-4 5-4 9h4m0-9v18"/>',
    nature:'<path d="M20 3C9 3 3 7 4 14c1 7 14 8 16-11ZM5 20 16 8"/>',
    learning:'<path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v6l6 3 6-3v-6m4-2v6"/>',
    hobbies:'<path d="m4 16 12-12 4 4L8 20l-5 1 1-5ZM14 6l4 4"/>',
    family:'<circle cx="8" cy="6" r="3"/><circle cx="17" cy="8" r="2"/><path d="M2 21v-5a6 6 0 0 1 12 0v5m1-8a4 4 0 0 1 7 3v5"/>',
    technology:'<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 18h4M9 5h6"/>',
    home:'<path d="m3 11 9-8 9 8M5 10v11h14V10m-9 11v-7h4v7"/>',
    pets:'<ellipse cx="6" cy="7" rx="2" ry="3"/><ellipse cx="18" cy="7" rx="2" ry="3"/><ellipse cx="11" cy="5" rx="2" ry="3"/><path d="M4 18c-1-4 4-7 8-7s9 3 8 7-6 1-8 1-7 3-8-1Z"/>',
    map:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    bookmark:'<path d="M6 3h12v18l-6-4-6 4V3Z"/>',
    arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',
    external:'<path d="M14 3h7v7m0-7L10 14M10 5H4v16h16v-6"/>',
    ticket:'<path d="M3 7h18v4a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7Zm12 0v3m0 4v4"/>',
    bed:'<path d="M3 20V5m18 15V11a3 3 0 0 0-3-3H8v9M3 16h18M5 10h3"/>',
    plane:'<path d="m22 2-8 20-3-9-9-3L22 2Zm0 0L11 13"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M7 3v4m10-4v4M7 14h3m4 0h3m-10 3h3"/>',
    globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-4 4-4 14 0 18m0-18c4 4 4 14 0 18"/>'
  };
  const svg = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(iconPaths[name]||iconPaths.calendar)+'</svg>';
  const deskLabels={culture:'Música y cultura',sports:'Deporte',travel:'Hoteles y escapadas',food:'Comer y celebrar',nature:'Naturaleza',learning:'Aprender',hobbies:'Crear y practicar',family:'En familia',technology:'Tecnología',home:'Hogar',pets:'Mascotas'};
  const cityLabels={cdmx:'Ciudad de México',monterrey:'Monterrey',guadalajara:'Guadalajara / Zapopan',amatitan:'Amatitán, Jalisco',tamul:'Tamul, San Luis Potosí',tequesquitengo:'Tequesquitengo, Morelos',tlaltizapan:'Tlaltizapán, Morelos',acapulco:'Acapulco','playa-del-carmen':'Playa del Carmen','cabo-san-lucas':'Cabo San Lucas',oaxtepec:'Oaxtepec',michoacan:'Michoacán','estado-de-mexico':'Estado de México','bahia-de-banderas':'Bahía de Banderas','puerto-vallarta':'Puerto Vallarta',national:'México · varios destinos','Mexico-multiple':'México · varios destinos','online-mexico':'En línea',multiple:'Varios destinos'};
  const horizonDefs=[['all','Todo','Fechas de uso'],['short','Corto','0–30 días'],['medium','Medio','31–90 días'],['long','Largo','91 días o más'],['undated','Sin fecha','Uso por confirmar']];
  if(records.some(x=>H.matches(x,'evergreen',temporal)))horizonDefs.push(['evergreen','Permanente','Sin periodo fijo']);
  const digital = item => item.scope==='digital'||item.city==='online-mexico';
  const cityName = key => cityLabels[key] || key.replace(/-/g,' ').replace(/^./,s=>s.toUpperCase());
  const cityKeys = item => digital(item)?['online-mexico']:[...new Set([...(item.cities||[]),...((item.occurrences||[]).map(x=>x.city)),item.city].filter(Boolean).filter(x=>x!=='multiple').map(x=>x==='Mexico-multiple'?'national':x))];
  const actualCity = item => !['multiple','national','Mexico-multiple','online-mexico'].includes(item.city)&&item.city?item.city:null;
  const recordPlace = item => digital(item)?'En línea':actualCity(item)?cityName(item.city):(item.cityName||cityKeys(item).map(cityName).join(' / '));
  const rawOptions = item => (item.occurrences||[]).map((occurrence,index)=>({occurrence,key:String(index)})).sort((a,b)=>(a.occurrence.startsOn||'').localeCompare(b.occurrence.startsOn||'')||(a.occurrence.time||'').localeCompare(b.occurrence.time||''));
  function merged(item,entry){
    if(!entry)return {...item};
    const copy={...item,...entry.occurrence};
    delete copy.occurrences;delete copy.performances;delete copy.eventDates;
    copy.id=item.id;copy.city=entry.occurrence.city||item.city;copy._occurrenceKey=entry.key;
    if(entry.occurrence.city)copy.cities=[entry.occurrence.city];
    copy._selectedPrice=entry.occurrence.priceText||null;
    if(entry.occurrence.price&&entry.occurrence.price.amount!=null&&!entry.occurrence.priceText)copy._selectedPrice=money(entry.occurrence.price.amount,entry.occurrence.price.currency)+(entry.occurrence.price.unit?' · '+entry.occurrence.price.unit:'');
    copy._occurrenceConditions=entry.occurrence.conditions||null;
    return copy;
  }
  function selection(item,forceKey){
    const entries=rawOptions(item);if(!entries.length)return {item:{...item},key:null,entries};
    const candidate=entries.find(e=>e.key===(forceKey??selected.get(item.id)));
    const fits=e=>(state.city==='all'||cityKeys(merged(item,e)).includes(state.city))&&(state.horizon==='all'||H.matches(merged(item,e),state.horizon,temporal));
    const picked=(forceKey!==undefined&&candidate)?candidate:(candidate&&fits(candidate)?candidate:entries.find(fits)||entries[0]);
    selected.set(item.id,picked.key);return {item:merged(item,picked),key:picked.key,entries};
  }
  function planText(item){
    const t=H.describe(item,temporal);
    if(t.derivedStart)return 'Desde la compra · hasta '+fmt(t.endsOn);
    if(t.horizon==='evergreen')return 'Permanente · consulta disponibilidad';
    if(!t.startsOn)return 'Sin fecha de uso confirmada';
    return dateRange(t.startsOn,t.endsOn)+(item.time?' · '+item.time:'');
  }
  function actionText(item){
    const a=H.describe(item,temporal).action;
    if(item.actionBefore)return 'Antes del '+fmt(item.actionBefore);
    if(a.state==='upcoming'&&a.opensOn)return 'Abre el '+fmt(a.opensOn);
    if(a.state==='closed')return 'Plazo cerrado · '+fmt(a.closesOn);
    if(a.closesOn)return (item.actionWindow?.deadlineScope==='campaign'?'Campaña hasta ':'Hasta ')+fmt(a.closesOn);
    if(a.opensOn)return 'Desde '+fmt(a.opensOn)+' · cierre sin confirmar';
    return 'Sin plazo confirmado';
  }
  function actionDetail(item){
    if(item.actionNote)return item.actionNote;
    const a=H.describe(item,temporal).action;
    if(a.closesAt){try{return 'Hora de cierre: '+new Intl.DateTimeFormat('es-MX',{hour:'2-digit',minute:'2-digit',timeZone:temporal.timeZone}).format(new Date(a.closesAt))+' · hora de Ciudad de México.';}catch(_){}}
    const kinds={price_stage:'Plazo de la tarifa publicada.',booking:'Ventana de reserva.',registration:'Ventana de inscripción.',purchase:'Ventana de compra.'};
    return kinds[a.kind]||'La fecha del evento no implica un cierre de venta.';
  }
  function timing(item,aggregate){
    const n=aggregate?.occurrences?.length||0;
    const subtitle=n>1?(n+' fechas o ventanas · selecciona una'):(H.describe(item,temporal).derivedStart?'Periodo condicionado a la fecha de compra.':digital(item)?'Curso o actividad en línea.':'Fecha o periodo de la experiencia.');
    return '<div class="radar-timing"><div><small>Cuándo vivirlo / usarlo</small><strong data-radar-plan-date>'+escape(planText(item))+'</strong><p>'+escape(subtitle)+'</p></div><div><small>Compra o registro</small><strong data-radar-action-date>'+escape(actionText(item))+'</strong><p>'+escape(actionDetail(item))+'</p></div></div>';
  }
  function value(item){return friendly(item._selectedPrice||item.value||(item.price?.amount!=null?money(item.price.amount,item.price.currency):'Precio por confirmar en la fuente'));}
  function tags(item){const t=H.describe(item,temporal);return '<div class="radar-time-tags">'+t.horizons.map(h=>'<span>'+escape(H.labels[h])+'</span>').join('')+(t.actNow?'<span class="decision">Plazo en próximos 30 días</span>':'')+'</div>';}
  const directLink = (href,label,cls='radar-direct') => safeURL(href)?'<a class="'+cls+'" href="'+escape(safeURL(href))+'" target="_blank" rel="noopener noreferrer">'+escape(label)+svg('external')+'</a>':'';
  function baseMatch(item){
    return (state.desk==='all'||item.desk===state.desk)&&(state.city==='all'||cityKeys(item).includes(state.city))&&(!state.actionOnly||H.matches(item,'act_now',temporal))&&(!state.savedOnly||chosen.has(item.id))&&(!state.query||normal([item.title,item.why,item.cityName,item.source,deskLabels[item.desk],...(item.tags||[])].join(' ')).includes(normal(state.query)));
  }
  function interleave(items){
    const queues=['short','medium','long','undated','evergreen'].map(h=>items.filter(x=>H.describe(x,temporal).horizon===h).sort((a,b)=>Number(H.describe(b,temporal).actNow)-Number(H.describe(a,temporal).actNow)||(H.describe(a,temporal).nextOn||'9999').localeCompare(H.describe(b,temporal).nextOn||'9999')));
    const result=[];let lastDesk='';
    while(queues.some(q=>q.length)){for(const q of queues){if(!q.length)continue;const i=Math.max(0,q.findIndex(x=>x.desk!==lastDesk));const [item]=q.splice(i,1);result.push(item);lastDesk=item.desk;}}
    return result;
  }
  function card(item){
    const current=selection(item).item;const val=value(current);const place=recordPlace(current)+(current.venue?' · '+current.venue:'');
    return '<article class="radar-card" data-record="'+escape(item.id)+'"><div class="radar-card-top"><span class="radar-desk-tag">'+svg(item.desk)+escape(deskLabels[item.desk]||item.desk)+'</span><button class="radar-bookmark '+(chosen.has(item.id)?'saved':'')+'" data-radar-save="'+escape(item.id)+'" aria-pressed="'+chosen.has(item.id)+'" aria-label="'+escape((chosen.has(item.id)?'Quitar de elegidas: ':'Guardar: ')+item.title)+'">'+svg('bookmark')+'</button></div><h3>'+escape(item.title)+'</h3><p class="radar-card-location">'+svg('map')+escape(place)+'</p>'+tags(item)+timing(current,item)+'<p class="radar-card-value '+(val.length>65?'long':'')+'">'+escape(val)+'</p><p class="radar-card-why">'+escape(item.why)+'</p><details><summary>Condiciones y alcance</summary><p>'+escape(current._occurrenceConditions||item.conditions)+'</p>'+(item.dateNote?'<p>'+escape(item.dateNote)+'</p>':'')+'</details><div class="radar-card-actions"><button class="radar-open" data-radar-open="'+escape(item.id)+'">Ver opciones '+svg('arrow')+'</button>'+directLink(current.url,'Fuente')+'</div><div class="radar-card-source"><span>'+escape(item.source)+'</span><span>'+(item.stagedPrivately?'En revisión editorial':'Hallazgo por revisar')+'</span></div></article>';
  }
  function render(){
    const base=records.filter(baseMatch);const filtered=interleave(base.filter(x=>H.matches(x,state.horizon,temporal)));
    $r('radarHorizons').innerHTML=horizonDefs.map(([id,label,range])=>'<button data-radar-horizon="'+id+'" class="'+(state.horizon===id?'active':'')+'" aria-pressed="'+(state.horizon===id)+'"><div>'+label+'<small>'+range+'</small></div><span>'+base.filter(x=>H.matches(x,id,temporal)).length+'</span></button>').join('');
    $r('radarResults').innerHTML=filtered.length?filtered.map(card).join(''):'<div class="radar-no-results"><h3>Abre un poco el radar</h3><p>No hay hallazgos que coincidan con esta combinación de filtros. Puedes ampliar el destino, el plazo o la categoría.</p><button data-radar-reset>Ver todos los hallazgos</button></div>';
    $r('radarResultsTitle').textContent=state.savedOnly?'Mis elegidas':state.horizon==='all'?'Todos los hallazgos':H.labels[state.horizon];
    $r('radarResultsCount').textContent=filtered.length+' de '+records.length+' hallazgos de esta ronda'+(state.actionOnly?' · con un plazo explícito próximo':'');
    $r('radarSavedCount').textContent=chosen.size;$r('radarSavedOnly').setAttribute('aria-pressed',state.savedOnly);
  }
  function reset(){Object.assign(state,{horizon:'all',desk:'all',city:'all',query:'',actionOnly:false,savedOnly:false});$r('radarSearch').value='';$r('radarDesk').value='all';$r('radarCity').value='all';$r('radarActionOnly').checked=false;render();}
  function showModal(html,title='EDGE / RADAR DE HALLAZGOS'){
    const overlay=$r('overlay');if(!activeDialog)returnFocus=document.activeElement;
    activeDialog=true;overlay.classList.add('radar-dialog','open');overlay.querySelector('.sheet-title small').textContent=title;
    $r('body').innerHTML=html;overlay.querySelector('.panel').scrollTop=0;$r('close').focus();
  }
  function closeModal(){
    const overlay=$r('overlay');overlay.classList.remove('open','radar-dialog');overlay.querySelector('.sheet-title small').textContent='EDGE / TUS POSIBILIDADES';
    if(activeDialog&&returnFocus?.isConnected)returnFocus.focus();activeDialog=false;currentDetail=null;
  }
  function setView(view){closeModal();document.body.classList.toggle('radar-mode',view==='radar');$r('radarView').hidden=view!=='radar';$r('swipeView').hidden=view!=='swipe';document.querySelectorAll('[data-app-view]').forEach(button=>{button.classList.toggle('active',button.dataset.appView===view);if(button.tagName==='BUTTON')button.setAttribute('aria-pressed',button.dataset.appView===view);});window.scrollTo({top:0,behavior:'instant'});}
  function optionLabel(item,entry){const o=entry.occurrence;return [o.label||o.name||o.variant, dateRange(o.startsOn,o.endsOn),o.time,o.city?cityName(o.city):'',o.priceText].filter(Boolean).join(' · ');}
  function sourceLinks(item){
    const urls=[item.url,...(item.sources||[]).map(x=>x.url),...(item.directExtraction||[]).filter(x=>x.status==='extracted').map(x=>x.url)];
    return [...new Set(urls.map(safeURL).filter(Boolean))].map((href,index)=>'<a href="'+escape(href)+'" target="_blank" rel="noopener noreferrer"><span>'+(index===0?'Fuente principal · ':'Fuente complementaria · ')+escape(new URL(href).hostname.replace(/^www\./,''))+'</span><span aria-hidden="true">↗</span></a>').join('');
  }
  function pricesTable(item){
    const steps=item.priceSteps||[];let out='';
    if(steps.length)out+='<h3 class="radar-section-title">Etapas de precio en la fuente</h3><table class="radar-price-table"><thead><tr><th>Precio</th><th>Plazo de compra</th></tr></thead><tbody>'+steps.map((step,index)=>{const from=step.from||step.opensOn,through=step.through||step.closesOn;return '<tr'+(index===0?' class="current"':'')+'><td>'+escape(money(step.amount,step.currency||item.price?.currency||'MXN'))+'</td><td>'+escape((from?'Desde '+fmt(from)+' · ':'')+(through?'hasta '+fmt(through):step.label||'Consulta la fuente'))+(step.conditional?'<br>'+escape(step.conditional):'')+'</td></tr>';}).join('')+'</tbody></table>';
    const options=item.priceOptions||item.price?.variants||item.variants||[];
    if(options.length)out+='<h3 class="radar-section-title">Modalidades publicadas</h3><table class="radar-price-table"><thead><tr><th>Opción</th><th>Precio o beneficio</th></tr></thead><tbody>'+options.map(o=>'<tr><td>'+escape(o.name||o.label||o.plan||o.variant||'Consultar modalidad')+'</td><td>'+escape(o.amount!=null?money(o.amount,o.currency||'MXN'):o.from!=null?'Desde '+money(o.from,o.currency||'MXN'):o.value||o.benefit||'Consultar fuente')+(o.includesFees===false?' · más cargos':'')+(o.unit?'<br>'+escape(friendly(o.unit)):'')+'</td></tr>').join('')+'</tbody></table>';
    const incomplete=(item.serviceEvidence?.windows||[]).filter(x=>!x.startsOn&&x.endsOn);
    if(incomplete.length)out+='<p class="radar-date-note">'+escape(incomplete.map(x=>(x.variant||'Otra modalidad')+': uso anunciado hasta '+fmt(x.endsOn)+', inicio pendiente de confirmar. '+(x.benefit||'')).join(' '))+'</p>';
    return out;
  }
  function actionButton(icon,label,sub,href,attributes=''){
    const content=svg(icon)+'<strong>'+escape(label)+'</strong><small>'+escape(sub)+'</small>';
    return href?'<a class="radar-detail-action '+(icon==='ticket'?'primary':'')+'" href="'+escape(safeURL(href))+'" target="_blank" rel="noopener noreferrer" '+attributes+'>'+content+'</a>':'<button class="radar-detail-action" '+attributes+'>'+content+'</button>';
  }
  function primaryLabel(item){return item.desk==='travel'?'Hotel / oferta':digital(item)?'Inscripción':item.kind==='goods'?'Ver producto':item.kind==='season'||item.kind==='pass_validity'?'Fuente oficial':item.desk==='sports'?'Inscripción':'Entradas';}
  function travelMode(item){
    if(digital(item)||['technology','home','pets'].includes(item.desk))return 'none';
    const t=H.describe(item,temporal);if(!actualCity(item))return 'destination';
    if(!t.startsOn)return 'unknown';
    if(item.desk==='travel')return 'stay';
    if(t.derivedStart||item.kind==='season'||dayDiff(t.startsOn,t.endsOn)>7)return 'visit';
    return 'fixed';
  }
  function plannedTrip(item,mode){
    const t=H.describe(item,temporal);const entry=plans.get(item.id+':'+(item._occurrenceKey??'base'))||{};
    if(mode==='fixed')return {city:item.city,from:shift(t.startsOn,-1)<snapshot?snapshot:shift(t.startsOn,-1),to:shift(t.endsOn,1),attendance:t.startsOn,suggested:true};
    if(mode==='visit'){
      if(!entry.visit)return {error:'',missing:true};
      const blocked=[...(item.excludedDates||[]),...(item.serviceEvidence?.excludedDates||[])];
      if(!H.date(entry.visit)||entry.visit<snapshot||entry.visit<t.startsOn||entry.visit>t.endsOn||blocked.includes(entry.visit))return {error:'Ese día no está incluido en la ventana seleccionada. Elige otra fecha.',missing:true};
      return {city:item.city,from:shift(entry.visit,-1)<snapshot?snapshot:shift(entry.visit,-1),to:shift(entry.visit,1),attendance:entry.visit,suggested:true};
    }
    if(mode==='stay'){
      if(!entry.from||!entry.to)return {error:'',missing:true};
      if(!H.date(entry.from)||!H.date(entry.to)||entry.from<snapshot||entry.from<t.startsOn||entry.to<=entry.from||entry.to>t.endsOn)return {error:'Revisa entrada y salida: deben estar dentro de la ventana y la salida debe ser posterior.',missing:true};
      const excluded=item.serviceEvidence?.benefitExclusions||[];
      if(excluded.some(x=>entry.from>=x.startsOn&&entry.from<=x.endsOn))return {error:'Los beneficios de esta campaña excluyen esa fecha de llegada. Elige otra fecha o consulta una tarifa sin la promoción.',missing:true};
      return {city:item.city,from:entry.from,to:entry.to,attendance:entry.from,suggested:false};
    }
    return {missing:true};
  }
  function travelSection(item){
    const t=H.describe(item,temporal);const mode=travelMode(item);const entry=plans.get(item.id+':'+(item._occurrenceKey??'base'))||{};
    let fields='';
    if(mode==='visit')fields='<p class="radar-plan-hint">Es una temporada o periodo de uso. Elige el día que quieres visitar; el horario y el acceso se confirman en la fuente.</p><div class="radar-plan-fields"><label>Día de visita<input type="date" data-radar-plan="visit" value="'+escape(entry.visit||'')+'" min="'+(t.startsOn<snapshot?snapshot:t.startsOn)+'" max="'+t.endsOn+'"></label></div>';
    if(mode==='stay')fields='<p class="radar-plan-hint">El periodo de la promoción no es una reserva. Elige tus fechas de estancia para abrir búsquedas con esas fechas.</p><div class="radar-plan-fields"><label>Entrada<input type="date" data-radar-plan="from" value="'+escape(entry.from||'')+'" min="'+(t.startsOn<snapshot?snapshot:t.startsOn)+'" max="'+t.endsOn+'"></label><label>Salida<input type="date" data-radar-plan="to" value="'+escape(entry.to||'')+'" min="'+(t.startsOn<snapshot?snapshot:t.startsOn)+'" max="'+t.endsOn+'"></label></div>';
    if(mode==='destination'||mode==='unknown')fields='<p class="radar-plan-hint">'+(digital(item)?'Actividad en línea.':mode==='destination'?'Elige primero el destino o establecimiento participante en la fuente. No hay una estancia seleccionada.':'La fecha de uso todavía requiere confirmación. Elige destino y estancia en el proveedor.')+'</p>';
    return '<h3 class="radar-section-title">Arma tu plan</h3>'+fields+'<div id="radarTravelActions"></div>';
  }
  function renderTravelActions(item){
    const target=$r('radarTravelActions');if(!target)return;
    const mode=travelMode(item),trip=plannedTrip(item,mode);let actions=actionButton('ticket',primaryLabel(item),item.desk==='travel'?'Campaña del proveedor':'Consulta precio y acceso',item.url,'data-radar-primary');
    if(!trip.missing&&trip.city){
      const destination=cityName(trip.city)+', México';
      actions+=actionButton('bed','Hoteles','Booking · '+fmt(trip.from,false)+' – '+fmt(trip.to,false),url('https://www.booking.com/searchresults.es-mx.html',{ss:destination,checkin:trip.from,checkout:trip.to}),'data-radar-booking');
      actions+=actionButton('home','Airbnb','Alojamiento · mismas fechas',url('https://www.airbnb.mx/s/'+encodeURIComponent(destination.replace(/ /g,'-'))+'/homes',{query:destination,checkin:trip.from,checkout:trip.to}),'data-radar-airbnb');
      actions+=actionButton('calendar','Qué hacer','En '+cityName(trip.city)+' esos días',null,'data-radar-agenda="'+escape(item.id)+'"');
      actions+=actionButton('plane','Vuelos','Elige origen y compara',url('https://www.google.com/travel/flights',{q:'Vuelos a '+cityName(trip.city)+' ida '+trip.from+' vuelta '+trip.to}),'data-radar-flights');
      actions+=actionButton('map','Cómo llegar',item.venue||cityName(trip.city),url('https://www.google.com/maps/search/',{api:'1',query:(item.venue?item.venue+', ':'')+destination}));
    }else if(mode==='none'){
      actions+=actionButton(item.desk==='learning'||item.desk==='hobbies'?'learning':item.desk,'Condiciones','Revisa la ficha del proveedor',item.url);
    }
    target.innerHTML=(trip.error?'<p class="radar-plan-error" role="alert">'+escape(trip.error)+'</p>':'')+'<div class="radar-detail-actions">'+actions+'</div>'+(!trip.missing?'<p class="radar-plan-hint">'+escape((trip.suggested?'Estancia sugerida para este plan: ':'Estancia elegida: ')+dateRange(trip.from,trip.to)+'. Los enlaces abren búsquedas; no son una cotización ni garantizan disponibilidad.')+'</p>':'');
  }
  function showDetail(id,key){
    const parent=byId.get(id);if(!parent)return;
    const pick=selection(parent,key);const item=pick.item;currentDetail=item;
    const selector=pick.entries.length>1?'<label class="radar-selector"><span>'+escape(parent.desk==='travel'?'Elige hotel o modalidad':'Elige ciudad, fecha o función')+'</span><select id="radarOccurrence" aria-label="Ciudad, fecha o función">'+pick.entries.map(entry=>'<option value="'+entry.key+'" '+(entry.key===pick.key?'selected':'')+'>'+escape(optionLabel(parent,entry))+'</option>').join('')+'</select></label>':'';
    const val=value(item);const detail='<div class="radar-detail-head"><p class="radar-desk-tag">'+svg(item.desk)+escape(deskLabels[item.desk])+'</p><h2>'+escape(parent.title)+'</h2><p class="radar-card-location">'+svg('map')+escape(recordPlace(item)+(item.venue?' · '+item.venue:''))+'</p>'+selector+'<p class="radar-card-value '+(val.length>65?'long':'')+'" data-radar-selected-price>'+escape(val)+'</p><p class="radar-card-why">'+escape(item.why)+'</p></div>'+tags(item)+'<div class="radar-detail-dates">'+timing(item)+(item.dateNote?'<p class="radar-date-note">'+escape(item.dateNote)+'</p>':'')+(item.actionNote?'<p class="radar-date-note emphasis">'+escape(item.actionNote)+'</p>':'')+'</div>'+travelSection(item)+'<h3 class="radar-section-title">Condiciones que conviene revisar</h3><div class="radar-conditions-box radar-detail-copy">'+(item._occurrenceConditions?'<p><strong>Esta función: </strong>'+escape(item._occurrenceConditions)+'</p>':'')+'<p>'+escape(parent.conditions)+'</p>'+(item.benefit?'<p>'+escape(item.benefit)+'</p>':'')+'</div>'+pricesTable(parent)+'<h3 class="radar-section-title">Ir a la evidencia</h3><div class="radar-source-links">'+sourceLinks(item)+'</div><p class="radar-detail-review">Corte: '+escape(fmt(snapshot))+' · '+escape(item.source)+'. Hallazgo de investigación pendiente de revisión para el feed. No se comprobaron existencias, aforo ni precio final en una compra.</p>';
    showModal(detail);renderTravelActions(item);
  }
  function showAgenda(){
    if(!currentDetail)return;const original=currentDetail;const trip=plannedTrip(original,travelMode(original));if(trip.missing)return;
    const found=[];
    for(const candidate of records){
      if(candidate.id===original.id||digital(candidate)||['travel','technology','home','pets','learning'].includes(candidate.desk))continue;
      const entries=rawOptions(candidate);const all=entries.length?entries:[{key:null,occurrence:null}];
      for(const entry of all){const item=entry.occurrence?merged(candidate,entry):candidate;const t=H.describe(item,temporal);if(item.city!==trip.city||!t.startsOn||t.derivedStart||t.endsOn<trip.from||t.startsOn>trip.to)continue;
        if((item.excludedDates||[]).includes(trip.attendance)&&t.startsOn!==t.endsOn)continue;
        found.push({item,key:entry.key,date:t.startsOn>trip.from?t.startsOn:trip.from});
      }
    }
    found.sort((a,b)=>a.date.localeCompare(b.date)||(a.item.time||'').localeCompare(b.item.time||''));
    const html='<button class="radar-sheet-back" data-radar-open="'+escape(original.id)+'" data-radar-key="'+escape(original._occurrenceKey??'')+'">← Volver al plan</button><div class="radar-detail-head"><p class="radar-desk-tag">'+svg('calendar')+'AGENDA PARA TUS FECHAS</p><h2>'+escape(cityName(trip.city))+'</h2><p class="radar-card-why">'+escape(dateRange(trip.from,trip.to))+'. Solo aparecen planes del mismo destino que coinciden con esta ventana.</p></div>'+(!found.length?'<p class="radar-plan-hint">Esta ronda no contiene otros planes fechados para ese destino y esos días. Puedes consultar una búsqueda con las fechas exactas.</p>':found.map(({item,key})=>'<button class="radar-agenda-row" style="width:100%;text-align:left" data-radar-open="'+escape(item.id)+'" '+(key!==null?'data-radar-key="'+escape(key)+'"':'')+'><strong>'+escape(item.title)+'</strong><small>'+escape(planText(item))+'</small><small>'+escape(value(item))+'</small></button>').join(''))+directLink(url('https://www.google.com/search',{q:'Qué hacer '+cityName(trip.city)+' del '+trip.from+' al '+trip.to}),'Buscar más para estas fechas')+'<p class="radar-detail-review">Coincidencia de calendario, no confirmación de cupo. Las temporadas amplias requieren elegir día y confirmar horario con el proveedor.</p>';
    showModal(html,'EDGE / AGENDA EN TUS FECHAS');
  }
  function showCoverage(){
    const s=research.summary||{};const statusLabels={extracted:'Texto recuperado',no_dated_evidence:'Sin evidencia fechada',access_restricted:'Acceso restringido',fetch_error:'Error de lectura',manual_only:'Revisión manual',robots_disallowed:'Extracción no permitida',robots_unavailable:'Permisos no confirmados'};
    const metrics=[[records.length,'hallazgos en esta ronda'],[s.uniquePageTargets,'URLs consideradas'],[s.pagesFetched,'páginas recuperadas'],[s.sourceHosts,'sitios considerados'],[s.carteleraRowsRead,'filas de Cartelera leídas'],[s.privateCandidatesCreatedThisRun||0,'en revisión editorial privada']];
    showModal('<div class="radar-detail-head"><p class="radar-desk-tag">'+svg('globe')+'COBERTURA Y EVIDENCIA</p><h2>Lo que sí se consultó</h2><p class="radar-card-why">Corte '+escape(fmt(snapshot))+'. Las fuentes que no permitieron extraer contenido quedan identificadas. Esta ronda no publicó automáticamente ningún hallazgo.</p></div><div class="radar-coverage-grid">'+metrics.map(([n,label])=>'<div><b>'+escape(n)+'</b><span>'+escape(label)+'</span></div>').join('')+'</div><p class="radar-detail-copy">Los hallazgos agrupan funciones, tarifas y variantes de una misma experiencia o campaña. Los '+escape(research.leads?.length||0)+' indicios siguientes necesitan comprobaciones adicionales y no se suman al Radar.</p><details class="radar-leads-list"><summary>Indicios todavía por comprobar</summary>'+(research.leads||[]).map(lead=>'<div><strong>'+escape(lead.title)+'</strong><p>'+escape(lead.conditions||lead.reason||lead.whyNow||'Pendiente de comprobación.')+'</p>'+directLink(lead.url,'Consultar indicio')+'</div>').join('')+'</details><h3 class="radar-section-title">Lecturas y límites de acceso</h3>'+(research.sourceLedger||[]).map(source=>'<div class="radar-source-row"><div><a href="'+escape(safeURL(source.url))+'" target="_blank" rel="noopener noreferrer">'+escape(source.source||new URL(source.url).hostname)+'</a><small>'+escape(new URL(source.url).hostname+new URL(source.url).pathname)+'</small></div><span class="radar-source-status '+(source.status==='extracted'?'':'blocked')+'">'+escape(statusLabels[source.status]||source.status)+'</span></div>').join(''));
  }
  $r('radarTabCount').textContent=records.length;$r('radarTotal').textContent=records.length;$r('radarHosts').textContent=research.summary.sourceHosts;$r('radarSnapshotDate').textContent=fmt(snapshot);
  Object.keys(deskLabels).filter(desk=>records.some(x=>x.desk===desk)).forEach(desk=>$r('radarDesk').add(new Option(deskLabels[desk],desk)));
  [...new Set(records.flatMap(cityKeys))].sort((a,b)=>cityName(a).localeCompare(cityName(b),'es')).forEach(city=>$r('radarCity').add(new Option(cityName(city),city)));
  $r('radarSearch').addEventListener('input',e=>{state.query=e.target.value;render();});
  $r('radarDesk').addEventListener('change',e=>{state.desk=e.target.value;render();});
  $r('radarCity').addEventListener('change',e=>{state.city=e.target.value;render();});
  $r('radarActionOnly').addEventListener('change',e=>{state.actionOnly=e.target.checked;render();});
  $r('radarSavedOnly').addEventListener('click',()=>{state.savedOnly=!state.savedOnly;render();});
  $r('radarReset').addEventListener('click',reset);$r('radarCoverage').addEventListener('click',showCoverage);
  document.addEventListener('click',event=>{
    const target=event.target.closest('button,a');if(!target)return;
    if(target.hasAttribute('data-app-view')){event.preventDefault();setView(target.dataset.appView);}
    if(target.hasAttribute('data-radar-reset'))reset();
    if(target.hasAttribute('data-radar-horizon')){state.horizon=target.dataset.radarHorizon;render();}
    if(target.hasAttribute('data-radar-save')){const id=target.dataset.radarSave;chosen.has(id)?chosen.delete(id):chosen.add(id);render();}
    if(target.hasAttribute('data-radar-open'))showDetail(target.dataset.radarOpen,target.dataset.radarKey||undefined);
    if(target.hasAttribute('data-radar-agenda'))showAgenda();
  });
  $r('body').addEventListener('change',event=>{
    if(event.target.id==='radarOccurrence'&&currentDetail){showDetail(currentDetail.id,event.target.value);$r('radarOccurrence')?.focus();}
    const field=event.target.dataset.radarPlan;
    if(field&&currentDetail){const key=currentDetail.id+':'+(currentDetail._occurrenceKey??'base');const entry=plans.get(key)||{};entry[field]=event.target.value;plans.set(key,entry);renderTravelActions(currentDetail);}
  });
  $r('close').addEventListener('click',closeModal);$r('overlay').addEventListener('click',event=>{if(event.target===$r('overlay'))closeModal();});
  document.addEventListener('keydown',event=>{
    if(!activeDialog)return;
    if(event.key==='Escape')closeModal();
    if(event.key==='Tab'){
      const focusable=[...$r('overlay').querySelectorAll('button,a[href],select,input,[tabindex="0"]')].filter(x=>x.getClientRects().length&&!x.disabled);const first=focusable[0],last=focusable[focusable.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    }
  });
  render();
})();
