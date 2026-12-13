// Strict source-hash archive and fixed second-tier strength transfer experiment.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {predict,scoreProb} from "./goal-distribution-research.mjs";
import {metric,validProb} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite;
const dir=new URL("./history/tier2/",import.meta.url);
const norm=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const hash=x=>createHash("sha256").update(x).digest("hex");
const blob=b=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
const key=(country,name)=>country+":"+norm(name);
const variant=new Map([["ESP","Real Racing Club de Santander","Racing Santander"],["ESP","RC Deportivo La Coruña","Deportivo La Coruña"],["FRA","ES Troyes AC","ESTAC Troyes"]].map(([c,a,b])=>[key(c,b),key(c,a)]));
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function loadTier2(topRows){
 const manifest=JSON.parse(readFileSync(new URL("manifest.json",dir),"utf8")),at=Date.parse(manifest.knownAt);
 if(manifest.schema!=="tier2-research-v1"||manifest.license!=="CC0-1.0"||!F(at))throw Error("TIER_MANIFEST");
 const license=readFileSync(new URL("./history/competition-cc0/LICENSE.md",import.meta.url));if(blob(license)!==manifest.licenseBlob)throw Error("TIER_LICENSE_HASH");
 const top=new Map(),ids=new Map();
 for(const r of topRows)for(const [k,id] of [[r.homeKey,r.home],[r.awayKey,r.away]]){if(!k)continue;const g=top.get(k)??new Set();g.add(id);top.set(k,g);}
 const resolve=(c,name)=>{const k0=key(c,name),k=variant.get(k0)??k0,g=top.get(k);if(g?.size>1)throw Error("TIER_AMBIGUOUS_TEAM");const id=g?.size===1?[...g][0]:"tier:"+k;if(ids.has(id)&&ids.get(id)!==k)throw Error("TIER_ID_COLLISION");ids.set(id,k);return id;};
 const rows=[],stats=[];
 for(const f of manifest.files){
  const b=readFileSync(new URL(f.file,dir));if(blob(b)!==f.blob)throw Error("TIER_HASH "+f.file);
  const data=JSON.parse(b),scoreN=data.matches.filter(r=>Array.isArray(r.score?.ft)).length;if(scoreN!==f.scoreRows)throw Error("TIER_COUNT");
  let accepted=0,linked=0,last=null;
  for(const r of data.matches){
   const s=r.score?.ft,t=Date.parse(r.date+"T00:00:00Z")+D-1;
   if(!F(t)||new Date(t).toISOString().slice(0,10)!==r.date||t+2*D>at||!/^(?:Matchday \d+|\d+\. Round)$/.test(r.round??"")||!Array.isArray(s)||s.length!==2||!s.every(v=>Number.isInteger(v)&&v>=0&&v<=30)||r.score?.et||r.score?.p||typeof r.team1!=="string"||typeof r.team2!=="string")continue;
   const h=resolve(f.country,r.team1),a=resolve(f.country,r.team2);if(h===a)continue;
   const id="tier:"+hash(JSON.stringify([f.competition,t,h,a])).slice(0,32);
   rows.push({id,competition:f.competition,home:h,away:a,hs:s[0],as:s[1],startMs:t,knownAt:at,regulationConfirmed:true});
   accepted++;linked+=Number(!h.startsWith("tier:"))+Number(!a.startsWith("tier:"));if(!last||r.date>last)last=r.date;
  }
  stats.push({competition:f.competition,scoreN,accepted,excluded:scoreN-accepted,linkedTeamAppearances:linked,last});
 }
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("TIER_DUPLICATE");
 return {rows,stats,sourceHash:hash(JSON.stringify(manifest)),knownAt:at};
}
function context(rows,comp,t,simulated){
 const g=rows.filter(r=>r.competition===comp&&r.regulationConfirmed&&r.startMs+2*D<=t&&r.startMs>=t-730*D&&(simulated||r.knownAt<=t));
 const w=r=>2**(-(t-r.startMs)/(120*D)),sum=g.reduce((s,r)=>s+w(r),0),bh=(g.reduce((s,r)=>s+w(r)*r.hs,0)+8*1.45)/(sum+8),ba=(g.reduce((s,r)=>s+w(r)*r.as,0)+8*1.15)/(sum+8);
 const factors=id=>{let n=0,sc=0,al=0,z=0;for(const r of g){const h=r.home===id,a=r.away===id;if(!h&&!a)continue;const x=w(r);n++;z+=x;sc+=x*(h?r.hs/bh:r.as/ba);al+=x*(h?r.as/ba:r.hs/bh);}
  return {n,attack:clamp((sc+8)/(z+8),.4,2.5),defense:clamp((al+8)/(z+8),.4,2.5)};};
 return {n:g.length,bh,ba,factors};
}
export function transfer(target,topRows,tierRows,t,{simulated=false}={}){
 if(!F(t)||t>target.startMs-65*M||!/^(eng|esp|ita|ger|fra)\.1$/.test(target.competition))return null;
 const a=context(topRows,target.competition,t,simulated),b=context(tierRows,target.competition.replace(/\.1$/,".2"),t,simulated);
 if(a.n<30)return null;
 const h=a.factors(target.home),g=a.factors(target.away);
 // A fixed, deliberately conservative prior; transfer only when top-tier sample <5.
 const adjust=(f,id)=>{const p=b.factors(id);if(f.n>=5||b.n<30||p.n<5)return {...f,used:false,lowerN:p.n};
  const w=.5*(5-f.n)/5;return {n:f.n,attack:(1-w)*f.attack+w*p.attack*.85,defense:(1-w)*f.defense+w*p.defense*1.15,used:true,lowerN:p.n};};
 const H=adjust(h,target.home),A=adjust(g,target.away);
 if(!H.used&&!A.used)return null;
 const p=(x,y)=>scoreProb(clamp(a.bh*x.attack*y.defense,.15,5),clamp(a.ba*y.attack*x.defense,.15,5));
 return {fallback:p(h,g),tier:p(H,A),home:H,away:A};
}
export function replayTier(topRows,tierRows){
 const g=[];
 for(const r of topRows.filter(r=>r.startMs>=Date.UTC(2026,7,1)&&r.startMs<Date.UTC(2026,9,1)&&r.regulationConfirmed)){
  const t=r.startMs-65*M,p=transfer(r,topRows,tierRows,t,{simulated:true});if(!p)continue;
  const raw=predict(r,topRows,t,{simulated:true})?.p120??null;
  g.push({id:r.id,competition:r.competition,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw",raw,...p});
 }
 const matched=g.filter(r=>validProb(r.raw));
 return {n:g.length,newlyCovered:g.filter(r=>!validProb(r.raw)).length,fallback:metric(g,"fallback"),tier:metric(g,"tier"),matched:{n:matched.length,raw:metric(matched,"raw"),tier:metric(matched,"tier")},rows:g,simulated48h:true,predefinedTransfer:true,officialChanged:false,autoPromote:false};
}
