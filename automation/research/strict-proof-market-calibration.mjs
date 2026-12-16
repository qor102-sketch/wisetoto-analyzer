// Read-only strict evidence gap audit and genuinely chronological actual-market calibration.
// A newly observed corroboration is never treated as a historically available final.
import {auditDirect,identityAudit,retainedIdentity,directLeague} from "./fixture-integrity.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
import {validProb,metric,blend} from "./competition-strength.mjs";
import {fixtureKey} from "./collect-first.mjs";
const M=60000,D=86400000,F=Number.isFinite;
const sameScore=(a,b)=>a&&b&&["homeScore","awayScore"].every(k=>Number.isInteger(a[k])&&a[k]===b[k]);
export async function strictAudit(state,now,{fetchFn=fetch}={}){
 const a=identityAudit(state.records,now),strict=state.records.filter(r=>!a.blocked.has(r.key)&&finalProof(r,now)),g=state.records.filter(r=>r.verdict==="VERIFIED"&&!a.blocked.has(r.key)&&!finalProof(r,now)),wanted=new Set(g.map(r=>r.key));
 const reason=r=>!r.finalEvidence?"NO_FINAL_EVIDENCE":!r.finalProviderGameId?"NO_FINAL_ID":!r.resultSource?"NO_SOURCE":r.resultSource==="SPORTSAPI"?"NONINDEPENDENT_SOURCE":!F(r.verifiedAt)||r.verifiedAt<=r.startMs||r.verifiedAt>now?"TIME_INVALID":!["homeScore","awayScore"].every(k=>Number.isInteger(r.final?.[k])&&r.final[k]>=0&&r.final[k]<=30)?"SCORE_INVALID":"SOURCE_ID_UNCONFIRMED";
 const groups=(rs,fn)=>Object.fromEntries([...new Set(rs.map(fn))].map(k=>[k,rs.filter(r=>fn(r)===k).length]));
 const shadow={...state,records:state.records.filter(r=>wanted.has(r.key)).map(r=>({...r,verdict:"PENDING"}))};
 const q=await auditDirect(shadow,now,{maxGroups:90,reviewLookbackDays:90,fetchFn}),confirmed=[],conflicts=[];
 for(const p of q.proposals.filter(p=>wanted.has(p.key)&&p.final?.ok&&p.final.finalConfirmed&&p.final.source==="ESPN"&&p.final.gameId===p.identity?.id)){
  const r=g.find(r=>r.key===p.key),identity=p.identity,rows=state.records.map(x=>x.key===r.key?{...x,independentIdentity:[...(x.independentIdentity??[]),identity]}:x),b=identityAudit(rows,now);
  if([...b.blocked].some(k=>!a.blocked.has(k)))continue;
  if(!sameScore(r.final,p.final.result)){conflicts.push({key:r.key,existing:r.final,source:p.final.result});continue;}
  confirmed.push({key:r.key,league:r.league,source:"ESPN",gameId:identity.id,observedAt:now,score:p.final.result,sourceEvidence:p.final.sourceEvidence,sourceKickoffAt:identity.sourceKickoffAt});
 }
 return {rows:state.records.length,strict:strict.length,target:Math.ceil(state.records.length*.95),needed:Math.max(0,Math.ceil(state.records.length*.95)-strict.length),verified:state.records.filter(r=>r.verdict==="VERIFIED").length,quarantined:a.blocked.size,verifiedWithoutStrict:g.length,reasons:groups(g,reason),sources:groups(g,r=>r.resultSource??"UNKNOWN"),leagues:groups(g,r=>r.league),gapRows:g.map(r=>({key:r.key,league:r.league,reason:reason(r),source:r.resultSource,startMs:r.startMs,hasIdentity:retainedIdentity(r,now).length>0,withinDiscovery:!!directLeague(r)&&r.startMs>=now-90*D})),freshCorroborations:confirmed,conflicts,requests:q.sources.length,errors:q.errors,actualRepairs:0,historicalProofUnchanged:true};
}
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
export function matchedRows(state,records,now){
 const a=identityAudit(records,now),byKey=new Map(records.map(r=>[r.key,r])),keys=new Map(),ids=new Map();
 for(const f of state.fixtures){keys.set(key(f),(keys.get(key(f))??0)+1);ids.set(f.id,(ids.get(f.id)??0)+1);}
 const out=[];
 for(const f of state.fixtures){
  const k=key(f),r=byKey.get(k),y=finalProof(r,now),e=f.poisson120Evaluation,v=f.poisson120V1,b=state.poisson120StartedAt;
  if(!y||a.blocked.has(k)||keys.get(k)!==1||ids.get(f.id)!==1||r.startMs!==f.startMs||r.league!==f.league||e?.status!=="VERIFIED"||e.y!==y||f.truth&&f.truth.winner!==y||v?.version!=="poisson120-prospective-v1")continue;
  const valid=(c,min,max,exclusive=false)=>c&&[b,c.asOf,c.lockedAt,f.firstSeenAt,f.startMs].every(F)&&c.asOf>=b&&c.lockedAt>=f.firstSeenAt&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=now&&(exclusive?f.startMs-c.lockedAt>min*M:f.startMs-c.lockedAt>=min*M)&&f.startMs-c.lockedAt<=max*M&&f.startMs<b+28*D&&validProb(c.market);
  const c=valid(v.standard,65,120)?v.standard:valid(v.early,120,180,true)?v.early:null;
  if(c&&validProb(c.poisson)&&F(r.verifiedAt)&&r.verifiedAt>f.startMs)out.push({id:f.id,league:f.league,startMs:f.startMs,asOf:c.asOf,lockedAt:c.lockedAt,verifiedAt:r.verifiedAt,y,market:c.market,poisson:c.poisson});
 }return out.sort((a,b)=>a.asOf-b.asOf||a.id.localeCompare(b.id));
}
const weights=[0,.1,.2,.35,.5],scales=[1,1.1,1.25];
function adjust(r,w,s){const p=blend(r.market,r.poisson,w),z={win:p.win,draw:p.draw*s,lose:p.lose},n=z.win+z.draw+z.lose;return {win:z.win/n,draw:z.draw/n,lose:z.lose/n};}
export function choosePrior(rows,t,min=40){
 const g=rows.filter(r=>r.asOf<t&&r.verifiedAt<t&&validProb(r.market)&&validProb(r.poisson));
 if(g.length<min)return {w:0,s:1,n:g.length,reason:"INSUFFICIENT_PRIOR"};
 let best=null;for(const w of weights)for(const s of scales){const m=metric(g.map(r=>({...r,p:adjust(r,w,s)})),"p"),objective=m.logLoss+.02*w*w+.02*(s-1)**2;if(!best||objective<best.objective)best={w,s,n:g.length,objective,reason:"PRIOR_ONLY"};}
 return best;
}
export function actualReplay(rows){
 const g=rows.map(r=>{const q=choosePrior(rows,r.asOf);return {...r,selected:adjust(r,q.w,q.s),priorN:q.n,choice:q.reason,w:q.w,s:q.s,mix20:adjust(r,.2,1),draw10:adjust(r,.2,1.1),draw25:adjust(r,.2,1.25)};});
 const top=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0],report=(rs,k)=>({...metric(rs,k),draws:rs.filter(r=>r.y==="draw").length,drawCalls:rs.filter(r=>top(r[k])==="draw").length,drawHits:rs.filter(r=>r.y==="draw"&&top(r[k])==="draw").length});
 const ks=["market","poisson","mix20","draw10","draw25","selected"],summary=rs=>Object.fromEntries(ks.map(k=>[k,report(rs,k)]));
 return {n:g.length,overall:summary(g),fitCount:g.filter(r=>r.choice==="PRIOR_ONLY").length,fallbackCount:g.filter(r=>r.choice!=="PRIOR_ONLY").length,fitSample:summary(g.filter(r=>r.choice==="PRIOR_ONLY")),choices:g.map(r=>({id:r.id,priorN:r.priorN,w:r.w,s:r.s})),byLeague:Object.fromEntries([...new Set(g.map(r=>r.league))].map(l=>[l,summary(g.filter(r=>r.league===l))])),confidence:[.5,.55,.6,.65,.7].map(t=>{const a=g.filter(r=>Math.max(...Object.values(r.selected))>=t);return {threshold:t,coverage:g.length?a.length/g.length:null,...summary(a)};}),retrospectiveOnActualLocks:true,newActualLocks:0,officialChanged:false,autoPromote:false};
}

 // Corroboration is additive and current-time only. Never replace resultSource,
 // verifiedAt, finalEvidence or an existing score, nor use it for model history.
