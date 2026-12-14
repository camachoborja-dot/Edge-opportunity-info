'use strict';
// Read-only discovery CLI. No Supabase writes, no publication, no social account access.
const W=require('../lib/edge-world-scanner.cjs'),fs=require('node:fs');
async function json(url){const r=await fetch(url,{redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}
async function run(){
 const at=new Date().toISOString(),desk=process.env.EDGE_SCOUT_DESK||Object.keys(W.desks)[Math.floor(Date.now()/3600000)%22];
 if(!Object.hasOwn(W.desks,desk))throw Error('Unknown desk');
 let previous=[];const p=process.env.EDGE_SCANNER_PREVIOUS;if(p){if(fs.statSync(p).size>5000000)throw Error('Previous snapshot too large');const j=JSON.parse(fs.readFileSync(p,'utf8'));if(!Array.isArray(j.signals))throw Error('Invalid snapshot');previous=j.signals}
 const statuses=[],rows=[];
 const tasks=[['GDELT '+desk,async()=>{const q=new URLSearchParams({query:'(Mexico OR México) '+W.desks[desk]+' (anuncio OR anuncia OR preventa OR apertura OR inscripción OR lanzamiento OR descuento OR opening OR launch OR presale)',mode:'ArtList',format:'json',maxrecords:'25',timespan:'1d',sort:'DateDesc'});const j=await json('https://api.gdeltproject.org/api/v2/doc/doc?'+q);if(!Array.isArray(j.articles))throw Error('Invalid GDELT response');return j.articles.map(x=>W.news(x,at,desk)).filter(Boolean)}]];
 if(process.env.TICKETMASTER_API_KEY)tasks.push(['Ticketmaster',async()=>{const from=new Date(Date.now()-86400000).toISOString().replace(/\.\d{3}Z$/,'Z');const base={apikey:process.env.TICKETMASTER_API_KEY,countryCode:'MX',size:'50',includeTest:'no'};const qs=[{...base,sort:'date,asc',startDateTime:from},{...base,sort:'onSaleStartDate,asc',onsaleStartDateTime:from}];const rs=await Promise.allSettled(qs.map(q=>json('https://app.ticketmaster.com/discovery/v2/events.json?'+new URLSearchParams(q))));if(rs.every(r=>r.status==='rejected'))throw Error('Provider unavailable');return rs.filter(r=>r.status==='fulfilled').flatMap(r=>(r.value._embedded?.events||[]).map(e=>W.ticket(e,at,process.env.EDGE_ALLOW_EVENT_IMAGES==='true')).filter(Boolean))}]);
 else statuses.push({source:'Ticketmaster',status:'requires_authorized_api_key'});
 const rs=await Promise.allSettled(tasks.map(t=>t[1]()));rs.forEach((r,i)=>{if(r.status==='fulfilled'){rows.push(...r.value);statuses.push({source:tasks[i][0],status:r.value.length?'ok':'empty',count:r.value.length})}else statuses.push({source:tasks[i][0],status:'unavailable'})});
 const signals=W.snapshot(rows,previous,at);process.stdout.write(JSON.stringify({version:'4.0',sourceCheckedAt:at,scope:'research_only',statuses,signals},null,2)+'\n');
}
run().catch(()=>{process.stderr.write('EDGE research scan failed; verify source settings and private snapshot.\n');process.exitCode=1});
