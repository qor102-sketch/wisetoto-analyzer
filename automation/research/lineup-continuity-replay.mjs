// Read-only research using only already retained, pre-lock historical XI evidence.
import {priorLineups} from "./venue-player-audit.mjs";
import {selectLock} from "./unified-lock.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {identityAudit} from "./fixture-integrity.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
import {metric,validProb} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"],cut=Date.parse("2026-12-12T00:00:00+09:00");
const group=(rows,fn)=>{const m=new Map();for(const r of rows){const k=fn(r),g=m.get(k)??[];g.push(r);m.set(k,g);}return m;};
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
const scope=new Set(["프랑스 리그1","잉글랜드 프리미어리그","스페인 라리가","이탈리아 세리에A","독일 분데스리가","네덜란드 에레디비시","포르투갈 프리메이라리가"]);
export function adjust(p,x,w){
 const a=S.map((k,j)=>Math.log(p[k])+w[j]*x[j]),max=Math.max(...a),z=a.map(v=>Math.exp(v-max)),sum=z.reduce((s,v)=>s+v,0);
 return Object.fromEntries(S.map((k,j)=>[k,z[j]/sum]));
}
export function fitContinuity(rows,cutoff,min=30){
 const g=rows.filter(r=>F(r.asOf)&&F(r.startMs)&&F(r.verifiedAt)&&r.asOf<=r.startMs-65*M&&r.startMs+2*D<=cutoff&&r.verifiedAt>r.startMs&&r.verifiedAt<=cutoff&&validProb(r.market)&&S.includes(r.y)&&r.x?.length===3&&r.x.every(F));
 if(g.length<min)return {n:g.length,w:[0,0,0],reason:"INSUFFICIENT_TRAIN"};
 const w=[0,0,0];
 for(let i=0;i<200;i++){
  const grad=[0,0,0];for(const r of g){const p=adjust(r.market,r.x,w);for(let j=0;j<3;j++)grad[j]+=(p[S[j]]-Number(S[j]===r.y))*r.x[j];}
  for(let j=0;j<3;j++)w[j]-=.15*(grad[j]/g.length+.2*w[j]);
 }
 return {n:g.length,w,reason:"PRIOR_ONLY_RIDGE"};
}
export function continuityReplay(state,records,now){
 const rs=records.filter(r=>r.sport==="축구"),fs=state.fixtures.filter(f=>f.sport==="축구"&&scope.has(f.league)),groups=group(rs,r=>r.key),fk=group(fs,key),ids=group(fs,f=>f.id),ix=identityAudit(rs,now),rows=[];let verified=0,missing=0;
 for(const f of fs){
  const c=selectLock(f,state,now)?.c,r=groups.get(key(f))?.[0];
  if(!c||!validProb(c.market)||![c.asOf,c.lockedAt,f.firstSeenAt].every(F)||c.asOf>c.lockedAt||c.lockedAt-c.asOf>5*M||c.lockedAt<f.firstSeenAt||c.lockedAt>f.startMs-65*M||groups.get(key(f))?.length!==1||fk.get(key(f))?.length!==1||ids.get(f.id)?.length!==1||ix.blocked.has(key(f)))continue;
  const y=finalProof(r,now);if(!y||r.league!==f.league||r.startMs!==f.startMs||f.unifiedEvaluation?.status!=="VERIFIED"||f.unifiedEvaluation.winner!==y||f.truth&&f.truth.winner!==y)continue;
  verified++;
  const h=priorLineups(f,rs,c.asOf);if(!h?.bothAtLeast3){missing++;continue;}
  // Team-scoped historical names; continuity only, never a player ID or injury inference.
  const diff=(h.home.repeated-h.away.repeated)/11,stable=(h.home.repeated+h.away.repeated)/22;
  rows.push({id:f.id,league:f.league,startMs:f.startMs,asOf:c.asOf,verifiedAt:r.verifiedAt,market:c.market,y,x:[diff,stable,-diff]});
 }
 const fit=fitContinuity(rows,cut),test=rows.filter(r=>r.startMs>=cut).map(r=>({...r,candidate:adjust(r.market,r.x,fit.w)}));
 const summary=g=>({market:metric(g,"market"),candidate:metric(g,"candidate"),draws:g.filter(r=>r.y==="draw").length});
 return {cut:new Date(cut).toISOString(),verified,missingPriorLineups:missing,fit,test:summary(test),france:summary(test.filter(r=>r.league==="프랑스 리그1")),retrospectiveDiagnostic:true,actualNewLocks:0,playerImpactProven:false,expectedXIOrInjuryFeed:false,officialChanged:false};
}
