/* Browser-only consent and city selection. Coordinates are never serialized. */
(function(root){'use strict';const geo=root.EdgeGeo;const key='edge.location.city.v1';
function read(){try{const v=root.localStorage.getItem(key);return geo.city(v)?v:null}catch{return null}}
function save(id,remember){try{if(id&&remember)root.localStorage.setItem(key,id);else root.localStorage.removeItem(key)}catch{/* Storage unavailable: continue in memory. */}}
function feedUrl(id){const q=new URLSearchParams({country:'MX'});if(geo.city(id))q.set('city',id);return '/api/feed?'+q.toString()}
function mount({onChange,onScope}){const host=document.querySelector('#edge-location');let active=read(),revision=0,busy=false;
 host.innerHTML=`<div class="edge-location-head"><div><strong>Tu ubicación</strong><div id="edge-location-current" class="sub"></div></div><label class="edge-scope-label">Ver oportunidades <select id="edge-scope"><option value="all">Todas las relevantes</option><option value="local">Locales</option><option value="national">Nacionales</option><option value="global">Internacionales</option></select></label></div><p class="sub">Selecciona tu ciudad para priorizar oportunidades cercanas. EDGE no envía ni guarda tus coordenadas GPS. Solo se envía tu ciudad elegida al servidor y a las fuentes que buscan por ciudad. Puedes continuar sin compartir ubicación.</p><div class="edge-location-actions"><button type="button" id="edge-detect">Usar mi ubicación</button><label class="edge-city-label" for="edge-city">Elegir ciudad<select id="edge-city"><option value="">Selecciona una ciudad</option></select></label><button type="button" class="primary" id="edge-apply">Aplicar ciudad</button><button type="button" id="edge-reset">Continuar sin ubicación</button></div><label class="edge-remember"><input type="checkbox" id="edge-remember"> Recordar solo mi ciudad en este dispositivo</label><p class="sub">Puedes quitar la ciudad aquí y revocar el permiso GPS desde los ajustes del navegador.</p><p id="edge-location-status" class="sub" role="status" aria-live="polite"></p>`;
 const $=id=>host.querySelector('#'+id);const select=$('edge-city'),check=$('edge-remember'),status=$('edge-location-status'),button=$('edge-detect');
 for(const c of [...geo.cities].sort((a,b)=>geo.label(a.id).localeCompare(geo.label(b.id),'es-MX'))){const opt=document.createElement('option');opt.value=c.id;opt.textContent=geo.label(c.id);select.append(opt)}
 select.value=active||'';check.checked=!!active;
 const describe=()=>{$('edge-location-current').textContent=active?geo.label(active):'México · sin ciudad seleccionada';$('edge-scope').querySelector('[value="local"]').textContent=active?'Mi ciudad':'Ciudades de México'};
 const cancel=()=>{revision++;busy=false;button.disabled=false};
 const apply=(id,remember)=>{cancel();active=id;save(id,remember);select.value=id||'';check.checked=!!id&&remember;$('edge-scope').value='all';describe();status.textContent=id?'Ciudad aplicada. Puedes cambiarla cuando quieras.':'Ubicación eliminada. Se mostrarán señales de México e internacionales.';onChange(active)};
 $('edge-apply').addEventListener('click',()=>{if(!geo.city(select.value)){status.textContent='Selecciona una ciudad de la lista.';return}apply(select.value,check.checked)});
 $('edge-reset').addEventListener('click',()=>apply(null,false));
 select.addEventListener('change',()=>{cancel();status.textContent=select.value?'Pulsa Aplicar ciudad para confirmar.':'Selecciona una ciudad o continúa sin ubicación.'});
 $('edge-scope').addEventListener('change',e=>onScope(e.target.value));
 button.addEventListener('click',()=>{if(busy)return;if(!root.isSecureContext||!root.navigator?.geolocation){status.textContent='La ubicación automática requiere HTTPS o localhost. Elige tu ciudad manualmente.';return}const token=++revision;busy=true;button.disabled=true;status.textContent='Si lo deseas, permite el acceso a la ubicación en el navegador.';
 const fail=err=>{if(token!==revision)return;cancel();status.textContent=err?.code===1?'No se concedió el permiso. Elige tu ciudad manualmente o continúa sin ubicación.':err?.code===3?'No se obtuvo la ubicación a tiempo. Elige tu ciudad manualmente.':'No se pudo determinar la ubicación. Elige tu ciudad manualmente.'};
 try{root.navigator.geolocation.getCurrentPosition(position=>{if(token!==revision)return;cancel();const suggested=geo.suggest(position.coords);if(!suggested){status.textContent='No se identificó una ciudad compatible con suficiente precisión. Elige una ciudad manualmente.';return}select.value=suggested;status.textContent='Ciudad aproximada: '+geo.label(suggested)+'. Confírmala con Aplicar ciudad o cámbiala.'},fail,{enableHighAccuracy:false,timeout:10000,maximumAge:0})}catch(e){fail(e)}
 });
 describe();return {get city(){return active},feedUrl:()=>feedUrl(active)};
}
root.EdgeLocation=Object.freeze({mount,feedUrl});
})(window);
