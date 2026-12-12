// Additional historical sources, frozen chronological comparison. No live changes.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {predict} from "./goal-distribution-research.mjs";
import {validProb,blend,metric} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite;
const dir=new URL("./history/long-archive/",import.meta.url);
const norm=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const hash=x=>createHash("sha256").update(x).digest("hex"),num=x=>String(parseInt(hash(x).slice(0,13),16)+1);
const blob=b=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
const key=(c,n)=>c+":"+norm(n);
const domestic=new Set(["eng.1","esp.1","ita.1","ger.1","fra.1","ned.1","por.1"]);
const fingerprint=r=>JSON.stringify([r.competition,Math.floor(r.startMs/D),r.home,r.away]);
export function loadLongArchive(base){
 const manifest=JSON.parse(readFileSync(new URL("manifest.json",dir),"utf8")),at=Date.parse(manifest.knownAt);
 const aliases=JSON.parse(readFileSync(new URL("./history/competition-cc0/club-aliases.json",import.meta.url),"utf8"));
 const variants=new Map(aliases.variants.map(([c,n,v])=>[key(c,v),key(c,n)]));
 if(manifest.schema!=="long-archive-v1"||manifest.license!=="CC0-1.0"||!F(at))throw Error("LONG_MANIFEST");
 if(blob(readFileSync(new URL("./history/competition-cc0/LICENSE.md",import.meta.url)))!==manifest.licenseBlob)throw Error("LONG_LICENSE");
 const identities=new Map(),existing=new Map(base.map(r=>[fingerprint(r),r]));
 for(const r of base)for(const [k,id] of [[r.homeKey,r.home],[r.awayKey,r.away]]){if(!k)continue;if(identities.has(id)&&identities.get(id)!==k)throw Error("BASE_ID_CONFLICT");identities.set(id,k);}
 const club=(c,n)=>{const k0=key(n==="AS Monaco FC"?"MCO":c,n),k=variants.get(k0)??k0,id=num(k);if(identities.has(id)&&identities.get(id)!==k)throw Error("LONG_ID_CONFLICT");identities.set(id,k);return {id,k};};
 const added=[],stats=[],seen=new Set();
 for(const f of manifest.files){
  const bytes=readFileSync(new URL(f.file,dir));if(blob(bytes)!==f.blob)throw Error("LONG_BLOB "+f.file);
  const data=JSON.parse(bytes),count=data.matches.filter(r=>Array.isArray(r.score?.ft)).length;if(count!==f.scoreRows)throw Error("LONG_COUNT");
  let accepted=0,duplicate=0,unusable=0,first=null,last=null;
  for(const r of data.matches){
   const s=r.score?.ft;if(!Array.isArray(s))continue;
   const day=Date.parse(r.date+"T00:00:00Z"),t=day+D-1;
   if(!F(t)||new Date(t).toISOString().slice(0,10)!==r.date||t+2*D>at||!/^(?:Matchday \d+|\d+\. Round)$/.test(r.round??"")||s.length!==2||!s.every(v=>Number.isInteger(v)&&v>=0&&v<=30)||r.score?.et||r.score?.p||typeof r.team1!=="string"||typeof r.team2!=="string"){unusable++;continue;}
   const H=club(f.country,r.team1),A=club(f.country,r.team2);if(H.id===A.id){unusable++;continue;}
   const row={id:num(f.competition+"|"+day+"|"+H.k+"|"+A.k),competition:f.competition,home:H.id,away:A.id,homeKey:H.k,awayKey:A.k,hs:s[0],as:s[1],startMs:t,knownAt:at,regulationConfirmed:true,source:"OPENFOOTBALL_CC0_LONG"};
   const k=fingerprint(row),old=existing.get(k);
   if(old){if(old.hs!==row.hs||old.as!==row.as)throw Error("LONG_CONFLICTING_RESULT");duplicate++;continue;}
   if(seen.has(k))throw Error("LONG_DUPLICATE");seen.add(k);added.push(row);accepted++;if(!first||r.date<first)first=r.date;if(!last||r.date>last)last=r.date;
  }
  stats.push({competition:f.competition,count,accepted,duplicate,unusable,first,last});
 }
 const rows=[...base,...added];if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("LONG_DUPLICATE_ID");
 return {rows,added,stats,sourceHash:hash(JSON.stringify(manifest)),knownAt:at};
}
const S=["win","draw","lose"],top=p=>[...S].sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const arms=["long120","long60","longElo","longMix"];
function paired(g,k){let both=0,candidateOnly=0,baselineOnly=0,neither=0;for(const r of g){const a=top(r[k])===r.y,b=top(r.old)===r.y;if(a&&b)both++;else if(a)candidateOnly++;else if(b)baselineOnly++;else neither++;}return {both,candidateOnly,baselineOnly,neither};}
export function extendedReplay(base,enhanced){
 const cut=Date.UTC(2026,0,1),end=Date.UTC(2026,9,1),training=[],test=[],missing=[];
 for(const r of base.filter(r=>domestic.has(r.competition)&&r.regulationConfirmed&&r.startMs>=Date.UTC(2025,7,1)&&r.startMs<end).sort((a,b)=>a.startMs-b.startMs||String(a.id).localeCompare(String(b.id)))){
  const t=r.startMs-65*M,p=predict(r,base,t,{simulated:true}),q=predict(r,enhanced,t,{simulated:true});
  if(!validProb(q?.p120)){missing.push({id:r.id,period:r.startMs<cut?"train":"test"});continue;}
  const row={id:r.id,competition:r.competition,startMs:r.startMs,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw",old:p?.p120??null,league:q.base,long120:q.p120,long60:q.p60,longElo:q.elo,longMix:blend(q.p120,q.elo,.5)};
  if(r.startMs+2*D<cut)training.push(row);else if(r.startMs>=cut)test.push(row);
 }
 const fit=training.filter(r=>validProb(r.old)&&arms.every(k=>validProb(r[k])));
 if(fit.length<100)throw Error("LONG_TRAIN_TOO_SMALL");
 const rank=Object.fromEntries(arms.map(k=>[k,metric(fit,k)]));
 const selected=[...arms].sort((a,b)=>rank[a].logLoss-rank[b].logLoss||a.localeCompare(b))[0];
 const common=test.filter(r=>validProb(r.old)&&arms.every(k=>validProb(r[k]))),newly=test.filter(r=>!validProb(r.old));
 const summary=g=>Object.fromEntries(["old",...arms].map(k=>[k,{...metric(g,k),paired:paired(g,k)}]));
 return {schema:"extended-history-replay-v1",fitN:fit.length,selectedByPriorLogLoss:selected,fit:rank,testN:test.length,commonN:common.length,newlyCovered:newly.length,unmodeledTest:missing.filter(r=>r.period==="test").length,common:summary(common),newCoverage:{league:metric(newly,"league"),selected:metric(newly,selected),long120:metric(newly,"long120")},byLeague:Object.fromEntries([...new Set(common.map(r=>r.competition))].map(c=>[c,summary(common.filter(r=>r.competition===c))])),fitIds:fit.map(r=>r.id),testRows:test,previouslyExaminedTargetArchive:true,simulated48h:true,marketComparisonAvailable:false,autoPromote:false,officialChanged:false};
}
