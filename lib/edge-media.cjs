'use strict';
const Media=(function mediaFactory(){
 const kinds=new Set(["provider","artist_archive","venue_archive","event_archive","product"]);
 const safe=s=>typeof s==="string"&&/^https:\/\/[a-z0-9.-]+(?:[/?#]|$)/i.test(s)&&!/[\\\s]/.test(s);
 const str=(s,n)=>typeof s==="string"?s.trim().slice(0,n):"";
 function canonical(s){if(!safe(s))return null;const m=s.match(/^https:\/\/(?:www\.)?ticketmaster\.com\.mx\/[^?#]*\/event\/([a-z0-9]+)(?:[/?#]|$)/i);return m?"tm:"+m[1].toUpperCase():s.replace(/#.*$/,"").replace(/\/$/,"")}
 function reviewed(m){if(!m||m.rights!=="authorized"||!safe(m.imageUrl)||!safe(m.sourceUrl)||!safe(m.rightsEvidenceUrl)||!safe(m.licenseUrl)||!kinds.has(m.kind)||!str(m.attribution,200)||!str(m.caption,300)||!str(m.license,100))return null;return {image:m.imageUrl,imageAttribution:str(m.attribution,200),imageRights:"authorized",imageKind:m.kind,imageCaption:str(m.caption,300),imageSourceUrl:m.rightsEvidenceUrl,imageLicense:str(m.license,100),imageLicenseUrl:m.licenseUrl}}
 function parse(raw){try{const v=JSON.parse(raw||"[]");return Array.isArray(v)?v.slice(0,1000):[]}catch{return []}}
 const hidden={image:null,imageRights:null,imageAttribution:null,imageKind:null,imageCaption:null,imageSourceUrl:null,imageLicense:null,imageLicenseUrl:null};
 function apply(snapshot,raw,archive=[]){
  const media=parse(raw).filter(m=>reviewed(m)&&typeof m.id==="string");
  const byId=new Map(media.filter(m=>!m.rootUrl).map(m=>[m.id,m]));
  const bySource=new Map(archive.filter(m=>reviewed(m)).map(m=>[canonical(m.sourceUrl),m]));
  const byDesk=new Map();
  for(const p of archive)if(reviewed(p))for(const d of p.desks||[])byDesk.set(d,p);
  const optionMedia=new Map(media.filter(m=>safe(m.rootUrl)).map(m=>[canonical(m.rootUrl)+"|"+m.id,m]));
  let reviewedCount=0,ready=0,optionCount=0,optionReady=0;
  const items=(snapshot.items||[]).map(x=>{
   let root=hidden;
   if(x.editorial){reviewedCount++;const own=byId.get(x.id),m=own&&canonical(own.sourceUrl)===canonical(x.url)?own:bySource.get(canonical(x.url));root=reviewed(m)||reviewed(byDesk.get(x.editorial?.interestFeatures?.desk))||hidden;if(root.image)ready++}
   const linkedOptions=(x.linkedOptions||[]).map(o=>{
    optionCount++;const m=optionMedia.get(canonical(x.url)+"|"+o.id);
    let photo=x.editorial&&m&&canonical(m.sourceUrl)===canonical(o.url)?reviewed(m):null;
    if(!photo&&root.image&&o.group==="tickets"&&canonical(o.url)===canonical(x.url))photo={...root};
    if(!photo&&x.editorial?.interestFeatures?.desk){
     const desk=({stay:'travel',transport:'mobility',flights:'travel',food:'food',dining:'food'})[o.group]||x.editorial.interestFeatures.desk;
     photo=reviewed(byDesk.get(desk));
    }
    if(photo)optionReady++;
    return {...o,...(photo||hidden)};
   });
   return {...x,...root,linkedOptions};
  });
  return {...snapshot,items,mediaCoverage:{reviewed:reviewedCount,photoReady:ready,photoPending:reviewedCount-ready,optionsReviewed:optionCount,optionsPhotoReady:optionReady,optionsPhotoPending:optionCount-optionReady}};
 }
 return {reviewed,canonical,apply};
})();
module.exports=Media;
