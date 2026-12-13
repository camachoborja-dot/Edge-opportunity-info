'use strict';
// Build a standalone, read-only snapshot for the owner's review. No deploy.
// The snapshot captures only public source data and never reads credentials.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
for(const key of ['BANXICO_TOKEN','EASYBROKER_API_KEY','EDGE_ALLOW_PROPERTY_PUBLICATION','TICKETMASTER_API_KEY','INEGI_TOKEN','INEGI_INDICATOR_ID','EDGE_ALLOW_EVENT_IMAGES'])delete process.env[key];
const {feed}=require('../api/feed.js');
const g=require('../public/edge-geo.js');
const samples=[null,'mx-cdmx','mx-guadalajara','mx-monterrey'];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const read=name=>fs.readFileSync(path.join(root,'public',name),'utf8');
function replaceOnce(s,from,to){if(s.split(from).length!==2)throw Error('Expected exactly one match: '+from.slice(0,60));return s.replace(from,()=>to)}
const escScript=s=>s.replace(/</g,'\\u003c');
async function main(){
 const snapshots=[];
 for(let i=0;i<samples.length;i++){const city=samples[i];const d=await feed(city);snapshots.push(d);if(i<samples.length-1)await wait(6000)}
 const merged=[...new Map(snapshots.flatMap(x=>x.items).map(x=>[x.id,x])).values()];
 if(!merged.length)throw Error('No real signals captured. Do not fabricate a snapshot.');
 let html=read('index.html');
 html=replaceOnce(html,'<link rel="stylesheet" href="./edge-location.css">','<style>'+read('edge-location.css')+' .review-note{padding:14px;background:#263b34;border:1px solid #527360;border-radius:12px;margin-bottom:12px;font-size:13px}</style>');
 html=replaceOnce(html,'<script src="./edge-geo.js"></script><script src="./edge-location.js"></script>','<script>'+read('edge-geo.js')+'</script><script>'+read('edge-location.js')+'</script>');
 const banner='<div class="review-note" role="note"><b>EDGE · revisión offline · '+snapshots[0].fetchedAt.slice(0,10)+'</b><p>'+merged.length+' señales reales únicas capturadas. Incluye México, CDMX, Guadalajara y Monterrey; otras ciudades se filtran sobre el inventario disponible. No es un feed en directo. Sin GPS en esta copia, sin envío de datos ni credenciales. Los ejemplos de Opportunity Lab siguen separados de las señales reales.</p></div>';
 html=replaceOnce(html,'<section id="edge-location" class="edge-location" aria-label="Personalizar por ubicación"></section>',banner+'<section id="edge-location" class="edge-location" aria-label="Personalizar por ubicación"></section>');
 const first=html.indexOf('let feedAbort=null,feedRevision=0;'),last=html.indexOf('const locationUI=EdgeLocation.mount',first);
 if(first<0||last<first)throw Error('Feed anchor missing');
 const code='const REVIEW_SNAPSHOT='+escScript(JSON.stringify({snapshots,items:merged}))+';\nfunction fetchFeed(){const id=locationUI.city;const sample=REVIEW_SNAPSHOT.snapshots.find(s=>s.location.city===id);state.live=EdgeGeo.rank(REVIEW_SNAPSHOT.items,id);state.statuses=(sample||REVIEW_SNAPSHOT.snapshots[0]).statuses;state.last=(sample||REVIEW_SNAPSHOT.snapshots[0]).fetchedAt;state.loading=false;state.error=state.live.length?null:"Sin señales capturadas para esta selección.";render()}\n';
 html=html.slice(0,first)+code+html.slice(last);
 html=replaceOnce(html,'render();fetchFeed();\n</script>',"document.querySelector('#edge-detect').disabled=true;document.querySelector('#edge-detect').textContent='GPS disponible en la versión web';document.querySelector('#edge-detect').title='Esta copia offline usa selección manual';document.querySelector('#refresh').textContent='↻ Ver captura';render();fetchFeed();\n</script>");
 // Strip auto-loaded third-party photos from the offline copy, keeping source links and SVG art.
 html=html.replace(/<img loading="lazy" alt="[^]*?onerror="this.style.display=\\'none\\'">/,'');
 // Compile inline scripts before publishing the file artifact.
 const vm=require('node:vm');for(const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);
 const out=path.join(root,'review-artifact');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'EDGE-experiencia-completa.html'),html);
 fs.writeFileSync(path.join(out,'LEEME.txt'),'Abre EDGE-experiencia-completa.html en Safari, Chrome o Edge. Selecciona una ciudad y pulsa Aplicar ciudad. Explora filtros, búsqueda, guardadas, Mi radar y Fuentes. Esta captura contiene '+merged.length+' señales públicas únicas; no es una conexión en vivo. GPS no se solicita en este archivo.\n');
 const summary='## EDGE review snapshot\n\n'+merged.length+' unique public signals, '+g.cities.length+' supported city choices. Offline, no deployment. Captured '+snapshots[0].fetchedAt+'.\n\n'+snapshots.map(s=>'- '+g.label(s.location.city)+': '+s.items.length+' signals').join('\n')+'\n';
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
 console.log(summary);
 // Source titles/URLs are public and are also available in the HTML artifact.
 console.log('EDGE_ITEMS_JSON '+JSON.stringify(merged.map(({id,category,title,value,source,date,url,geo})=>({id,category,title,value,source,date,url,geo}))));
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
