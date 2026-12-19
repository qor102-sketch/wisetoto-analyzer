import {evaluateMarketDraw,marketDrawReport} from "./market-draw-prospective.mjs";
// Separate long-lead research; primary 180–65 minute cohorts remain unchanged.
import {loadCompetitionArchive} from "./competition-cc0.mjs";
import {recentHistory,resolvePoisson,finalProof,poissonReport,evaluatePoisson} from "./poisson120-prospective.mjs";
import {eloReport,evaluateElo} from "./poisson-elo-prospective.mjs";
import {predict} from "./goal-distribution-research.mjs";
import {selectLock,unifiedEvaluation,unifiedReport} from "./unified-lock.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {identityAudit,markResearchIdentityQuarantine} from "./fixture-integrity.mjs";
import {validProb,metric,blend} from "./competition-strength.mjs";
import {createHash} from "node:crypto";
const M=60000,D=86400000,F=Number.isFinite,V="model-long-lead-reserve-v1",S=["win","draw","lose"];
const leagues=new Set(["잉글랜드 프리미어리그","스페인 라리가","이탈리아 세리에A","독일 분데스리가","프랑스 리그1","네덜란드 에레디비시","포르투갈 프리메이라리가"]);
const scope=f=>f.sport==="축구"&&leagues.has(f.league);
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
const group=(rs,fn)=>{const m=new Map();for(const r of rs){const k=fn(r),g=m.get(k)??[];g.push(r);m.set(k,g);}return m;};
const indices=(fs,rs,t)=>({ids:group(fs,f=>f.id),keys:group(fs,key),ledger:group(rs.filter(r=>typeof r.key==="string"),r=>r.key),audit:identityAudit(rs.filter(r=>typeof r.key==="string"),t)});
const unique=(f,k,x)=>!!k&&x.ids.get(f.id)?.length===1&&x.keys.get(k)?.length===1&&(x.ledger.get(k)?.length??0)<=1&&!x.audit.blocked.has(k);
const quote=m=>{const c=m?.choices;if(!Array.isArray(c)||c.length!==3||new Set(c.map(x=>x.side)).size!==3||c.some(x=>!F(x.odds)||x.odds<=1))return null;const p=Object.fromEntries(c.map(x=>[x.side,x.p]));return validProb(p)?p:null;};
let archive;
export function lockModelReserve(fixtures,markets,records,previous,now,asOf,{archive:provided}={}){
 if(![now,asOf].every(F)||asOf>now||now-asOf>5*M)return {activation:previous,locked:0};
 const a=F(previous)?previous:asOf;
 if(asOf<a||now>=a+28*D)return {activation:previous,locked:0};
 const x=indices(fixtures,records,asOf),due=fixtures.filter(f=>scope(f)&&!f.truth&&!f.modelLongLeadV1&&F(f.firstSeenAt)&&f.firstSeenAt<=asOf&&f.startMs-now>180*M&&f.startMs-now<=2880*M&&f.startMs<a+28*D&&unique(f,key(f),x)&&quote(markets.get(f.id)));
 if(!due.length)return {activation:previous,locked:0};
 const base=provided??(archive??=loadCompetitionArchive());if(base.duplicateIds)throw Error("MODEL_RESERVE_ARCHIVE_DUPLICATES");
 const h=recentHistory(base,records,asOf);let locked=0;
 for(const f of due){
  const m=resolvePoisson(f,asOf,h.archive),p=m.reason==="MODELED"?predict({id:null,competition:m.competition,home:m.homeId,away:m.awayId,startMs:f.startMs},h.archive.rows,asOf,{simulated:false}):null;
  const market=quote(markets.get(f.id)),poisson=validProb(p?.p120)?p.p120:null,elo=validProb(p?.elo)?p.elo:null,hybrid=poisson&&elo?blend(poisson,elo,.5):null;
  const history=h.added.filter(r=>r.competition===m.competition).sort((a,b)=>a.id.localeCompare(b.id));
  f.modelLongLeadV1={version:V,asOf,lockedAt:now,market,poisson,elo,hybrid,reason:hybrid?"MODELED":m.reason,archiveHash:base.sourceHash,ledgerHash:createHash("sha256").update(JSON.stringify(history)).digest("hex"),ledgerRows:history.length,officialChanged:false};
  locked++;
 }
 return {activation:locked?a:previous,locked};
}
function select(f,a,now){
 const c=f.modelLongLeadV1;
 return c?.version===V&&[a,c.asOf,c.lockedAt,f.startMs,f.firstSeenAt].every(F)&&c.asOf>=a&&c.asOf>=f.firstSeenAt&&c.lockedAt>=c.asOf&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=now&&f.startMs-c.lockedAt>180*M&&f.startMs-c.lockedAt<=2880*M&&f.startMs<a+28*D&&validProb(c.market)?c:null;
}
export function evaluateModelReserve(fixtures,records,now){
 const x=indices(fixtures,records,now);let changed=0;
 for(const f of fixtures.filter(f=>f.modelLongLeadV1?.version===V)){
  const k=key(f),r=x.ledger.get(k)?.[0],y=finalProof(r,now),ok=y&&r.sport===f.sport&&r.league===f.league&&r.startMs===f.startMs;
  const status=!unique(f,k,x)||ok&&f.truth&&f.truth.winner!==y?"QUARANTINED":ok?"VERIFIED":"PENDING";
  const n={status,y:status==="VERIFIED"?y:null,verifiedAt:status==="VERIFIED"?r.verifiedAt:null};
  const old=f.modelLongLeadEvaluation;
  if(!old||Object.keys(n).some(k=>old[k]!==n[k])){f.modelLongLeadEvaluation={...n,observedAt:now};changed++;}
 }return changed;
}
const top=p=>S.slice().sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
export function modelReserveReport(state,now){
 const a=state.modelLongLeadStartedAt,base={version:V,officialChanged:false,autoPromote:false,windowDays:28,minLeadExclusive:180,maxLead:2880,primaryCohortsUnchanged:true};
 if(!F(a))return {...base,status:"NOT_STARTED",locked:0,modeled:0,graded:0};
 const fs=(state.fixtures??[]).filter(scope),locks=fs.map(f=>({f,c:select(f,a,now)})).filter(x=>x.c);
 const due=fs.filter(f=>F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-180*M&&f.startMs-180*M>=a&&f.startMs-180*M<=now&&f.startMs<a+28*D);
 const g=locks.filter(({f,c})=>f.modelLongLeadEvaluation?.status==="VERIFIED"&&F(f.modelLongLeadEvaluation.verifiedAt)&&f.modelLongLeadEvaluation.verifiedAt>f.startMs&&f.modelLongLeadEvaluation.verifiedAt<=now&&validProb(c.poisson)&&validProb(c.hybrid)).map(({f,c})=>({...c,y:f.modelLongLeadEvaluation.y,league:f.league}));
 const summary=g=>Object.fromEntries(["market","poisson","elo","hybrid"].map(k=>[k,metric(g,k)]));
 const confidence=[.5,.55,.6,.65,.7].map(t=>{const z=g.filter(r=>Math.max(...Object.values(r.hybrid))>=t);return {threshold:t,coverage:g.length?z.length/g.length:null,...summary(z)};});
 // Only compare prospective deadlines in the new reserve cohort, never revise old missed counts.
 const cohort=fs.filter(f=>F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-180*M&&f.startMs-180*M>=a&&f.startMs-65*M<=now&&f.startMs<a+28*D);
 const primary=(f,k)=>{
   if(k==="poisson"){const b=state.poisson120StartedAt,v=f.poisson120V1;
     if(v?.version!=="poisson120-prospective-v1")return null;
     return primaryValid(f,v.standard,b,now,65,120)?v.standard:primaryValid(f,v.early,b,now,120,180,true)?v.early:null;}
   const b=state.poissonEloStartedAt,v=f.poissonEloV1;
   return v?.version==="poisson-elo-prospective-v1"&&primaryValid(f,v,b,now,65,180)&&v.asOf>=f.firstSeenAt?v:null;
 };
 const combinedCoverage=Object.fromEntries(["poisson","hybrid"].map(k=>{
   let primaryModeled=0,reserveOnlyModeled=0,missing=0;
   for(const f of cohort){
     if(validProb(primary(f,k)?.[k]))primaryModeled++;
     else if(validProb(select(f,a,now)?.[k]))reserveOnlyModeled++;
     else missing++;
   }
   return [k,{due:cohort.length,primaryModeled,reserveOnlyModeled,covered:primaryModeled+reserveOnlyModeled,missing}];
 }));
 return {...base,status:now<a+28*D?"COLLECTING":"REVIEW_REQUIRED",startedAt:a,endsAt:a+28*D,locked:locks.length,modeled:locks.filter(({c})=>validProb(c.hybrid)).length,graded:g.length,deadline:{due:due.length,covered:due.filter(f=>select(f,a,now)).length},matched:summary(g),combinedCoverage,confidence,draws:g.filter(r=>r.y==="draw").length,drawHits:g.filter(r=>r.y==="draw"&&top(r.hybrid)==="draw").length};
}
// Read-only audit: snapshot absence is not proof that the source was down for that fixture.
function primaryValid(f,c,a,now,min,max,exclusive=false){
 return c&&[a,c.asOf,c.lockedAt,f.startMs,f.firstSeenAt].every(F)&&c.asOf>=a&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt>=f.firstSeenAt&&c.lockedAt<=now&&f.startMs<a+28*D&&(exclusive?f.startMs-c.lockedAt>min*M:f.startMs-c.lockedAt>=min*M)&&f.startMs-c.lockedAt<=max*M&&validProb(c.market);
}
export function auditModelGaps(state,records,now){
 const a=state.poisson120StartedAt,x=indices(state.fixtures??[],records,now),fs=(state.fixtures??[]).filter(scope);
 const due=fs.filter(f=>F(a)&&F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-65*M&&f.startMs-65*M>=a&&f.startMs-65*M<=now&&f.startMs<a+28*D);
 const valid=f=>f.poisson120V1?.version==="poisson120-prospective-v1"&&(primaryValid(f,f.poisson120V1.standard,a,now,65,120)||primaryValid(f,f.poisson120V1.early,a,now,120,180,true));
 const gaps=due.filter(f=>!valid(f)).map(f=>{
  const snapshots=(f.snapshots??[]).filter(s=>F(s.at)&&s.at>=a&&s.at<=f.startMs-65*M&&quote(s.market));
  const narrow=snapshots.filter(s=>f.startMs-s.at<=180*M),reserve=snapshots.filter(s=>f.startMs-s.at>180*M&&f.startMs-s.at<=2880*M),u=selectLock(f,state,now),r=x.ledger.get(key(f))?.[0];
  return {id:f.id,league:f.league,home:f.home,away:f.away,startMs:f.startMs,narrowQuotes:narrow.length,reserveQuotes:reserve.length,unifiedStage:u?.stage??null,unifiedLead:u?(f.startMs-u.c.lockedAt)/M:null,verifiedFinal:!!finalProof(r,now),reason:!unique(f,key(f),x)?"IDENTITY_BLOCKED":f.poisson120V1?"INVALID_OR_OUTSIDE_PRIMARY_LOCK":narrow.length?"NARROW_QUOTE_RETAINED_NO_LOCK":reserve.length?"ONLY_LONG_LEAD_QUOTE_RETAINED":"NO_ELIGIBLE_QUOTE_RETAINED",historicalReserveOpportunity:reserve.length>0,backfilled:false};
 });
 const r=poissonReport(state,now),e=eloReport(state,now);
 const scored=fs.flatMap(f=>{
  const c=f.poisson120V1?.version==="poisson120-prospective-v1"?(primaryValid(f,f.poisson120V1.standard,a,now,65,120)?f.poisson120V1.standard:primaryValid(f,f.poisson120V1.early,a,now,120,180,true)?f.poisson120V1.early:null):null;
  const record=x.ledger.get(key(f))?.[0],y=finalProof(record,now);
  return c&&validProb(c.poisson)&&unique(f,key(f),x)&&y&&record.startMs===f.startMs&&record.league===f.league&&f.poisson120Evaluation?.status==="VERIFIED"&&f.poisson120Evaluation.y===y?[{...c,y,league:f.league}]:[];
 });
 const confidence=[.5,.55,.6,.65,.7].map(threshold=>{const g=scored.filter(r=>Math.max(...Object.values(r.poisson))>=threshold);return {threshold,coverage:scored.length?g.length/scored.length:null,poisson:metric(g,"poisson"),sameSubsetMarket:metric(g,"market")};});
 const oldDraws={n:scored.length,draws:scored.filter(r=>r.y==="draw").length,drawCalls:scored.filter(r=>top(r.poisson)==="draw").length,drawHits:scored.filter(r=>r.y==="draw"&&top(r.poisson)==="draw").length};
 return {due:due.length,missing:gaps.length,reportedMissing:r.deadline?.missed??null,gaps,reasonCounts:Object.fromEntries([...new Set(gaps.map(g=>g.reason))].map(k=>[k,gaps.filter(g=>g.reason===k).length])),priorLongLeadOpportunities:gaps.filter(g=>g.historicalReserveOpportunity).length,actualNewLocks:0,elo:e,oldDraws,confidence,primary:r.comparisons,officialChanged:false};
}

