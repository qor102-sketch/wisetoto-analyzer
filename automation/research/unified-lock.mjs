// Unified research coverage, never changes earlier locks or official predictions.
import {validProb} from "./prospective-accuracy.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {fixtureKey} from "./collect-first.mjs";
const F=Number.isFinite,M=60000,D=86400000,S=["축구","야구"],V="unified-research-v1";
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
const best=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const mix=(p,q,w)=>Object.fromEntries(Object.keys(p).map(k=>[k,(1-w)*p[k]+w*q[k]]));
const checked=(f,c,a,now,min,max,exclusive=false)=>!!c&&[a,c.asOf,c.lockedAt,f.startMs].every(F)&&c.asOf>=a&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=now&&f.startMs<a+28*D&&(exclusive?f.startMs-c.lockedAt>min*M:f.startMs-c.lockedAt>=min*M)&&f.startMs-c.lockedAt<=max*M&&validProb(c.market,f.sport);
export function selectLock(f,state,now){
 const a=state.prospectiveV6StartedAt?.[f.sport],b=state.reserveV1StartedAt?.[f.sport],d=state.unifiedStartedAt?.[f.sport],v=f.prospectiveV6,r=f.reserveV1,q=f.unifiedFirstQuote;
 if(v?.version==="prospective-accuracy-v6"){
  if(checked(f,v.standard,a,now,65,120))return {stage:"STANDARD",c:v.standard};
  if(checked(f,v.early,a,now,120,180,true))return {stage:"EARLY",c:v.early};
 }
 if(r?.version==="long-lead-reserve-v1"&&checked(f,r,b,now,180,2880,true))return {stage:"RESERVE",c:r};
 if(q?.version===V&&checked(f,q,d,now,65,2880))return {stage:"FIRST_QUOTE",c:q};
 return null;
}
export function captureFirstQuote(fixtures,markets,previous,now,asOf){
 const activation={...(previous??{})};let locked=0;
 if(!F(now)||!F(asOf)||asOf>now||now-asOf>5*M)return {activation,locked};
 for(const f of fixtures){
  if(!S.includes(f.sport)||f.truth||f.unifiedFirstQuote||!F(f.startMs)||f.startMs-now<65*M||f.startMs-now>2880*M||!markets.has(f.id))continue;
  const c=markets.get(f.id)?.choices;
  if(!Array.isArray(c)||c.length!==(f.sport==="축구"?3:2)||new Set(c.map(x=>x.side)).size!==c.length||c.some(x=>!F(x.odds)||x.odds<=1))continue;
  const p=Object.fromEntries(c.map(x=>[x.side,x.p]));if(!validProb(p,f.sport))continue;
  if(!F(activation[f.sport]))activation[f.sport]=asOf;
  const a=activation[f.sport];if(asOf<a||now>=a+28*D||f.startMs>=a+28*D)continue;
  f.unifiedFirstQuote={version:V,asOf,lockedAt:now,market:p,officialChanged:false};locked++;
 }
 return {activation,locked};
}
export function unifiedEvaluation(fixtures,records,now){
 const a=identityAudit(records.filter(r=>typeof r.key==="string"),now),map=new Map(records.map(r=>[r.key,r]));let changed=0;
 for(const f of fixtures.filter(x=>S.includes(x.sport)&&(x.unifiedFirstQuote||x.prospectiveV6||x.reserveV1))){
  const k=key(f),r=map.get(k),valid=r?.verdict==="VERIFIED"&&F(r.verifiedAt)&&r.verifiedAt>f.startMs&&r.verifiedAt<=now&&Number.isInteger(r.final?.homeScore)&&Number.isInteger(r.final?.awayScore)&&retainedIdentity(r,now).some(p=>p.provider!=="SPORTSAPI");
  const y=valid?(r.final.homeScore>r.final.awayScore?"win":r.final.homeScore<r.final.awayScore?"lose":"draw"):null;
  const conflict=valid&&f.truth&&f.truth.winner!==y;
  const status=a.blocked.has(k)||conflict?"QUARANTINED":valid?"VERIFIED":"PENDING";
  const next={status,winner:status==="VERIFIED"?y:null,verifiedAt:status==="VERIFIED"?r.verifiedAt:null};
  if(f.unifiedEvaluation?.status!==status||f.unifiedEvaluation?.winner!==next.winner||f.unifiedEvaluation?.verifiedAt!==next.verifiedAt){f.unifiedEvaluation={...next,observedAt:now};changed++;}
 }
 return changed;
}
function metrics(rows,arm){
 const g=rows.filter(r=>r[arm]),n=g.length,h=g.filter(r=>best(r[arm])===r.y).length;
 return {n,hits:h,hitRate:n?h/n:null,brier:n?g.reduce((s,r)=>s+Object.keys(r[arm]).reduce((v,k)=>v+(r[arm][k]-Number(k===r.y))**2,0),0)/n:null,logLoss:n?g.reduce((s,r)=>s-Math.log(r[arm][r.y]),0)/n:null};
}
export function unifiedReport(state,now){
 const all=state.fixtures??[],rows=[],bySport={};
 for(const s of S){
  const a=state.prospectiveV6StartedAt?.[s]??state.unifiedStartedAt?.[s];
  if(!F(a)){bySport[s]={status:"NOT_STARTED"};continue;}
  const due=all.filter(f=>f.sport===s&&F(f.firstSeenAt)&&F(f.startMs)&&f.firstSeenAt<=f.startMs-65*M&&f.startMs-65*M>=a&&f.startMs-65*M<=now&&f.startMs<a+28*D);
  const g=due.map(f=>{const x=selectLock(f,state,now);return {f,x};}),counts={STANDARD:0,EARLY:0,RESERVE:0,FIRST_QUOTE:0,MISSING:0};
  for(const {f,x} of g){
   counts[x?.stage??"MISSING"]++;
   const e=f.unifiedEvaluation;
   if(!x||e?.status!=="VERIFIED"||!F(e.verifiedAt)||e.verifiedAt<=f.startMs||e.verifiedAt>now||!Object.hasOwn(x.c.market,e.winner))continue;
   const c=x.c,p=c.market,raw=validProb(c.v5,s)?c.v5:validProb(c.sparse,s)?c.sparse:null;
   // Fixed candidate weights; never select based on observed outcomes.
   const blend10=raw?mix(p,raw,.1):null,blend20=raw?mix(p,raw,.2):null;
   const confidence=Math.max(...Object.values(p)),agreement=raw&&best(raw)===best(p);
   rows.push({id:f.id,sport:s,league:f.league,stage:x.stage,y:e.winner,market:p,blend10,blend20,confidence,agreement:!!agreement});
  }
  bySport[s]={due:due.length,covered:due.length-counts.MISSING,missing:counts.MISSING,counts};
 }
 const evaluation=Object.fromEntries(S.map(s=>{
  const g=rows.filter(r=>r.sport===s);
  const arms=Object.fromEntries(["blend10","blend20"].map(k=>{const z=g.filter(r=>r[k]);return [k,{candidate:metrics(z,k),market:metrics(z,"market")}];}));
  const thresholds=Object.fromEntries([.5,.6,.7].map(t=>{const z=g.filter(r=>r.confidence>=t);return [String(t),{market:metrics(z,"market"),coverage:g.length?z.length/g.length:null,agreement:metrics(z.filter(r=>r.agreement),"market")}];}));
  return [s,{market:metrics(g,"market"),arms,thresholds}];
 }));
 return {version:V,officialChanged:false,autoPromote:false,cutoffMinutes:65,bySport,evaluation};
}
