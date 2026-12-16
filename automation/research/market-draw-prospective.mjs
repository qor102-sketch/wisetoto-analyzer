// Independent fixed candidate, not an official prediction or retrospective repair.
import {loadCompetitionArchive} from "./competition-cc0.mjs";
import {recentHistory,resolvePoisson,finalProof} from "./poisson120-prospective.mjs";
import {predict} from "./goal-distribution-research.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {identityAudit} from "./fixture-integrity.mjs";
import {validProb,metric,blend} from "./competition-strength.mjs";
import {createHash} from "node:crypto";
const M=60000,D=86400000,F=Number.isFinite,V="market-draw-prospective-v1",S=["win","draw","lose"],stages=["primary","reserve"];
const leagues=new Set(["잉글랜드 프리미어리그","스페인 라리가","이탈리아 세리에A","독일 분데스리가","프랑스 리그1","네덜란드 에레디비시","포르투갈 프리메이라리가"]);
const scope=f=>f.sport==="축구"&&leagues.has(f.league);
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
function group(rs,fn){const m=new Map();for(const r of rs){const k=fn(r),g=m.get(k)??[];g.push(r);m.set(k,g);}return m;}
const indices=(fs,rs,t)=>({ids:group(fs,f=>f.id),keys:group(fs,key),ledger:group(rs,r=>r.key),audit:identityAudit(rs,t)});
const unique=(f,k,x)=>!!k&&x.ids.get(f.id)?.length===1&&x.keys.get(k)?.length===1&&(x.ledger.get(k)?.length??0)<=1&&!x.audit.blocked.has(k);
function quote(m){const c=m?.choices;if(!Array.isArray(c)||c.length!==3||new Set(c.map(x=>x.side)).size!==3||c.some(x=>!F(x.odds)||x.odds<=1))return null;const p=Object.fromEntries(c.map(x=>[x.side,x.p]));return validProb(p)?p:null;}
export function drawAdjust(p,multiplier){if(!validProb(p)||![1.1,1.25].includes(multiplier))return null;const n=1+p.draw*(multiplier-1);return {win:p.win/n,draw:p.draw*multiplier/n,lose:p.lose/n};}
const inStage=(lead,s)=>s==="primary"?lead>=65*M&&lead<=180*M:lead>180*M&&lead<=2880*M;
let archive;
export function lockMarketDraw(fixtures,markets,records,previous,now,asOf,{archive:provided}={}){
 if(![now,asOf].every(F)||asOf>now||now-asOf>5*M)return {activation:previous,locked:0};
 const a=F(previous)?previous:asOf;
 if(asOf<a||now>=a+28*D)return {activation:previous,locked:0};
 const x=indices(fixtures,records,asOf),due=fixtures.flatMap(f=>{
  if(!scope(f)||f.truth||!F(f.firstSeenAt)||f.firstSeenAt>asOf||f.startMs>=a+28*D||!unique(f,key(f),x)||!quote(markets.get(f.id))||f.marketDrawV1&&f.marketDrawV1.version!==V)return [];
  return stages.filter(s=>inStage(f.startMs-now,s)&&!f.marketDrawV1?.[s]).map(s=>({f,s}));
 });
 if(!due.length)return {activation:previous,locked:0};
 const base=provided??(archive??=loadCompetitionArchive());if(base.duplicateIds)throw Error("MARKET_DRAW_ARCHIVE_DUPLICATES");
 const h=recentHistory(base,records,asOf);let locked=0;
 for(const {f,s} of due){
  const m=resolvePoisson(f,asOf,h.archive),p=m.reason==="MODELED"?predict({id:null,competition:m.competition,home:m.homeId,away:m.awayId,startMs:f.startMs},h.archive.rows,asOf,{simulated:false}):null;
  const market=quote(markets.get(f.id)),poisson=validProb(p?.p120)?p.p120:null,mix20=poisson?blend(market,poisson,.2):null;
  const history=h.added.filter(r=>r.competition===m.competition).sort((a,b)=>a.id.localeCompare(b.id));
  f.marketDrawV1={...(f.marketDrawV1??{version:V}),[s]:{asOf,lockedAt:now,market,poisson,mix20,draw10:drawAdjust(mix20,1.1),draw25:drawAdjust(mix20,1.25),reason:mix20?"MODELED":m.reason,archiveHash:base.sourceHash,ledgerHash:createHash("sha256").update(JSON.stringify(history)).digest("hex"),ledgerRows:history.length,officialChanged:false}};
  locked++;
 }
 return {activation:locked?a:previous,locked};
}
function select(f,a,now,s){
 const c=f.marketDrawV1?.[s];
 return f.marketDrawV1?.version===V&&c&&[a,c.asOf,c.lockedAt,f.startMs,f.firstSeenAt].every(F)&&c.asOf>=a&&c.asOf>=f.firstSeenAt&&c.lockedAt>=c.asOf&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=now&&inStage(f.startMs-c.lockedAt,s)&&f.startMs<a+28*D&&validProb(c.market)?c:null;
}
export function evaluateMarketDraw(fixtures,records,now){
 const x=indices(fixtures,records,now);let changed=0;
 for(const f of fixtures.filter(f=>f.marketDrawV1?.version===V)){
  const k=key(f),r=x.ledger.get(k)?.[0],y=finalProof(r,now),ok=y&&r.sport===f.sport&&r.league===f.league&&r.startMs===f.startMs;
  const status=!unique(f,k,x)||ok&&f.truth&&f.truth.winner!==y?"QUARANTINED":ok?"VERIFIED":"PENDING",n={status,y:status==="VERIFIED"?y:null,verifiedAt:status==="VERIFIED"?r.verifiedAt:null},old=f.marketDrawEvaluation;
  if(!old||Object.keys(n).some(k=>old[k]!==n[k])){f.marketDrawEvaluation={...n,observedAt:now};changed++;}
 }return changed;
}
const top=p=>S.slice().sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0],arms=["market","poisson","mix20","draw10","draw25"];
function summary(g){return Object.fromEntries(arms.map(k=>[k,{...metric(g,k),drawCalls:g.filter(r=>top(r[k])==="draw").length,drawHits:g.filter(r=>r.y==="draw"&&top(r[k])==="draw").length}]));}
function paired(g,k,b){let both=0,candidateOnly=0,baselineOnly=0,neither=0;for(const r of g){const a=top(r[k])===r.y,z=top(r[b])===r.y;if(a&&z)both++;else if(a)candidateOnly++;else if(z)baselineOnly++;else neither++;}return {n:g.length,both,candidateOnly,baselineOnly,neither};}
export function marketDrawReport(state,now){
 const a=state.marketDrawStartedAt,base={version:V,officialChanged:false,autoPromote:false,windowDays:28,primaryCandidate:"draw25",mixPoissonWeight:.2,drawMultiplier:1.25,primaryLead:[65,180],reserveLeadExclusive:[180,2880]};
 if(!F(a))return {...base,status:"NOT_STARTED",locked:0,graded:0};
 const fs=(state.fixtures??[]).filter(scope);
 const report=s=>{
  const cutoff=s==="primary"?65:180,locks=fs.map(f=>({f,c:select(f,a,now,s)})).filter(x=>x.c),due=fs.filter(f=>F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-cutoff*M&&f.startMs-cutoff*M>=a&&f.startMs-cutoff*M<=now&&f.startMs<a+28*D);
  const g=locks.filter(({f,c})=>f.marketDrawEvaluation?.status==="VERIFIED"&&F(f.marketDrawEvaluation.verifiedAt)&&f.marketDrawEvaluation.verifiedAt>f.startMs&&f.marketDrawEvaluation.verifiedAt<=now&&arms.every(k=>validProb(c[k]))).map(({f,c})=>({...c,y:f.marketDrawEvaluation.y,league:f.league}));
  const confidence=[.5,.55,.6,.65,.7].map(threshold=>{const subset=g.filter(r=>Math.max(...Object.values(r.draw25))>=threshold),selectedLocks=locks.filter(({c})=>validProb(c.draw25)&&Math.max(...Object.values(c.draw25))>=threshold).length;return {threshold,selectedLocks,lockedCoverage:locks.length?selectedLocks/locks.length:null,gradedCoverage:g.length?subset.length/g.length:null,sameSubset:summary(subset)};});
  return {locked:locks.length,modeled:locks.filter(({c})=>validProb(c.draw25)).length,graded:g.length,deadline:{due:due.length,covered:due.filter(f=>select(f,a,now,s)).length,missing:due.filter(f=>!select(f,a,now,s)).length},draws:g.filter(r=>r.y==="draw").length,matched:summary(g),pairedVsMarket:paired(g,"draw25","market"),pairedVsPoisson:paired(g,"draw25","poisson"),confidence,byLeague:Object.fromEntries([...leagues].map(l=>[l,summary(g.filter(r=>r.league===l))]))};
 };
 const primary=report("primary"),reserve=report("reserve");
 return {...base,status:now<a+28*D?"COLLECTING":"REVIEW_REQUIRED",startedAt:a,endsAt:a+28*D,locked:primary.locked+reserve.locked,graded:primary.graded+reserve.graded,primary,reserve,uniqueFixtures:fs.filter(f=>stages.some(s=>select(f,a,now,s))).length,stageCountsNotPooled:true};
}