export function corroborationValid(r,now){
 const p=r?.independentFinalCorroborationV1;
 return r?.verdict==="VERIFIED"&&p?.version==="independent-final-corroboration-v1"&&p.source==="ESPN"&&p.sourceEvidence==="ESPN_SCOREBOARD_FINAL"&&typeof p.gameId==="string"&&/^\d+$/.test(p.gameId)&&F(p.observedAt)&&p.observedAt>r.startMs&&p.observedAt<=now&&F(p.sourceKickoffAt)&&Math.abs(p.sourceKickoffAt-r.startMs)<=120*M&&sameScore(r.final,p.score)&&retainedIdentity(r,now).some(i=>i.provider==="ESPN"&&i.id===p.gameId&&i.scope===r.sport+":"+directLeague(r));
}
export function corroboratedStrictReport(state,now){
 const a=identityAudit(state.records,now),strict=state.records.filter(r=>!a.blocked.has(r.key)&&finalProof(r,now)).length,additional=state.records.filter(r=>!a.blocked.has(r.key)&&!finalProof(r,now)&&corroborationValid(r,now)).length;
 return {rows:state.records.length,legacyStrict:strict,additional,strictWithFreshCorroboration:strict+additional,target:Math.ceil(state.records.length*.95),asOf:now,modelTrainingChanged:false};
}
export function applyCorroborations(state,proofs,now){
 let next=state;const oldAudit=identityAudit(state.records,now),changes=[];
 for(const p of proofs){
  const r=next.records.find(x=>x.key===p.key);
  if(!r||r.verdict!=="VERIFIED"||oldAudit.blocked.has(r.key)||finalProof(r,now)||r.independentFinalCorroborationV1||p.observedAt!==now||p.league!==r.league||!directLeague(r))continue;
  const i={provider:"ESPN",id:p.gameId,scope:r.sport+":"+directLeague(r),observedAt:now,evidence:"DIRECT_ESPN_EXACT_IDENTITY",sourceKickoffAt:p.sourceKickoffAt};
  const updated={...r,independentIdentity:[...(r.independentIdentity??[]),i],independentFinalCorroborationV1:{version:"independent-final-corroboration-v1",source:p.source,gameId:p.gameId,observedAt:p.observedAt,score:p.score,sourceEvidence:p.sourceEvidence,sourceKickoffAt:p.sourceKickoffAt}};
  if(!corroborationValid(updated,now))continue;
  const candidate={...next,records:next.records.map(x=>x.key===r.key?updated:x)},a=identityAudit(candidate.records,now);
  if([...a.blocked].some(k=>!oldAudit.blocked.has(k)))continue;
  next=candidate;changes.push({key:r.key,source:p.source,gameId:p.gameId,observedAt:now,score:p.score,newIdentity:!retainedIdentity(r,now).length});
 }
 const before=new Map(state.records.map(r=>[r.key,r]));
 for(const r of next.records){const old=before.get(r.key);for(const k of Object.keys(old))if(k!=="independentIdentity"&&k!=="independentFinalCorroborationV1"&&JSON.stringify(old[k])!==JSON.stringify(r[k]))throw Error("EXISTING_FIELD_MUTATED "+k);}
 const report=corroboratedStrictReport(next,now);
 return {state:next,changes,report};
}
