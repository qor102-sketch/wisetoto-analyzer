// Read-only diagnostic. Never writes PRE, probability, TOP1, result or research locks.
import fs from "node:fs";
import {pathToFileURL} from "node:url";
const F=Number.isFinite;
const K=["home","draw","away"], C=["승","무","패"];
const avg=v=>v.length?v.reduce((s,x)=>s+x,0)/v.length:null;
const pct=(h,n)=>n?h/n:null;
const top=(v,keys=Object.keys(v))=>keys.slice().sort((a,b)=>v[b]-v[a]||keys.indexOf(a)-keys.indexOf(b))[0];
const valid=(p,keys)=>p&&Object.keys(p).length===keys.length&&keys.every(k=>F(p[k])&&p[k]>=0&&p[k]<=1)&&Math.abs(keys.reduce((s,k)=>s+p[k],0)-1)<1e-6;
export function rankFrozenVector(raw,market,w){
 const keys=Object.keys(raw??{});
 if(keys.length<2||!valid(raw,keys)||!valid(market,keys)||!F(w)||w<.42||w>.70)return null;
 const calibrated=Object.fromEntries(keys.map(k=>[k,w*raw[k]+(1-w)*market[k]]));
 return {rawPick:top(raw,keys),marketPick:top(market,keys),calibratedPick:top(calibrated,keys),calibrated};
}
const pmf=x=>{const out=[Math.exp(-x)];for(let i=1;i<=12;i++)out.push(out[i-1]*x/i);return out;};
// Same finite grid and normalization as current page.tsx; use only frozen PRE means.
export function rawThreeWay(h,a,line){
 if(![h,a,line].every(F)||h<0||a<0||!Number.isInteger(line))return null;
 const hp=pmf(Math.max(.05,h)),ap=pmf(Math.max(.05,a)),p={"승":0,"무":0,"패":0};
 for(let i=0;i<hp.length;i++)for(let j=0;j<ap.length;j++)p[i+line>j?"승":i+line<j?"패":"무"]+=hp[i]*ap[j];
 const z=Object.values(p).reduce((s,v)=>s+v,0);
 return Object.fromEntries(C.map(k=>[k,p[k]/z]));
}
const kind=p=>p.market==="승무패"?"1X2":/^H\s*[+-]?\d+(?:\.\d+)?$/.test(p.market)?"H":/^U\/O\s*/.test(p.market)?"TOTAL":p.market==="SUM"?"SUM":"OTHER";
const line=p=>p.market==="승무패"?0:/^H\s*[+-]?\d+$/.test(p.market)?Number(p.market.slice(1).trim()):null;
const ready=r=>r.pre?.homeRecentSample>=5&&r.pre?.awayRecentSample>=5;
const metric=rows=>({fixtures:new Set(rows.map(r=>r.id)).size,n:rows.length,hit:rows.filter(r=>r.hit).length,accuracy:pct(rows.filter(r=>r.hit).length,rows.length)});
function errorStats(rs){
 const vals=rs.filter(r=>[r.pre?.expectedHome,r.pre?.expectedAway,r.result?.homeScore,r.result?.awayScore].every(F));
 const stat=f=>{const pairs=vals.map(f);return {expected:avg(pairs.map(x=>x[0])),actual:avg(pairs.map(x=>x[1])),bias:avg(pairs.map(x=>x[0]-x[1])),mae:avg(pairs.map(x=>Math.abs(x[0]-x[1]))),rmse:pairs.length?Math.sqrt(avg(pairs.map(x=>(x[0]-x[1])**2))):null};};
 return {n:vals.length,home:stat(r=>[r.pre.expectedHome,r.result.homeScore]),away:stat(r=>[r.pre.expectedAway,r.result.awayScore]),total:stat(r=>[r.pre.expectedHome+r.pre.expectedAway,r.result.homeScore+r.result.awayScore]),margin:stat(r=>[r.pre.expectedHome-r.pre.expectedAway,r.result.homeScore-r.result.awayScore])};
}
function stratified(rows,key){
 const cells=new Map();
 for(const r of rows){const k=key(r);const c=cells.get(k)??{ready:[],insufficient:[]};c[r.ready?"ready":"insufficient"].push(r);cells.set(k,c);}
 const matched=[...cells].filter(([,c])=>c.ready.length&&c.insufficient.length);
 let weight=0,yes=0,no=0;const detail=[];
 for(const [k,c] of matched){const w=Math.min(c.ready.length,c.insufficient.length),a=metric(c.ready),b=metric(c.insufficient);weight+=w;yes+=w*a.accuracy;no+=w*b.accuracy;detail.push({cell:k,weight:w,ready:a,insufficient:b});}
 return {strata:cells.size,commonStrata:matched.length,weight,readyRows:matched.flatMap(([,x])=>x.ready).length,insufficientRows:matched.flatMap(([,x])=>x.insufficient).length,readyRate:weight?yes/weight:null,insufficientRate:weight?no/weight:null,detail};
}
function drawSummary(rows){
 return {n:rows.length,actualDraw:rows.filter(r=>r.actual==="무").length,officialDraw:rows.filter(r=>r.official==="무").length,rawDraw:rows.filter(r=>r.rawPick==="무").length,rawMatchesOfficial:rows.filter(r=>r.rawPick===r.official).length,meanDraw:avg(rows.map(r=>r.raw["무"])),maxDraw:rows.length?Math.max(...rows.map(r=>r.raw["무"])):null,meanGap:avg(rows.map(r=>Math.max(...Object.values(r.raw))-r.raw["무"])),actualDrawMeanP:avg(rows.filter(r=>r.actual==="무").map(r=>r.raw["무"]))};
}
export function auditPublic(history){
 if(history?.schema!=="wisetoto-public-history-v1"||!Array.isArray(history.records))throw Error("Invalid public history");
 const canonical=(v,k)=>{const z=String(v??"").trim();if(k==="TOTAL")return /^(over|오버)$/i.test(z)?"오버":/^(under|언더)$/i.test(z)?"언더":z;if(k==="H")return /^홈\s*[+-]?[0-9.]+$/.test(z)?"승":/^원정\s*[+-]?[0-9.]+$/.test(z)?"패":z;return z;};
 const records=history.records,verified=records.filter(r=>r.status==="VERIFIED"&&F(r.capturedAt)&&F(r.startMs)&&r.capturedAt<r.startMs&&r.result);
 const soccer=verified.filter(r=>r.sport==="축구"),rows=[],draws=[],bad=[],dup=[];let legacyLabels=0,gradedRechecked=0;
 for(const r of verified){
  const seen=new Set();for(const p of r.markets??[]){
   if(seen.has(p.key)){dup.push([r.id,p.key]);continue;}seen.add(p.key);
   if(!["HIT","MISS"].includes(p.resultStatus))continue;
   const k=kind(p);rows.push({id:r.id,sport:r.sport,league:r.league,market:p.market,kind:k,ready:ready(r),probability:p.probability,hit:p.resultStatus==="HIT"});
   if(r.sport!=="축구")continue;
   let actual=null;const h=r.result.homeScore,a=r.result.awayScore,l=line(p);
   if(l!==null){actual=h+l>a?"승":h+l<a?"패":"무";const raw=rawThreeWay(r.pre?.expectedHome,r.pre?.expectedAway,l);if(raw)draws.push({id:r.id,market:p.market,bucket:l===0?"1X2":"H"+Math.abs(l),actual,official:p.pick,raw,rawPick:top(raw,C)});}
   else if(k==="TOTAL"){const t=Number(p.market.slice(3).trim());if(F(t)&&h+a!==t)actual=h+a>t?"오버":"언더";}
   else if(k==="SUM")actual=(h+a)%2?"홀":"짝";
   if(actual!==null){
    gradedRechecked++;
    const pick=canonical(p.pick,k),stored=canonical(p.actualLabel,k),expected=pick===actual?"HIT":"MISS";
    if(stored!==p.actualLabel)legacyLabels++;
    if(actual!==stored||expected!==p.resultStatus)bad.push({id:r.id,market:p.market,pick,actual,stored,status:p.resultStatus,expectedStatus:expected,source:r.result.source});
   }
  }
 }
 const football=rows.filter(r=>r.sport==="축구");
 const group=key=>Object.fromEntries([...new Set(draws.map(key))].sort().map(k=>[k,drawSummary(draws.filter(r=>key(r)===k))]));
 return {publication:history.publishedAt,records:records.length,verified:verified.length,duplicateIds:records.length-new Set(records.map(r=>r.id)).size,duplicateMarkets:dup.length,invalidPregame:records.filter(r=>!F(r.capturedAt)||!F(r.startMs)||r.capturedAt>=r.startMs).length,all:metric(rows),soccer:metric(football),publicGradeRechecked:gradedRechecked,legacyLabels,publicGradeConflicts:bad,goalError:{all:errorStats(soccer),ready:errorStats(soccer.filter(ready)),insufficient:errorStats(soccer.filter(r=>!ready(r)))},draw:{overall:drawSummary(draws),byBucket:group(r=>r.bucket),bySignedMarket:group(r=>r.market)},form:{ready:metric(football.filter(r=>r.ready)),insufficient:metric(football.filter(r=>!r.ready)),byMarket:Object.fromEntries([...new Set(football.map(r=>r.kind))].map(k=>[k,{ready:metric(football.filter(r=>r.kind===k&&r.ready)),insufficient:metric(football.filter(r=>r.kind===k&&!r.ready))}])),matchedLeagueMarket:stratified(football,r=>r.league+"|"+r.market),matchedLeagueMarketProbability:stratified(football.filter(r=>F(r.probability)),r=>r.league+"|"+r.market+"|"+Math.min(90,Math.floor(r.probability/10)*10))}};
}
// Use only genuine original locks + independently confirmed grades; this is NOT a new PRE.
export function auditFrozen(locks,truth){
 const index=new Map(truth.map(r=>[JSON.stringify([r.recordId,r.marketKey]),r])),seen=new Set(),rows=[];let unavailable=0,invalid=0;
 for(const l of locks){const key=JSON.stringify([l.recordId,l.marketKey]);if(seen.has(key))throw Error("duplicate frozen lock");seen.add(key);const t=index.get(key);if(!t){unavailable++;continue;}
  const v=rankFrozenVector(l.poisson,l.market,l.weight);if(!v||!valid(l.calibrated,C)||C.some(k=>Math.abs(l.calibrated[k]-v.calibrated[k])>1e-6)||!F(l.observedAt)||l.observedAt>l.capturedAt||l.capturedAt>=l.startMs||t.actual==null||t.line!==l.line){invalid++;continue;}
  rows.push({id:l.recordId,marketKey:l.marketKey,bucket:l.line===0?"1X2":"H"+Math.abs(l.line),actual:t.actual,old:l.officialPick,raw:v.rawPick,market:v.marketPick,pick:v.calibratedPick,drawP:v.calibrated["무"],rawDrawP:l.poisson["무"],marketDrawP:l.market["무"]});
 }
 const summary=rs=>({n:rs.length,fixtures:new Set(rs.map(r=>r.id)).size,rawDraw:rs.filter(r=>r.raw==="무").length,marketDraw:rs.filter(r=>r.market==="무").length,calibratedDraw:rs.filter(r=>r.pick==="무").length,officialDraw:rs.filter(r=>r.old==="무").length,actualDraw:rs.filter(r=>r.actual==="무").length,drawHit:rs.filter(r=>r.actual==="무"&&r.pick==="무").length,oldHit:rs.filter(r=>r.old===r.actual).length,rawHit:rs.filter(r=>r.raw===r.actual).length,marketHit:rs.filter(r=>r.market===r.actual).length,calibratedHit:rs.filter(r=>r.pick===r.actual).length,rankChanges:rs.filter(r=>r.old!==r.pick).length,improved:rs.filter(r=>r.old!==r.actual&&r.pick===r.actual).length,worsened:rs.filter(r=>r.old===r.actual&&r.pick!==r.actual).length,meanRawDraw:avg(rs.map(r=>r.rawDrawP)),meanMarketDraw:avg(rs.map(r=>r.marketDrawP)),meanCalibratedDraw:avg(rs.map(r=>r.drawP)),maxCalibratedDraw:rs.length?Math.max(...rs.map(r=>r.drawP)):null});
 const byBucket={};
 for(const k of ["1X2","H1","H2","H3"]){const g=rows.filter(r=>r.bucket===k).sort((a,b)=>a.marketKey.localeCompare(b.marketKey));const rep=[...new Map(g.reverse().map(r=>[r.id,r])).values()];byBucket[k]={allMarkets:summary(g),representative:summary(rep)};}
 return {locks:locks.length,verifiedComparable:rows.length,unavailable,invalid,overall:summary(rows),byBucket,diagnosticOnly:true,officialChanged:false,autoPromote:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const publicPath=process.argv[2],outPath=process.argv[3];if(!publicPath||!outPath)throw Error("usage: public-history output [state ledger]");
 const pub=JSON.parse(fs.readFileSync(publicPath,"utf8")),report={public:auditPublic(pub)};
 if(process.argv[4]&&process.argv[5]){
  const {getRecords}=await import("./logic.mjs"),{buildDrawCalibrationHistory}=await import("./official-handicap-shadow.mjs"),{assessTrackerRestore}=await import("./official-pre-audit.mjs");
  const state=JSON.parse(fs.readFileSync(process.argv[4],"utf8")),ledger=JSON.parse(fs.readFileSync(process.argv[5],"utf8"));
  const integrity=assessTrackerRestore(state,pub);if(!integrity.ok)throw Error("RESTORE_INTEGRITY_FAILED");
  report.integrity=integrity;report.frozen=auditFrozen(state.meta?.officialHandicapShadow?.locks??[],buildDrawCalibrationHistory(getRecords(state),ledger,Date.now()));
  if(report.frozen.invalid)throw Error("FROZEN_VECTOR_MISMATCH");
 }
 fs.writeFileSync(outPath,JSON.stringify(report,null,2));
 console.log("PIPELINE_AUDIT_READONLY",JSON.stringify({...report,public:{...report.public,form:{...report.public.form,matchedLeagueMarket:{...report.public.form.matchedLeagueMarket,detail:undefined},matchedLeagueMarketProbability:{...report.public.form.matchedLeagueMarketProbability,detail:undefined}}}}));
}
