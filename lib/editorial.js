'use strict';
const rows=require('./editorial-opportunities.json');
const geo=require('../public/edge-geo.js');
const day=now=>new Date(Number(now)-6*60*60*1000).toISOString().slice(0,10);
function editorial(now=Date.now()){
 const today=day(now);
 return rows.filter(x=>x.validFrom<=today&&today<=x.validUntil&&x.checkedAt<=today&&today<=x.reviewUntil)
  .filter(x=>!x.demo&&x.source&&/^https:\/\//.test(x.url)&&(x.geo.scope==='national'||x.geo.scope==='local'&&x.geo.cityIds.length&&x.geo.cityIds.every(id=>geo.city(id))))
  .map(x=>({...x}));
}
module.exports={editorial,day};
