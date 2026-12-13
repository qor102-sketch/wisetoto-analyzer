// Independent prospective research; no official PRE/TOP1 mutation or backfill.
import {loadCompetitionArchive} from "./competition-cc0.mjs";
import {recentHistory,resolvePoisson,finalProof} from "./poisson120-prospective.mjs";
import {predict} from "./goal-distribution-research.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {identityAudit} from "./fixture-integrity.mjs";
import {validProb,metric,blend} from "./competition-strength.mjs";
import {createHash} from "node:crypto";
const D=86400000,M=60000,F=Number.isFinite,V="poisson-elo-prospective-v1";
const leagues=new Set(["잉글랜드 프리미어리그","스페인 라리가","이탈리아 세리에A","독일 분데스리가","프랑스 리그1","네덜란드 에레디비시","포르투갈 프리메이라리가"]);
const scope=f=>f.sport==="축구"&&leagues.has(f.league);
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
const group=(g,fn)=>{const m=new Map();for(const r of g){const k=fn(r),a=m.get(k)??[];a.push(r);m.set(k,a);}return m;};
const indices=(fs,rs,t)=>({ids:group(fs,f=>f.id),keys:group(fs,key),ledger:group(rs,r=>r.key),audit:identityAudit(rs,t)});
const unique=(f,k,x)=>!!k&&x.ids.get(f.id)?.length===1&&x.keys.get(k)?.length===1&&(x.ledger.get(k)?.length??0)<=1&&!x.audit.blocked.has(k);
const quote=m=>{const c=m?.choices;if(!Array.isArray(c)||c.length!==3||new Set(c.map(x=>x.side)).size!==3||c.some(x=>!F(x.odds)||x.odds<=1))return null;const p=Object.fromEntries(c.map(x=>[x.side,x.p]));return validProb(p)?p:null;};
let archive;
export function lockElo(fixtures,markets,records,previous,now,asOf,{archive:provided}={}){
 let activation=previous,locked=0;
 if(![now,asOf].every(F)||asOf>now||now-asOf>5*M)return {activation,locked};
 const due=fixtures.filter(f=>scope(f)&&!f.truth&&[f.startMs,f.firstSeenAt].every(F)&&f.firstSeenAt<=asOf&&f.startMs-now>=65*M&&f.startMs-now<=180*M&&quote(markets.get(f.id)));
 if(!due.length)return {activation,locked};
 if(!F(activation))activation=asOf;
 if(asOf<activation||now>=activation+28*D)return {activation,locked};
 const base=provided??(archive??=loadCompetitionArchive());
 if(base.duplicateIds)throw Error("ELO_ARCHIVE_DUPLICATES");
 const h=recentHistory(base,records,asOf),x=indices(fixtures,records,asOf);
 for(const f of due){
  // Single immutable observation per fixture, not a later replacement.
  if(f.poissonEloV1||f.startMs>=activation+28*D||!unique(f,key(f),x))continue;
  const market=quote(markets.get(f.id)),m=resolvePoisson(f,asOf,h.archive);
  const p=m.reason==="MODELED"?predict({id:null,competition:m.competition,home:m.homeId,away:m.awayId,startMs:f.startMs},h.archive.rows,asOf,{simulated:false}):null;
  const modeled=validProb(p?.p120)&&validProb(p?.elo),poisson=modeled?p.p120:null,elo=modeled?p.elo:null;
  const hybrid=modeled?blend(poisson,elo,.5):null;
  const v=[f.poisson120V1?.standard,f.poisson120V1?.early].find(z=>z?.asOf===asOf&&z.lockedAt===now);
  const same=v?.asOf===asOf&&v.lockedAt===now&&validProb(v.market)&&Object.keys(market).every(k=>Math.abs(v.market[k]-market[k])<1e-8);
  const history=h.added.filter(r=>r.competition===m.competition).sort((a,b)=>a.id.localeCompare(b.id));
  f.poissonEloV1={version:V,asOf,lockedAt:now,market,poisson,elo,hybrid,elo25:modeled?blend(poisson,elo,.25):null,elo75:modeled?blend(poisson,elo,.75):null,mix10:modeled?blend(market,hybrid,.1):null,mix20:modeled?blend(market,hybrid,.2):null,v5:same&&validProb(v.v5)?v.v5:null,reason:modeled?"MODELED":m.reason,archiveHash:base.sourceHash,ledgerHash:createHash("sha256").update(JSON.stringify(history)).digest("hex"),ledgerRows:history.length,dataPolicy:"CC0_PLUS_VERIFIED_LEDGER_V1",officialChanged:false};
  locked++;
 }
 return {activation:locked?activation:previous,locked};
}
function select(f,a,now){
 const c=f.poissonEloV1;
 return c?.version===V&&[a,c.asOf,c.lockedAt,f.startMs,f.firstSeenAt].every(F)&&c.asOf>=a&&c.lockedAt>=c.asOf&&c.lockedAt-c.asOf<=5*M&&c.asOf>=f.firstSeenAt&&c.lockedAt<=now&&f.startMs-c.lockedAt>=65*M&&f.startMs-c.lockedAt<=180*M&&f.startMs<a+28*D&&validProb(c.market)?c:null;
}
export function evaluateElo(fixtures,records,now){
 const x=indices(fixtures,records,now);let changed=0;
 for(const f of fixtures.filter(f=>f.poissonEloV1?.version===V)){
  const k=key(f),r=x.ledger.get(k)?.[0],y=finalProof(r,now),ok=y&&r.sport===f.sport&&r.league===f.league&&r.startMs===f.startMs;
  const status=!unique(f,k,x)||ok&&f.truth&&f.truth.winner!==y?"QUARANTINED":ok?"VERIFIED":"PENDING";
  const n={status,y:status==="VERIFIED"?y:null,verifiedAt:status==="VERIFIED"?r.verifiedAt:null};
  const old=f.poissonEloEvaluation;
  if(!old||Object.keys(n).some(k=>old[k]!==n[k])){f.poissonEloEvaluation={...n,observedAt:now};changed++;}
 }
 return changed;
}
const top=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const arms=["poisson","elo","elo25","hybrid","elo75","market","mix10","mix20"];
function paired(rows,c,b){
 const g=rows.filter(r=>validProb(r[c])&&validProb(r[b]));let both=0,candidateOnly=0,baselineOnly=0,neither=0;
 for(const r of g){const a=top(r[c])===r.y,z=top(r[b])===r.y;if(a&&z)both++;else if(a)candidateOnly++;else if(z)baselineOnly++;else neither++;}
 return {n:g.length,candidate:metric(g,c),baseline:metric(g,b),both,candidateOnly,baselineOnly,neither};
}
export function eloReport(state,now){
 const a=state.poissonEloStartedAt,base={version:V,officialChanged:false,autoPromote:false,windowDays:28,cutoffMinutes:65,primary:"hybrid",eloWeight:.5};
 if(!F(a))return {...base,status:"NOT_STARTED",locked:0,modeled:0,graded:0};
 const fs=(state.fixtures??[]).filter(scope),due=fs.filter(f=>F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-65*M&&f.startMs-65*M>=a&&f.startMs-65*M<=now&&f.startMs<a+28*D),locks=fs.map(f=>({f,c:select(f,a,now)})).filter(x=>x.c);
 const graded=locks.filter(({f})=>f.poissonEloEvaluation?.status==="VERIFIED"&&F(f.poissonEloEvaluation.verifiedAt)&&f.poissonEloEvaluation.verifiedAt>f.startMs&&f.poissonEloEvaluation.verifiedAt<=now).map(({f,c})=>({...c,y:f.poissonEloEvaluation.y,league:f.league}));
 const g=graded.filter(r=>arms.every(k=>validProb(r[k]))),triple=g.filter(r=>validProb(r.v5));
 const summary=g=>Object.fromEntries(arms.map(k=>[k,metric(g,k)]));
 const confidence=Object.fromEntries(["hybrid","poisson","market"].map(k=>[k,[.5,.55,.6,.65,.7].map(threshold=>{
  const subset=g.filter(r=>Math.max(...Object.values(r[k]))>=threshold),selectedLocks=locks.filter(({c})=>validProb(c[k])&&Math.max(...Object.values(c[k]))>=threshold).length;
  return {threshold,selectedLocks,lockedCoverage:locks.length?selectedLocks/locks.length:null,gradedCoverage:g.length?subset.length/g.length:null,selected:metric(subset,k),sameSubsetMarket:metric(subset,"market"),sameSubsetPoisson:metric(subset,"poisson")};
 })]));
 return {...base,status:now<a+28*D?"COLLECTING":"REVIEW_REQUIRED",startedAt:a,endsAt:a+28*D,locked:locks.length,modeled:locks.filter(({c})=>validProb(c.hybrid)).length,graded:graded.length,matched:g.length,deadline:{due:due.length,missed:due.filter(f=>!select(f,a,now)).length},allMatched:summary(g),hybridVsMarket:paired(g,"hybrid","market"),hybridVsPoisson:paired(g,"hybrid","poisson"),triple:{n:triple.length,...summary(triple),v5:metric(triple,"v5")},confidence,byLeague:Object.fromEntries([...leagues].map(l=>[l,summary(g.filter(r=>r.league===l))])),draws:g.filter(r=>r.y==="draw").length,drawCalls:g.filter(r=>top(r.hybrid)==="draw").length,drawHits:g.filter(r=>r.y==="draw"&&top(r.hybrid)==="draw").length};
}
