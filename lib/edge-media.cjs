'use strict';
const Media=(function mediaFactory(){
 function safe(s){return typeof s==="string"&&/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#]|$)/i.test(s)}
 function apply(snapshot,raw){
  let entries=[];try{const v=JSON.parse(raw||"[]");if(Array.isArray(v))entries=v.slice(0,500)}catch{}
  const map=new Map(entries.filter(x=>x&&typeof x.id==="string"&&safe(x.imageUrl)&&safe(x.sourceUrl)&&safe(x.rightsEvidenceUrl)&&typeof x.attribution==="string"&&x.attribution.trim()&&x.rights==="authorized").map(x=>[x.id,x]));
  return {...snapshot,items:(snapshot.items||[]).map(x=>{const m=map.get(x.id);return m&&x.editorial&&m.sourceUrl===x.url?{...x,image:m.imageUrl,imageAttribution:m.attribution,imageRights:"authorized"}:{...x,imageRights:null};})};
 }
 return {apply};
})();
module.exports=Media;
