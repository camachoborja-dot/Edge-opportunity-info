/* EDGE Location 3.4 — optional, user-initiated device location, resolved locally.
 * Approximate public city reference points, not administrative boundaries.
 * Mexico reference centers: https://www.geodatos.net/en/coordinates/mexico
 * No reverse-geocoding request, telemetry, persistent storage of coordinates, or background tracking.
 */
const EdgeLocation=(()=>{
 const areas=Object.freeze({
  cdmx:[19.4285,-99.1277,32],guadalajara:[20.6774,-103.3475,24],monterrey:[25.6844,-100.3172,25],
  puebla:[19.0478,-98.2072,19],queretaro:[20.5881,-100.3881,20],merida:[20.9670,-89.6232,20],
  tijuana:[32.5027,-117.0037,15],cancun:[21.1743,-86.8466,17],leon:[21.1218,-101.6825,19],morelia:[19.7008,-101.1844,15],
  madrid:[40.4168,-3.7038,20],barcelona:[41.3874,2.1686,16],'san-francisco':[37.7749,-122.4194,10]
 });
 const rad=n=>n*Math.PI/180;
 function distance(lat,lon,a,b){
  const v=Math.sin(rad(a-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(a))*Math.sin(rad(b-lon)/2)**2;
  return 6371*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,v))));
 }
 function suggestCity(coords){
  if(!coords)return {status:'unavailable'};
  const {latitude:lat,longitude:lon,accuracy}=coords;
  if(![lat,lon,accuracy].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lon)>180||accuracy<0)return {status:'unavailable'};
  // Do not infer a city from a coarse country-level position or uncertain boundary.
  if(accuracy>8000)return {status:'uncertain'};
  const matches=Object.entries(areas).map(([city,[a,b,r]])=>({city,d:distance(lat,lon,a,b),r})).filter(v=>v.d+accuracy/1000<=v.r).sort((a,b)=>a.d-b.d);
  if(!matches.length)return {status:'outside'};
  if(matches.length>1&&matches[1].d-matches[0].d<=2*accuracy/1000+4)return {status:'uncertain'};
  return {status:'suggested',city:matches[0].city};
 }
 // Coarse location is returned ONLY for an explicit Nearby request, for transient in-memory use.
 function coarsePoint(coords,city,now=Date.now()){
  if(suggestCity(coords).city!==city||!Number.isFinite(coords?.accuracy)||coords.accuracy>1500)return null;
  const lat=Math.round(coords.latitude*100)/100,lon=Math.round(coords.longitude*100)/100;
  // Conservative bound: reported accuracy plus displacement from rounding.
  const uncertaintyKm=coords.accuracy/1000+distance(coords.latitude,coords.longitude,lat,lon)+.05;
  return {city,lat,lon,uncertaintyKm,expiresAt:now+30*60*1000};
 }
 function request(nav,secure=true,{nearby=false}={}){
  return new Promise(resolve=>{
   if(!secure||typeof nav?.geolocation?.getCurrentPosition!=='function'){resolve({status:'unavailable'});return}
   try{
    nav.geolocation.getCurrentPosition(p=>{const result=suggestCity(p?.coords);if(nearby&&result.status==='suggested'){const point=coarsePoint(p.coords,result.city);resolve({...result,point});}else resolve(result)},e=>resolve({status:e?.code===1?'denied':e?.code===3?'timeout':'unavailable'}),{enableHighAccuracy:nearby,maximumAge:nearby?0:60000,timeout:12000});
   }catch{resolve({status:'unavailable'})}
  });
 }
 return {suggestCity,request,coarsePoint};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=EdgeLocation;
