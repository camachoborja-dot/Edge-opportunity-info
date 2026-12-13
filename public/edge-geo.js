/* Shared city catalog and geographic classification. No network or storage. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.EdgeGeo=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
// City centers are approximate, not municipal boundaries. Radius is a conservative
// discovery hint only; the person must confirm the suggested city.
const rows=[
['cdmx','Ciudad de México','Ciudad de México',19.4326,-99.1332,25,['CDMX','Mexico City','Distrito Federal','Ciudad de Mexico','DF','D.F.']],
['guadalajara','Guadalajara','Jalisco',20.6597,-103.3496,24,['Zapopan','Tlaquepaque','Tonalá, Jalisco','Tlajomulco']],
['monterrey','Monterrey','Nuevo León',25.6866,-100.3161,25,['San Pedro Garza García','San Nicolás de los Garza','Apodaca','Santa Catarina, Nuevo León']],
['puebla','Puebla','Puebla',19.0414,-98.2063,20,['Puebla de Zaragoza','San Andrés Cholula','San Pedro Cholula']],
['queretaro','Querétaro','Querétaro',20.5888,-100.3899,20,['Santiago de Querétaro','Corregidora']],
['merida','Mérida','Yucatán',20.9674,-89.5926,20,[]],
['tijuana','Tijuana','Baja California',32.5149,-117.0382,20,[]],
['cancun','Cancún','Quintana Roo',21.1619,-86.8515,18,[]],
['aguascalientes','Aguascalientes','Aguascalientes',21.8853,-102.2916,18,[]],
['mexicali','Mexicali','Baja California',32.6245,-115.4523,18,[]],
['la-paz','La Paz','Baja California Sur',24.1426,-110.3128,15,[]],
['campeche','Campeche','Campeche',19.8301,-90.5349,15,['San Francisco de Campeche']],
['saltillo','Saltillo','Coahuila',25.438,-100.9737,18,[]],
['colima','Colima','Colima',19.2452,-103.7241,12,[]],
['tuxtla','Tuxtla Gutiérrez','Chiapas',16.7516,-93.1029,16,['Tuxtla']],
['chihuahua','Chihuahua','Chihuahua',28.6353,-106.0889,20,[]],
['durango','Durango','Durango',24.0277,-104.6532,17,['Victoria de Durango']],
['guanajuato','Guanajuato','Guanajuato',21.019,-101.2574,12,[]],
['chilpancingo','Chilpancingo','Guerrero',17.5515,-99.5006,12,['Chilpancingo de los Bravo']],
['pachuca','Pachuca','Hidalgo',20.1011,-98.7591,15,['Pachuca de Soto']],
['toluca','Toluca','Estado de México',19.2826,-99.6557,18,['Toluca de Lerdo','Metepec, Estado de México']],
['morelia','Morelia','Michoacán',19.706,-101.195,18,[]],
['cuernavaca','Cuernavaca','Morelos',18.9242,-99.2216,15,[]],
['tepic','Tepic','Nayarit',21.5042,-104.894,15,[]],
['oaxaca','Oaxaca de Juárez','Oaxaca',17.0732,-96.7266,15,['Oaxaca City']],
['chetumal','Chetumal','Quintana Roo',18.5036,-88.3053,12,[]],
['san-luis','San Luis Potosí','San Luis Potosí',22.1565,-100.9855,18,[]],
['culiacan','Culiacán','Sinaloa',24.8091,-107.394,18,['Culiacán Rosales']],
['hermosillo','Hermosillo','Sonora',29.0729,-110.9559,18,[]],
['villahermosa','Villahermosa','Tabasco',17.9895,-92.9475,16,[]],
['victoria','Ciudad Victoria','Tamaulipas',23.7369,-99.1411,14,[]],
['tlaxcala','Tlaxcala','Tlaxcala',19.3182,-98.2375,10,['Tlaxcala de Xicohténcatl']],
['xalapa','Xalapa','Veracruz',19.5438,-96.9102,15,['Jalapa','Xalapa Enríquez']],
['zacatecas','Zacatecas','Zacatecas',22.7709,-102.5833,13,[]],
['leon','León','Guanajuato',21.122,-101.686,18,['León de los Aldama','Leon, Guanajuato']],
['juarez','Ciudad Juárez','Chihuahua',31.6904,-106.4245,18,['Cd. Juárez','Juárez, Chihuahua']],
['veracruz','Veracruz','Veracruz',19.1738,-96.1342,17,['Boca del Río','Puerto de Veracruz']],
['acapulco','Acapulco','Guerrero',16.8531,-99.8237,18,['Acapulco de Juárez']],
['vallarta','Puerto Vallarta','Jalisco',20.6534,-105.2253,16,[]],
['mazatlan','Mazatlán','Sinaloa',23.2494,-106.4111,16,[]],
['torreon','Torreón','Coahuila',25.5428,-103.4068,18,[]],
['san-lucas','Cabo San Lucas','Baja California Sur',22.8905,-109.9167,12,[]],
['san-jose-cabo','San José del Cabo','Baja California Sur',23.061,-109.6977,12,[]],
['playa','Playa del Carmen','Quintana Roo',20.6296,-87.0739,15,[]],
['ensenada','Ensenada','Baja California',31.8667,-116.5964,15,[]],
['tampico','Tampico','Tamaulipas',22.2331,-97.8611,14,['Ciudad Madero']],
['naucalpan','Naucalpan','Estado de México',19.4785,-99.2396,9,['Naucalpan de Juárez','Ciudad Satélite']],
['ecatepec','Ecatepec','Estado de México',19.6011,-99.0525,11,['Ecatepec de Morelos']]
];
const normalize=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const cities=Object.freeze(rows.map(([id,name,state,lat,lon,radius,aliases])=>Object.freeze({id:'mx-'+id,name,state,lat,lon,radius,aliases:Object.freeze([name,...aliases])})));
const byId=new Map(cities.map(c=>[c.id,c]));
const city=id=>typeof id==='string'?byId.get(id)||null:null;
const label=id=>{const c=city(id);return c?(c.name===c.state?c.name:c.name+', '+c.state):'México · sin ciudad'};
const contains=(s,a)=>(' '+s+' ').includes(' '+normalize(a)+' ');
// Avoid country/city and state/city ambiguity in unstructured text.
const ambiguous=new Set(['leon','la paz','guadalajara','merida','puebla','queretaro','aguascalientes','campeche','colima','chihuahua','durango','guanajuato','san luis potosi','tlaxcala','veracruz','zacatecas','df','d f']);
function cityIds(text,{structured=false,mexico=false}={}){
 const s=normalize(text);if(!s)return [];
 const parts=String(text??'').split(',').map(normalize);
 const isMx=mexico||/\b(mexico|cdmx|mexican[oa]?s?)\b/.test(s);
 const found=cities.filter(c=>c.aliases.some(a=>{
  const n=normalize(a);if(!contains(s,a)||contains(s,'estado de '+a)||contains(s,'state of '+a))return false;
  // A state's name is not evidence of another city (e.g. Nuevo León, or León, Guanajuato).
  if(n==='leon'&&!contains(s.replace(/\bnuevo leon\b/g,' '),n))return false;
  if(n===normalize(c.state)&&parts.length>1&&parts.at(-1)===n&&cities.some(other=>other.id!==c.id&&normalize(other.state)===n&&other.aliases.some(alias=>parts.slice(0,-1).includes(normalize(alias)))))return false;
  // Source fields representing a city may use the short name, unlike a headline.
  if(!ambiguous.has(n))return true;
  if(n==='df'||n==='d f')return isMx&&structured;
  if(structured&&(s===n||isMx||contains(s,c.state)&&normalize(c.state)!==n))return true;
  return contains(s,c.state)&&normalize(c.state)!==n;
 }));
 return found.map(c=>c.id);
}
function distance(lat,lon,c){const rad=x=>x*Math.PI/180;const a=Math.sin(rad(c.lat-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(c.lat))*Math.sin(rad(c.lon-lon)/2)**2;return 6371*2*Math.asin(Math.sqrt(Math.min(1,a)))}
function suggest(coords){const {latitude:lat,longitude:lon,accuracy}=coords||{};if(![lat,lon,accuracy].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lon)>180||accuracy<0||accuracy>10000)return null;
 // Avoid suggesting Mexican cities for obvious border-crossing readings.
 if(lat<14||lat>33||lon< -119||lon> -86)return null;
 const list=cities.map(c=>({c,d:distance(lat,lon,c)})).filter(({c,d})=>d+accuracy/1000<=c.radius).sort((a,b)=>a.d-b.d);
 if(!list.length)return null;return list[0].c.id;
}
const national=()=>({scope:'national',country:'MX',cityIds:[]});
const global=()=>({scope:'global',country:null,cityIds:[]});
const unknown=()=>({scope:'unknown',country:null,cityIds:[]});
const local=ids=>{const valid=[...new Set(ids)].filter(city);return valid.length?{scope:'local',country:'MX',cityIds:valid}:unknown()};
function rank(items,id){return items.filter(x=>{const g=x.geo||unknown();return !id||g.scope!=='local'||g.cityIds.includes(id)}).filter(x=>!id||x.geo&&x.geo.scope!=='unknown').map((x,i)=>({x,i,priority:x.geo?.scope==='local'&&id?0:x.geo?.scope==='national'?1:x.geo?.scope==='global'?2:x.geo?.scope==='local'?3:4})).sort((a,b)=>a.priority-b.priority||a.i-b.i).map(o=>o.x)}
function scopeLabel(g){if(!g)return '';if(g.scope==='local')return (g.cityIds||[]).map(label).join(' / ')||'Ciudad no determinada';return {national:'México · nacional',global:'Internacional',unknown:'Ubicación sin verificar'}[g.scope]||''}
return Object.freeze({cities,city,label,normalize,cityIds,suggest,national,global,unknown,local,rank,scopeLabel});
});
