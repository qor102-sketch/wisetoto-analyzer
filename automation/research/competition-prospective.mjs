// Separate CC0 history candidate: never rewrites existing V5/V6/official locks.
import {loadCompetitionArchive} from "./competition-cc0.mjs";
import {teamStrength,validProb,blend,temperature,metric,fitCalibration} from "./competition-strength.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {fixtureKey} from "./collect-first.mjs";
const F=Number.isFinite,M=60000,D=86400000,V="competition-cc0-prospective-v1",A=["market","raw","mix20","calibrated"],comp={"UEFA 챔피언스리그":"uefa.champions","UEFA 유로파리그":"uefa.europa","UEFA 컨퍼런스리그":"uefa.europa.conf"};
const league=f=>f.sport==="축구"?comp[f.league]:null;
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
const prob=m=>Array.isArray(m?.choices)?Object.fromEntries(m.choices.map(c=>[c.side,c.p])):null;
let archive=null;
const getArchive=()=>archive??=loadCompetitionArchive();
export function resolveStrength(f,asOf,a=getArchive()){
 if(!league(f))return {reason:"OUT_OF_SCOPE"};
 const h=a.resolve(f.home),g=a.resolve(f.away);
 if(!h||!g||h===g)return {reason:"AMBIGUOUS_OR_MISSING_TEAM_LINK",homeLinked:!!h,awayLinked:!!g};
 const model=teamStrength({competition:league(f),home:h,away:g},a.rows,asOf,{historyDays:730,pooledBase:true,cross:true});
 return model?{reason:"MODELED",homeId:h,awayId:g,...model}:{reason:"INSUFFICIENT_ELIGIBLE_HISTORY",homeLinked:true,awayLinked:true};
}
function locked(f,a,now){
 const c=f.competitionV1;return c?.version===V&&[a,c.asOf,c.lockedAt,f.startMs].every(F)&&c.asOf>=a&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=now&&f.startMs-c.lockedAt>=65*M&&f.startMs-c.lockedAt<=180*M&&f.startMs<a+28*D&&validProb(c.market);
}
function graded(f,now){
 const c=f.competitionV1;return f.competitionV1Evaluation?.status==='VERIFIED'&&F(f.truth?.verifiedAt)&&f.truth.verifiedAt>f.startMs&&f.truth.verifiedAt<=now&&Object.hasOwn(c.market,f.truth.winner);
}
// Calibrate only same competition, same version, earlier verified outcomes.
// Never train on #88's simulated archive or the later test fold.
export function fitLeagueCalibration(fixtures,competition,activation,asOf,blocked=new Set(),validKeys=null){
 const rows=fixtures.filter(f=>league(f)===competition&&locked(f,activation,asOf)&&graded(f,asOf)&&f.competitionV1Evaluation.observedAt<asOf&&f.truth.verifiedAt<asOf&&!blocked.has(key(f))&&(!validKeys||validKeys.has(key(f)))&&validProb(f.competitionV1.raw)).map(f=>({market:f.competitionV1.market,raw:f.competitionV1.raw,asOf:f.competitionV1.asOf,verifiedAt:f.truth.verifiedAt,y:f.truth.winner}));
 return fitCalibration(rows,asOf,{min:40});
}
export function lockCompetition(fixtures,markets,records,previous,now,asOf,{archive:provided}={}){
 let activation=previous,lockedCount=0;
 if(!F(now)||!F(asOf)||asOf>now||now-asOf>5*M)return {activation,locked:0,activated:false};
 const due=fixtures.filter(f=>league(f)&&!f.truth&&!f.competitionV1&&F(f.startMs)&&f.startMs-now>=65*M&&f.startMs-now<=180*M&&markets.has(f.id)&&validProb(prob(markets.get(f.id))));
 if(!due.length)return {activation,locked:0,activated:false};
 const get=provided??getArchive();if(asOf<get.knownAt)return {activation,locked:0,activated:false};
 const activated=!F(activation);if(activated)activation=asOf;
 if(asOf<activation||now>=activation+28*D)return {activation,locked:0,activated:false};
 const audit=identityAudit(records.filter(r=>typeof r.key==="string"),asOf),byKey=new Map(records.map(r=>[r.key,r]));
 const verifiedKeys=new Set(records.filter(r=>r.verdict==="VERIFIED"&&F(r.verifiedAt)&&r.verifiedAt<asOf&&!audit.blocked.has(r.key)&&retainedIdentity(r,asOf).some(p=>p.provider!=="SPORTSAPI")).map(r=>r.key));
 const fits=new Map();
 for(const f of due){
  if(f.startMs>=activation+28*D)continue;
  const k=key(f),r=byKey.get(k),proof=r&&!audit.blocked.has(k)?retainedIdentity(r,asOf).filter(p=>p.provider!=="SPORTSAPI"):[],market=prob(markets.get(f.id));
  const model=proof.length?resolveStrength(f,asOf,get):{reason:"INDEPENDENT_FIXTURE_ID_UNCONFIRMED"};
  const raw=validProb(model.prob)?model.prob:null,c=league(f);
  if(!fits.has(c))fits.set(c,fitLeagueCalibration(fixtures,c,activation,asOf,audit.blocked,verifiedKeys));
  const fit=fits.get(c);
  f.competitionV1={version:V,asOf,lockedAt:now,market,raw,mix20:raw?blend(market,raw,.2):null,calibrated:raw&&fit.n>=40?temperature(blend(market,raw,fit.weight),fit.t):null,
   model,fit,sourceIdentity:proof.map(p=>({provider:p.provider,id:p.id,scope:p.scope,observedAt:p.observedAt})),archiveHash:get.sourceHash,officialChanged:false};
  lockedCount++;
 }
 return {activation,locked:lockedCount,activated};
}
// Evaluation is separate from immutable prediction. A later collision revokes
// eligibility, not the original prediction or existing official truth.
export function updateCompetitionEvaluation(fixtures,records,now){
 const audit=identityAudit(records.filter(r=>typeof r.key==="string"),now),map=new Map(records.map(r=>[r.key,r]));let changed=0;
 for(const f of fixtures.filter(x=>x.competitionV1)){
  const k=key(f),r=map.get(k);
  const valid=r?.verdict==="VERIFIED"&&F(r.verifiedAt)&&r.verifiedAt>f.startMs&&r.verifiedAt<=now&&retainedIdentity(r,now).some(p=>p.provider!=="SPORTSAPI")&&Number.isInteger(r.final?.homeScore)&&Number.isInteger(r.final?.awayScore)&&f.truth&&f.truth.verifiedAt<=now;
  const winner=valid?(r.final.homeScore>r.final.awayScore?"win":r.final.homeScore<r.final.awayScore?"lose":"draw"):null;
  const status=audit.blocked.has(k)?"QUARANTINED_IDENTITY":valid&&winner===f.truth.winner?"VERIFIED":"PENDING_OR_UNCONFIRMED";
  if(f.competitionV1Evaluation?.status!==status){f.competitionV1Evaluation={status,observedAt:now};changed++;}
 }
 return changed;
}
export function competitionReport(state,now){
 const a=state.competitionV1StartedAt,all=state.fixtures??[];
 if(!F(a))return {version:V,status:"NOT_STARTED",officialChanged:false,autoPromote:false};
 const rows=all.filter(f=>locked(f,a,now)),due=all.filter(f=>league(f)&&F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-65*M&&f.startMs-65*M>=a&&f.startMs-65*M<=now&&f.startMs<a+28*D);
 const byLeague=Object.fromEntries(Object.keys(comp).map(l=>{
  const g=rows.filter(f=>f.league===l),reasons={};
  for(const f of g){const k=f.competitionV1.model.reason;reasons[k]=(reasons[k]??0)+1;}
  return [l,{locked:g.length,modeled:g.filter(f=>f.competitionV1.raw).length,reasons,strategies:Object.fromEntries(A.map(k=>{
   const sel=g.filter(f=>validProb(f.competitionV1[k])),test=sel.filter(f=>graded(f,now)).map(f=>({...f.competitionV1,y:f.truth.winner}));
   return [k,{selected:sel.length,...metric(test,k),matchedMarket:metric(test,"market")}];
  }))}];
 }));
 return {version:V,status:now<a+28*D?"COLLECTING":"REVIEW_REQUIRED",startedAt:a,endsAt:a+28*D,locked:rows.length,modeled:rows.filter(f=>f.competitionV1.raw).length,deadline:{cutoffMinutes:65,due:due.length,missed:due.filter(f=>!locked(f,a,now)).length},byLeague,officialChanged:false,autoPromote:false};
}