export function refreshModelResultsWithoutFeed(state,records,now){
 if(state.sportFocus?.version!==1||!F(now))return {state,changed:false,stats:{}};
 const fixtures=structuredClone(state.fixtures??[]),next={...state,fixtures};
 const quarantine=markResearchIdentityQuarantine(fixtures,records,now),eligible=fixtures.filter(f=>!f.identityQuarantine);
 const unified=unifiedEvaluation(eligible,records,now),poisson=evaluatePoisson(eligible,records,now),elo=evaluateElo(eligible,records,now),reserve=evaluateModelReserve(eligible,records,now),draw=evaluateMarketDraw(eligible,records,now);
 const deadlines=(s,t)=>[unifiedReport(s,t).bySport,poissonReport(s,t).deadline??null,eloReport(s,t).deadline??null,modelReserveReport(s,t).deadline??null,marketDrawReport(s,t).primary?.deadline??null,marketDrawReport(s,t).reserve?.deadline??null,marketDrawReport(s,t).status];
 const deadlineChanged=JSON.stringify(deadlines(next,now))!==JSON.stringify(deadlines(state,state.updatedAt??now));
 const changed=!!(quarantine||unified||poisson||elo||reserve||draw||deadlineChanged);
 return {state:changed?{...next,updatedAt:now}:state,changed,stats:{quarantine,unified,poisson,elo,reserve,draw,deadlineChanged}};
}

