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
// Explicit preferences only; no sensitive profiling and no inference of purchase intent.
function swipeDecisions(input){
 const map=new Map();
 for(const x of Array.isArray(input)?input:[]){
  if(x&&typeof x.id==='string'&&x.id.length<=250&&typeof x.category==='string'&&['like','pass'].includes(x.decision)&&!map.has(x.id))map.set(x.id,{id:x.id,category:x.category,decision:x.decision,at:typeof x.at==='string'?x.at:''});
 }
 return [...map.values()].slice(0,1000);
}
function swipeProfile(input){
 const decisions=swipeDecisions(input),stats=new Map();
 for(const x of decisions){const s=stats.get(x.category)||{likes:0,passes:0};s[x.decision==='like'?'likes':'passes']++;stats.set(x.category,s)}
 return {decisions,stats,likes:decisions.filter(x=>x.decision==='like').length,passes:decisions.filter(x=>x.decision==='pass').length};
}
// Life dimensions are editorial labels, not inferred sensitive traits or new database categories.
const LIFE_DIMENSIONS={
 'Travel':'Experiencias y viajes','Luxury':'Estilo de vida','Shopping':'Dinero y consumo',
 'Money':'Dinero y consumo','Markets':'Dinero y consumo','Business':'Negocios y carrera',
 'Career':'Negocios y carrera','Startups':'Negocios y carrera','Trends':'Conocimiento e innovación',
 'Real Estate':'Activos y patrimonio','Automotive':'Activos y patrimonio','Auctions':'Activos y patrimonio',
 'Access':'Cultura y accesos','Global':'Entorno y sociedad'
};
const lifeDimension=c=>LIFE_DIMENSIONS[c]||'Otros descubrimientos';
function swipeQueue(rows,input,{interests=[],cat='Todas',q='',currentId=null}={}){
 const p=swipeProfile(input),seen=new Set(p.decisions.map(x=>x.id));
 const candidates=unique(rows).filter(x=>!seen.has(x.id)&&(cat==='Todas'||x.category===cat)&&matches(x,q));
 if(!candidates.length)return [];
 const affinity=c=>{const s=p.stats.get(c)||{likes:0,passes:0};return (s.likes-s.passes)/(s.likes+s.passes+3)+(interests.includes(c)?0.16:0)};
 const exposure=c=>{const s=p.stats.get(c)||{likes:0,passes:0};return s.likes+s.passes};
 const initial=balanced(candidates),index=new Map(initial.map((x,i)=>[x.id,i]));
 // Retain the established preference ranking, but prevent one life area dominating the recent sequence.
 // Every fourth decision still explores a less-reviewed market if candidates exist.
 const explore=p.decisions.length%4===3;
 const latest=p.decisions.slice(0,3).map(d=>lifeDimension(d.category));
 const last=latest[0]||null;
 const recentCounts=new Map();for(const d of latest)recentCounts.set(d,(recentCounts.get(d)||0)+1);
 const diversity=x=>cat==='Todas'?((lifeDimension(x.category)===last?0.45:0)+(recentCounts.get(lifeDimension(x.category))||0)*0.15):0;
 candidates.sort((a,b)=>{
  const pref=explore?exposure(a.category)-exposure(b.category):affinity(b.category)-affinity(a.category)+diversity(a)-diversity(b);
  return pref||index.get(a.id)-index.get(b.id);
 });
 const i=currentId?candidates.findIndex(x=>x.id===currentId):-1;
 if(i>0)candidates.unshift(candidates.splice(i,1)[0]);
 return candidates;
}
return {normalize,matches,kind,unique,ingest,select,radarMatches,describe,scoreOf,swipeDecisions,swipeProfile,swipeQueue,lifeDimension};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=EdgeCore;
