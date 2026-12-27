// Separate, prekickoff-only football three-way challengers. No official pick,
// market snapshot, decision, odds or result is changed. No auto-promotion.
import fs from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {getRecords,sportName} from "./logic.mjs";
import {fixtureKey,SCHEMA} from "./research/collect-first.mjs";
import {identityAudit,retainedIdentity,directLeague} from "./research/fixture-integrity.mjs";
import {drawGoalProgress,opportunitySummary,DRAW_CAMPAIGN_START} from "./official-draw-goals.mjs";
import {fitDrawPrior,applyDrawPrior,freezeAdaptiveDraw,verifyAdaptiveDraw} from "./official-draw-adaptive.mjs";
import {freezeConditionalDraw,verifyConditionalDraw,CONDITIONAL_VERSION} from "./official-draw-conditional.mjs";
import {drawContext,freezeFeatureDraw,verifyFeatureDraw,featureBenchmark} from "./official-draw-feature.mjs";
import {validReviewedOfficialFinal} from "./reviewed-official-final.mjs";
import {gradeOfficialSoccerPick} from "../WisetotoAnalyzer-LiveFree/src/lib/official-soccer-settlement.mjs";
const V="official-handicap-three-way-v1",F=Number.isFinite,M=60000,D=86400000,S=["승","무","패"];
const norm=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const key=r=>fixtureKey({...r,gameDateMs:r.startMs??r.gameDateMs});
const exact=r=>key(r)+"|"+norm(r.league);
const sid=r=>JSON.stringify([r.recordId,r.marketKey]);
const lineOf=p=>{if(p?.market==="승무패")return 0;const m=String(p?.market??"").match(/^H\s*([+-]?\d+)$/);return m&&Math.abs(Number(m[1]))>=1&&Math.abs(Number(m[1]))<=3?Number(m[1]):null;};
const marketNames=m=>[m?.betName,m?.betTypeName,m?.displayName].join(" ");
const forbiddenPeriod=m=>/전반|후반|half|5이닝|연장|승부차기|extra.time|penalt/i.test(marketNames(m));
function marketKind(m,line){
 if(!m||forbiddenPeriod(m))return false;
 if(line===0)return m.type==="moneyline"&&/승무패/.test(marketNames(m))&&!/승1패|승n패|핸디|handicap/i.test(marketNames(m))&&(m.line==null||m.line===""||((typeof m.line==="number"||typeof m.line==="string")&&Number(m.line)===0));
 return m.type==="handicap"&&m.line!=null&&m.line!==""&&Number(m.line)===line;
}
function validMarket(p){
 const line=lineOf(p),m=p?.marketSnapshot;
 return line!==null&&S.includes(p.pick)&&typeof p.key==="string"&&p.key&&marketKind(m,line)&&p.modelSnapshot?.market===p.market&&p.modelSnapshot?.pick===p.pick;
}
const outcome=(h,a,line)=>h+line>a?"승":h+line<a?"패":"무";
const normalize=p=>{const z=S.reduce((n,s)=>n+p[s],0);return Object.fromEntries(S.map(s=>[s,p[s]/z]));};
const top=p=>[...S].sort((a,b)=>p[b]-p[a]||S.indexOf(a)-S.indexOf(b))[0];
const tie=p=>{const x=S.map(s=>p[s]).sort((a,b)=>b-a);return x[0]-x[1]<1e-9;};
export function handicapGrid(h,a,line){
 if(![h,a,line].every(F)||h<0||a<0||h>6||a>6||!Number.isInteger(line))return null;
 const po=x=>{const p=[Math.exp(-Math.max(.05,x))];for(let i=1;i<=12;i++)p.push(p[i-1]*Math.max(.05,x)/i);return p;};
 const hp=po(h),ap=po(a),p={"승":0,"무":0,"패":0};
 for(let i=0;i<hp.length;i++)for(let j=0;j<ap.length;j++)p[outcome(i,j,line)]+=hp[i]*ap[j];
 return normalize(p);
}
const scaleDraw=(p,f)=>normalize({...p,"무":p["무"]*f});
const identity=s=>({"win":"승","home":"승","draw":"무","lose":"패","away":"패"})[String(s??"").toLowerCase()]??null;
function quote(m,line){
 if(!marketKind(m,line)||!Array.isArray(m.selections)||m.selections.length!==3)return null;
 const odds={};
 for(const x of m.selections){
  const s=identity(x.side),label=String(x.label??"").trim(),o=Number(x.odds);
  if(!s||label!==s||s in odds||!F(o)||o<=1.02||o>100)return null;
  odds[s]=o;
 }
 const sum=S.reduce((n,s)=>n+1/odds[s],0);
 if(sum<.99||sum>1.35)return null;
 return {odds,market:normalize(Object.fromEntries(S.map(s=>[s,1/odds[s]])))};
}
const mix=(p,m,w)=>normalize(Object.fromEntries(S.map(s=>[s,w*p[s]+(1-w)*m[s]])));
const validProb=p=>p&&S.every(s=>F(p[s])&&p[s]>=0&&p[s]<=1)&&Math.abs(S.reduce((n,s)=>n+p[s],0)-1)<1e-6;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function marketKey(m){const n=Number(m?.matchSeq??m?.gameSeq??m?.seq);return F(n)&&n>0?"seq:"+n:null;}
const gridFor=(r,p)=>handicapGrid(r.footballPre?.expectedHome,r.footballPre?.expectedAway,lineOf(p));
const coherent=(p,g)=>g&&F(p.modelSnapshot?.rawProbability)&&Math.abs(g[p.pick]*100-p.modelSnapshot.rawProbability)<=.11&&g[p.pick]>=Math.max(...Object.values(g))-.0011;
// Append only genuinely new records accepted by the official PRE audit; use
// precisely the Betman snapshot served to the browser, not a later quote.
export function lockHandicapShadows(previous,accepted,feed,observedAt,now,history=[]){
 const old=previous??{version:V,locks:[]};
 if(old.version!==V||!Array.isArray(old.locks)||new Set(old.locks.map(sid)).size!==old.locks.length)throw Error("HANDICAP_SHADOW_STATE_INVALID");
 const report={newLocks:0,moneylineNewLocks:0,eligibleHandicapMarkets:0,eligibleMoneylineMarkets:0,reasons:{},moneylineReasons:{}};
 const reject=(x,line)=>{const reasons=line===0?report.moneylineReasons:report.reasons;reasons[x]=(reasons[x]??0)+1;};
 const ids=new Set(old.locks.map(sid)),added=[];
 for(const r of accepted){
  if(sportName(r.sport)!=="축구")continue;
  const markets=r.marketResults??[],eligibleMarkets=markets.filter(x=>lineOf(x)!==null);
  report.eligibleHandicapMarkets+=eligibleMarkets.filter(x=>lineOf(x)!==0).length;
  report.eligibleMoneylineMarkets+=eligibleMarkets.filter(x=>lineOf(x)===0).length;
  if(!eligibleMarkets.some(x=>lineOf(x)!==0))reject("NO_INTEGER_HANDICAP_MARKET");
  if(!eligibleMarkets.some(x=>lineOf(x)===0))reject("NO_REGULATION_MONEYLINE_MARKET",0);
  const rejectFixture=reason=>{if(eligibleMarkets.some(x=>lineOf(x)!==0))reject(reason);if(eligibleMarkets.some(x=>lineOf(x)===0))reject(reason,0);};
  if(![observedAt,now,r.capturedAt,r.startMs].every(F)||observedAt>r.capturedAt||now<r.capturedAt||now>=r.startMs||r.capturedAt-observedAt>15*M||r.verificationStatus!=="PENDING"||r.result!=null){rejectFixture("NOT_PREKICKOFF_OBSERVED");continue;}
  const found=(feed?.games??[]).filter(g=>exact(g)===exact(r)&&key(g)===key(r));
  if(found.length!==1){rejectFixture("FIXTURE_NOT_UNIQUE_EXACT");continue;}
  for(const p of eligibleMarkets){
   const id=JSON.stringify([r.id,p.key]);if(ids.has(id))continue;
   const lm=lineOf(p);
   if(!validMarket(p)||markets.filter(x=>x.key===p.key).length!==1||!/^seq:\d+$/.test(p.key)||(lm===0&&eligibleMarkets.filter(x=>lineOf(x)===0).length!==1)){reject("FROZEN_MARKET_INVALID",lm);continue;}
   const ms=found[0].markets.filter(m=>marketKey(m)===p.key),g=gridFor(r,p),q=ms.length===1?quote(ms[0],lm):null;
   if(!q||!coherent(p,g)||p.odds!==q.odds[p.pick]||!F(p.marketProbability)||Math.abs(p.marketProbability-100*q.market[p.pick])>.11){reject("MODEL_OR_THREE_WAY_QUOTE_MISMATCH",lm);continue;}
   const w=p.modelSnapshot?.calibrationWeight;
   if(!F(w)||w<.42||w>.70||!F(p.probability)||Math.abs(p.probability-100*mix(g,q.market,w)[p.pick])>.8){reject("ORIGINAL_CALIBRATION_MISMATCH",lm);continue;}
   const calibrated=mix(g,q.market,w),draw15=scaleDraw(calibrated,1.15);
   // Keep historical handicap commitments byte-for-byte unchanged. The
   // regulation 1X2 candidate has line=0 and an independent cohort.
   const entry={version:V,recordId:r.id,marketKey:p.key,identity:exact(r),startMs:r.startMs,capturedAt:r.capturedAt,observedAt,lockedAt:now,line:lm,officialPick:p.pick,officialProbability:p.probability/100,weight:w,odds:q.odds,poisson:g,market:q.market,calibrated,draw15,...lm===0?{draw30:scaleDraw(calibrated,1.30)}:{},adaptiveDraw:freezeAdaptiveDraw(g,q.market,lm,observedAt,history,r.id)};
   const conditionalDraw=freezeConditionalDraw(g,q.market,lm,observedAt,history,r.id);
   if(conditionalDraw)entry.conditionalDraw=conditionalDraw;
   const featureDraw=freezeFeatureDraw(g,q.market,drawContext(r.footballPre,r.league),lm,observedAt,history,r.id);
   if(featureDraw)entry.featureDraw=featureDraw;
   added.push(entry);ids.add(id);
  }
 }
 report.newLocks=added.filter(l=>l.line!==0).length;
 report.moneylineNewLocks=added.filter(l=>l.line===0).length;
 return {state:added.length?{...old,locks:[...old.locks,...added]}:old,report};
}
const allowed={ESPN:["ESPN_SCOREBOARD_FINAL","ESPN_EXPLICIT_REGULATION_PERIODS_FINAL","ESPN_CUP_SUMMARY_REGULATION_FINAL","ESPN_ID_FIFA_OFFICIAL_ZERO_AFTER_120"],JLEAGUE:["JLEAGUE_OFFICIAL_J2_FULL_TIME","JLEAGUE_CUP_OFFICIAL_REGULATION_FINAL","JLEAGUE_CUP_EXPLICIT_REGULATION_FINAL","JLEAGUE_CUP_OFFICIAL_90MIN_FINAL"],KLEAGUE:["KLEAGUE_OFFICIAL_FE_Y_MATCH","KLEAGUE_PLAYOFF_REGULATION_CROSSCHECK"],API_FOOTBALL:["API_FOOTBALL_EXACT_FT"]};
export function independentResults(rows,ledger,now){
 const active=ledger?.schema===SCHEMA?ledger.records:[],audit=identityAudit(active,now),owner=new Map(),rawBy=new Map();
 for(const r of rows){const id=exact(r),v=rawBy.get(id)??[];v.push(r);rawBy.set(id,v);}
 const claims=new Map();
 const add=(scope,id,k)=>{if(!id)return;const q=scope+"|"+id,a=owner.get(q)??new Set();a.add(k);owner.set(q,a);};
 for(const l of active)for(const p of retainedIdentity(l,now))if(p.provider!=="SPORTSAPI")add(p.provider+"|"+p.scope,p.id,exact(l));
 for(const r of rows){
  const p=r.independentFinal;
  if(p?.source&&p.providerGameId)add(p.source+"|"+(p.source==="ESPN"?"축구:"+directLeague(r):"축구:"+norm(r.league)),String(p.providerGameId),exact(r));
 }
 for(const r of rows){
  const h=r.result?.homeScore,a=r.result?.awayScore;
  if(r.sport!=="축구"||r.verificationStatus!=="VERIFIED"||!F(r.capturedAt)||r.capturedAt<=0||r.capturedAt>=r.startMs||!F(r.verifiedAt)||r.verifiedAt<=r.startMs||r.verifiedAt>now||![h,a].every(x=>Number.isInteger(x)&&x>=0&&x<=30)||rawBy.get(exact(r))?.length!==1)continue;
  const l=active.filter(x=>exact(x)===exact(r)),p=r.independentFinal;
  if(l.length===1){
   const x=l[0];
   if(audit.blocked.has(x.key)||x.identityQuarantine||x.key!==key(r)||x.verdict!=="VERIFIED"||!F(x.verifiedAt)||x.verifiedAt<=r.startMs||x.verifiedAt>now||!allowed[x.resultSource]?.includes(x.finalEvidence)||x.final?.homeScore!==h||x.final?.awayScore!==a)continue;
   const id=retainedIdentity(x,now).find(y=>y.provider===x.resultSource&&y.id===String(x.finalProviderGameId));
   if(!id||owner.get(id.provider+"|"+id.scope+"|"+id.id)?.size!==1)continue;
   claims.set(r.id,{h,a,verifiedAt:Math.max(x.verifiedAt,r.verifiedAt)});
  }else if(l.length===0&&p?.origin==="HISTORICAL_RESULT_ONLY"&&p.ledgerKey===key(r)&&p.verifiedAt<=r.verifiedAt&&validReviewedOfficialFinal(r,p.source,p.providerGameId,p.evidence,r.result,p.verifiedAt,now)&&owner.get(p.source+"|축구:"+norm(r.league)+"|"+p.providerGameId)?.size===1){
   claims.set(r.id,{h,a,verifiedAt:r.verifiedAt});
  }else if(l.length===0&&p?.origin==="HISTORICAL_RESULT_ONLY"&&p.source==="ESPN"&&p.evidence==="ESPN_SCOREBOARD_FINAL"&&p.ledgerKey===key(r)&&directLeague(r)&&/^\d+$/.test(String(p.providerGameId))&&F(p.verifiedAt)&&p.verifiedAt>r.startMs&&p.verifiedAt<=r.verifiedAt&&owner.get("ESPN|축구:"+directLeague(r)+"|"+p.providerGameId)?.size===1){
   claims.set(r.id,{h,a,verifiedAt:r.verifiedAt});
  }
 }
 return claims;
}
// Only original coherent PRE and exact independent regulation results can
// enter calibration. The later of ledger and official verification is used.
function historyRows(rows,truth,locks=[]){
 const out=[],byLock=new Map();
 for(const l of locks){const k=sid(l),g=byLock.get(k)??[];g.push(l);byLock.set(k,g);}
 for(const r of rows){
  const y=truth.get(r.id);if(!y)continue;
  for(const p of (r.marketResults??[]).filter(x=>lineOf(x)!==null)){
   if(!validMarket(p)||(r.marketResults??[]).filter(x=>x.key===p.key).length!==1)continue;
   const g=gridFor(r,p),grade=gradeOfficialSoccerPick(p,{homeScore:y.h,awayScore:y.a});
   if(!coherent(p,g)||!grade||grade.resultStatus!==p.resultStatus||!S.includes(grade.actualLabel))continue;
   const ctx=drawContext(r.footballPre,r.league),line=lineOf(p),ls=byLock.get(JSON.stringify([r.id,p.key]))??[],l=ls.length===1?ls[0]:null;
   // Market quote is available only when its actual frozen PRE lock matches
   // both identity and original snapshot, including its full three-way odds.
   const marketFromOdds=l?.odds&&S.every(k=>F(l.odds[k])&&l.odds[k]>1.02&&l.odds[k]<=100)?normalize(Object.fromEntries(S.map(k=>[k,1/l.odds[k]]))):null;
   const qt=l&&l.version===V&&l.identity===exact(r)&&l.startMs===r.startMs&&l.capturedAt===r.capturedAt&&F(l.observedAt)&&F(l.lockedAt)&&l.observedAt<=r.capturedAt&&r.capturedAt<=l.lockedAt&&l.lockedAt<r.startMs&&l.line===line&&l.officialPick===p.pick&&l.officialProbability===p.probability/100&&p.odds===l.odds?.[p.pick]&&F(p.marketProbability)&&Math.abs(p.marketProbability-100*l.market?.[p.pick])<=.11&&validProb(l.market)&&same(marketFromOdds,l.market)&&same(l.poisson,g)?{observedAt:l.observedAt,probabilities:l.market}:null;
   out.push({recordId:r.id,marketKey:p.key,line,startMs:r.startMs,capturedAt:r.capturedAt,verifiedAt:y.verifiedAt,pDraw:g["무"],raw:g,actual:grade.actualLabel,context:ctx,score:[y.h,y.a],quote:qt});
  }
 }
 return out;
}
export function buildDrawCalibrationHistory(rows,ledger,cutoff,locks=[]){
 if(!F(cutoff)||!Array.isArray(rows))return [];
 return historyRows(rows,independentResults(rows,ledger,cutoff),locks);
}
const summary=(g,k)=>{
 const hit=g.filter(r=>r[k]===r.actual).length;
 return {n:g.length,hit,miss:g.length-hit,accuracy:g.length?hit/g.length:null};
};
const metrics=(g,k)=>{
 const a=summary(g,k+"Pick");
 if(!g.length)return {...a,brier:null,logLoss:null};
 return {...a,brier:g.reduce((n,r)=>n+S.reduce((z,s)=>z+(r[k][s]-(r.actual===s?1:0))**2,0),0)/g.length,logLoss:g.reduce((n,r)=>n-Math.log(Math.max(1e-12,r[k][r.actual])),0)/g.length};
};
export function handicapReview(state,ledger,now,{campaignStart=DRAW_CAMPAIGN_START}={}){
 const rows=getRecords(state),truth=independentResults(rows,ledger,now),historical=[],byId=new Map(rows.map(r=>[r.id,r])),excluded={};
 const skip=x=>excluded[x]=(excluded[x]??0)+1;
 const priorHistory=historyRows(rows,truth,state.meta?.officialHandicapShadow?.locks??[]);
 for(const r of rows){
  const y=truth.get(r.id);if(!y)continue;
  for(const p of (r.marketResults??[]).filter(x=>lineOf(x)!==null)){
   if(!validMarket(p)||(r.marketResults??[]).filter(x=>x.key===p.key).length!==1){skip("INVALID_MARKET");continue;}
   const grade=gradeOfficialSoccerPick(p,{homeScore:y.h,awayScore:y.a});
   if(!grade||grade.resultStatus!==p.resultStatus){skip("FROZEN_GRADE_CONFLICT");continue;}
   const line=lineOf(p),g=gridFor(r,p);
   // No historical three-way odds: purely diagnostic, never actual shadow.
   historical.push({recordId:r.id,line,actual:grade.actualLabel,official:p.pick,margin:y.h-y.a,drawBoundary:grade.actualLabel==="무",...coherent(p,g)?{poisson:top(g),draw15:top(scaleDraw(g,1.15)),draw30:top(scaleDraw(g,1.30))}:{}});
  }
 }
 const locks=state.meta?.officialHandicapShadow?.locks??[],shadow=[],pending=[],validLocks=[];
 const seen=new Set();
 for(const l of locks){
  if(seen.has(sid(l))){skip("DUPLICATE_SHADOW_LOCK");continue;}seen.add(sid(l));
  const r=byId.get(l.recordId),p=r?.marketResults?.find(x=>x.key===l.marketKey),y=truth.get(l.recordId);
  if(l.version!==V||!r||!p||!validMarket(p)||l.identity!==exact(r)||l.startMs!==r.startMs||l.capturedAt!==r.capturedAt||![l.observedAt,l.lockedAt].every(F)||l.observedAt>l.capturedAt||l.lockedAt<l.capturedAt||l.lockedAt>=l.startMs||l.lockedAt>now||l.line!==lineOf(p)||l.officialPick!==p.pick||l.officialProbability!==p.probability/100||!["poisson","market","calibrated","draw15"].every(k=>validProb(l[k]))||!same(l.poisson,gridFor(r,p))||!same(l.calibrated,mix(l.poisson,l.market,l.weight))||!same(l.draw15,scaleDraw(l.calibrated,1.15))||(l.line===0&&(!validProb(l.draw30)||!same(l.draw30,scaleDraw(l.calibrated,1.30))))||(l.adaptiveDraw!==undefined&&!verifyAdaptiveDraw(l.adaptiveDraw,l.poisson,l.market,l.line,l.observedAt))||(l.conditionalDraw!==undefined&&!verifyConditionalDraw(l.conditionalDraw,l.poisson,l.market,l.line,l.observedAt))||(l.featureDraw!==undefined&&!verifyFeatureDraw(l.featureDraw,l.poisson,l.market,drawContext(r.footballPre,r.league),l.line,l.observedAt))){skip("SHADOW_LOCK_INTEGRITY");continue;}
  validLocks.push(l);
  if(!y){pending.push(l);continue;}
  const grade=gradeOfficialSoccerPick(p,{homeScore:y.h,awayScore:y.a});
  if(!grade||grade.resultStatus!==p.resultStatus){skip("SHADOW_GRADE_CONFLICT");continue;}
  shadow.push({...l,featureContext:drawContext(r.footballPre,r.league),actual:grade.actualLabel,poissonPick:top(l.poisson),marketPick:top(l.market),calibratedPick:top(l.calibrated),draw15Pick:top(l.draw15),...l.line===0?{draw30Pick:top(l.draw30)}:{},...l.adaptiveDraw?{adaptive:l.adaptiveDraw.probabilities,adaptivePick:l.adaptiveDraw.pick,closeDraw:l.adaptiveDraw.probabilities,closeDrawPick:l.adaptiveDraw.closeDrawPick}:{}});
 }
 // Multiple lines on one fixture cannot artificially inflate a paired
 // sample. The full-time result cohort is never mixed into handicap.
 const distinct=g=>[...new Map([...g].sort((a,b)=>a.marketKey.localeCompare(b.marketKey)).reverse().map(r=>[r.recordId,r])).values()];
 const drawAudit=(g,k)=>({actualDraw:g.filter(r=>r.actual==="무").length,predictedDraw:g.filter(r=>r[k]==="무").length,drawHit:g.filter(r=>r.actual==="무"&&r[k]==="무").length,drawMiss:g.filter(r=>r.actual==="무"&&r[k]!=="무").length,falseDraw:g.filter(r=>r.actual!=="무"&&r[k]==="무").length});
 const paired=(g,a,b)=>({candidateOnly:g.filter(r=>r[a]===r.actual&&r[b]!==r.actual).length,baselineOnly:g.filter(r=>r[a]!==r.actual&&r[b]===r.actual).length});
 const walkForward=isMoneyline=>{
  const rows=priorHistory.filter(r=>isMoneyline?r.line===0:r.line!==0);
  const g=distinct(rows).map(r=>{const fit=fitDrawPrior(priorHistory,r.line,r.capturedAt,r.recordId),adjusted=applyDrawPrior(r.raw,fit);return {...r,fit,rawPick:top(r.raw),adjusted,adjustedPick:top(adjusted)};});
  const fitted=g.filter(r=>r.fit.reason==="FIT_PRIOR_ONLY");
  const report=x=>({raw:metrics(x,"raw"),adjusted:metrics(x,"adjusted"),rawDraw:drawAudit(x,"rawPick"),adjustedDraw:drawAudit(x,"adjustedPick"),paired:paired(x,"adjustedPick","rawPick")});
  return {diagnosticOnly:true,strictPriorVerified:true,marketComparisonAvailable:false,all:report(g),fittedOnly:report(fitted),fittedFixtures:fitted.length};
 };
 // Choose the representative from the original PRE *before looking at
 // which results have settled*. A different line cannot replace a missing
 // or unverified first line and inflate the paired sample.
 const campaignRows=rows.filter(r=>r.sport==="축구"&&F(r.capturedAt)&&r.capturedAt>=campaignStart&&r.capturedAt<=now&&F(r.startMs)&&r.startMs>r.capturedAt);
 const adaptiveReport=(isMoneyline,gradedRows)=>{
  const belongs=l=>isMoneyline?l.line===0:l.line!==0;
  const hasMarket=p=>lineOf(p)!==null&&belongs({line:lineOf(p)});
  const source=campaignRows.filter(r=>(r.marketResults??[]).some(hasMarket));
  const sourceIds=new Map(),sourceKeys=new Map();
  for(const r of source){sourceIds.set(r.id,(sourceIds.get(r.id)??0)+1);sourceKeys.set(exact(r),(sourceKeys.get(exact(r))??0)+1);}
  const reps=new Map(),allExpected=new Set();let conflictingFixtures=0,invalidMarkets=0,unusableFixtures=0;
  for(const r of source){
   if(typeof r.id!=="string"||!r.id||!key(r)||!norm(r.league)||sourceIds.get(r.id)!==1||sourceKeys.get(exact(r))!==1){conflictingFixtures++;continue;}
   const pm=(r.marketResults??[]).filter(hasMarket),usable=pm.filter(p=>validMarket(p)&&/^seq:\d+$/.test(p.key)&&(r.marketResults??[]).filter(x=>x.key===p.key).length===1&&coherent(p,gridFor(r,p)));
   invalidMarkets+=pm.length-usable.length;
   if(isMoneyline&&pm.length!==1||!usable.length){unusableFixtures++;continue;}
   usable.sort((a,b)=>a.key.localeCompare(b.key));
   for(const p of usable)allExpected.add(JSON.stringify([r.id,p.key]));
   reps.set(r.id,{recordId:r.id,marketKey:usable[0].key,startMs:r.startMs,line:lineOf(usable[0])});
  }
  const expectedIds=new Set([...reps.values()].map(sid)),activeLocks=validLocks.filter(l=>belongs(l)&&l.adaptiveDraw&&allExpected.has(sid(l))&&l.lockedAt>=campaignStart);
  const lockIds=new Set(activeLocks.map(sid)),representativeLocks=activeLocks.filter(l=>expectedIds.has(sid(l)));
  const g=gradedRows.filter(r=>r.adaptiveDraw&&expectedIds.has(sid(r))&&lockIds.has(sid(r))),gradedIds=new Set(g.map(sid));
  const pendingRep=representativeLocks.filter(l=>!gradedIds.has(sid(l)));
  const days=g.length?Math.floor((Math.max(...g.map(r=>r.startMs))-Math.min(...g.map(r=>r.startMs)))/D):0;
  const base=summary(g,"officialPick"),market=metrics(g,"market"),poisson=metrics(g,"poisson"),adaptive=metrics(g,"adaptive"),closeDraw={...metrics(g,"closeDraw"),probabilitySource:"SAME_FROZEN_VECTOR_AS_ADAPTIVE"};
  const baseDraw=drawAudit(g,"officialPick"),modelDraw=drawAudit(g,"adaptivePick"),closeDrawStats=drawAudit(g,"closeDrawPick");
  const fitted=g.filter(r=>r.adaptiveDraw.fit.reason==="FIT_PRIOR_ONLY").length;
  const coverage={integrityOk:!excluded.DUPLICATE_SHADOW_LOCK&&!excluded.SHADOW_LOCK_INTEGRITY&&!excluded.SHADOW_GRADE_CONFLICT&&F(campaignStart)&&campaignStart<=now,expectedFixtures:source.length,expectedMarkets:allExpected.size,lockedMarkets:activeLocks.length,missingMarkets:allExpected.size-activeLocks.length,conflictingFixtures,invalidMarkets,unusableFixtures,expectedRepresentativeFixtures:reps.size,lockedRepresentativeFixtures:representativeLocks.length,missingRepresentativeFixtures:reps.size-representativeLocks.length+unusableFixtures,verifiedRepresentativeFixtures:g.length,pendingRepresentativeFixtures:pendingRep.length,overdueRepresentativeFixtures:pendingRep.filter(l=>l.startMs<=now-6*60*M).length,representativePolicy:"FIRST_STABLE_COHERENT_PRE_MARKET_NO_RESULT_BASED_SUBSTITUTION"};
  const report={locks:activeLocks.length,verifiedFixtures:g.length,fittedFixtures:fitted,spanDays:days,base,market,poisson,adaptive,closeDraw,draw:{base:baseDraw,market:drawAudit(g,"marketPick"),adaptive:modelDraw,closeDraw:closeDrawStats},pairedVsOfficial:{adaptive:paired(g,"adaptivePick","officialPick"),closeDraw:paired(g,"closeDrawPick","officialPick")},pairedVsMarket:{adaptive:paired(g,"adaptivePick","marketPick"),closeDraw:paired(g,"closeDrawPick","marketPick")},requiredFixtures:80,requiredFittedFixtures:80,requiredDays:28,marketBenchmarkRequired:true,officialChanged:false,autoPromote:false};
  const goals=drawGoalProgress(report,coverage);
  // Strictly additive research cohort: never retroactively score a new
  // candidate on old locks or remove them from the ongoing campaign.
  const candidateLocks=representativeLocks.filter(l=>l.conditionalDraw);
  const c=g.filter(r=>r.conditionalDraw).map(r=>({...r,conditional:r.conditionalDraw.forecast.probabilities,conditionalPick:r.conditionalDraw.forecast.pick}));
  const cDays=c.length?Math.floor((Math.max(...c.map(r=>r.startMs))-Math.min(...c.map(r=>r.startMs)))/D):0;
  const cFitted=c.filter(r=>r.conditionalDraw.forecast.fit.reason==="FIT_PRIOR_ONLY").length;
  const conditionalResearch={version:CONDITIONAL_VERSION,diagnosticOnly:false,researchOnly:true,legacyRepresentativeLocks:representativeLocks.length-candidateLocks.length,lockedFixtures:candidateLocks.length,verifiedFixtures:c.length,fittedFixtures:cFitted,spanDays:cDays,requiredFixtures:80,requiredFittedFixtures:80,requiredDays:28,sampleAndTimeMet:c.length>=80&&cFitted>=80&&cDays>=28,official:summary(c,"officialPick"),market:metrics(c,"market"),poisson:metrics(c,"poisson"),adaptive:metrics(c,"adaptive"),conditional:metrics(c,"conditional"),draw:{official:drawAudit(c,"officialPick"),conditional:drawAudit(c,"conditionalPick")},pairedVsOfficial:paired(c,"conditionalPick","officialPick"),manualReviewReady:false,autoPromote:false,officialChanged:false};
  return {...report,conditionalResearch,manualReviewReady:goals.adaptive.manualReviewReady,closeDrawManualReviewReady:goals.closeDraw.manualReviewReady,goalProgress:goals};
 };
 const retrospective=g=>{
  const hist=g.filter(r=>r.poisson);
  return {...summary(g,"official"),fixtures:new Set(g.map(r=>r.recordId)).size,actualHandicapDraw:g.filter(r=>r.drawBoundary).length,missOnHandicapDraw:g.filter(r=>r.drawBoundary&&r.official!=="무").length,oneGoalMargin:g.filter(r=>Math.abs(r.margin)===1).length,coherentPoisson:hist.length,diagnosticOnly:true,draw:drawAudit(g,"official"),scoreOnly:{official:summary(hist,"official"),poisson:summary(hist,"poisson"),draw15:summary(hist,"draw15"),draw30:summary(hist,"draw30")},byLine:Object.fromEntries([...new Set(g.map(r=>r.line))].map(line=>[line,summary(g.filter(r=>r.line===line),"official")]))};
 };
 const prospective=(isMoneyline)=>{
  const belongs=l=>isMoneyline?l.line===0:l.line!==0,rows=shadow.filter(belongs),unique=distinct(rows);
  const days=unique.length?Math.floor((Math.max(...unique.map(r=>r.startMs))-Math.min(...unique.map(r=>r.startMs)))/D):0;
  const base=summary(unique,"officialPick"),poisson=metrics(unique,"poisson"),market=metrics(unique,"market"),calibrated=metrics(unique,"calibrated"),draw15=metrics(unique,"draw15");
  const promotionReady=unique.length>=80&&days>=28&&calibrated.accuracy-base.accuracy>=.03&&calibrated.brier<=poisson.brier&&calibrated.logLoss<=poisson.logLoss&&calibrated.accuracy>=market.accuracy&&calibrated.brier<=market.brier&&calibrated.logLoss<=market.logLoss&&drawAudit(unique,"calibratedPick").drawHit>drawAudit(unique,"officialPick").drawHit;
  return {locks:locks.filter(belongs).length,pending:pending.filter(belongs).length,verifiedMarkets:rows.length,verifiedFixtures:unique.length,spanDays:days,base,poisson,market,calibrated,draw15,...isMoneyline?{draw30:metrics(unique,"draw30")}: {},draw:{base:drawAudit(unique,"officialPick"),poisson:drawAudit(unique,"poissonPick"),market:drawAudit(unique,"marketPick"),calibrated:drawAudit(unique,"calibratedPick"),draw15:drawAudit(unique,"draw15Pick"),...isMoneyline?{draw30:drawAudit(unique,"draw30Pick")}:{}},changedSelection:unique.filter(r=>r.officialPick!==r.calibratedPick).length,adaptiveDraw:adaptiveReport(isMoneyline,rows),requiredFixtures:80,requiredDays:28,manualReviewReady:promotionReady,status:promotionReady?"MANUAL_REVIEW_ONLY":"HOLD_OFFICIAL_MODEL"};
 };
 const regular=retrospective(historical.filter(r=>r.line===0));
 // Do not label ordinary draws as handicap draws in the public summary.
 const {actualHandicapDraw,missOnHandicapDraw,byLine,...regularStats}=regular;
 return {version:V,at:now,officialChanged:false,autoPromote:false,
  drawCampaign:{startedAt:campaignStart,requiredFixturesPerCohort:80,requiredSpanDays:28,sourceOpportunityCoverage:opportunitySummary(ledger,rows,now,campaignStart,{fixtureIdentity:r=>key(r)&&norm(r.league)?exact(r):null,blocked:identityAudit(ledger?.records??[],now).blocked})},
  historical:{...retrospective(historical.filter(r=>r.line!==0)),adaptiveWalkForward:walkForward(false)},prospective:prospective(false),
  matchResult:{historical:{...regularStats,adaptiveWalkForward:walkForward(true)},prospective:prospective(true)},featureResearch:featureBenchmark(validLocks,shadow,priorHistory),excluded};
}
async function run(){
 const root=process.env.WISETOTO_STATE_ROOT??"automation-state",read=name=>fs.readFile(root+"/"+name,"utf8").then(JSON.parse);
 const [state,ledger]=await Promise.all([read("state.json"),read("collect-first-state.json")]);
 const out=handicapReview(state,ledger,Date.now());
 if(!process.argv.includes("--audit-only"))await fs.writeFile(root+"/official-handicap-review.json",JSON.stringify(out,null,2)+"\n");
 console.log("OFFICIAL_HANDICAP_REVIEW "+JSON.stringify(out));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run();
