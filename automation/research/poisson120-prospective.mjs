// Isolated prospective experiment, never changes official or existing V5/V6 locks.
import {loadCompetitionArchive} from "./competition-cc0.mjs";
import {predict} from "./goal-distribution-research.mjs";
import {validProb,metric,blend} from "./competition-strength.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {combinedHistory} from "./early-advanced.mjs";
import {scoringModel} from "./sport-specific.mjs";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const D=86400000,M=60000,F=Number.isFinite,V="poisson120-prospective-v1";
const leagueMap={"잉글랜드 프리미어리그":"eng.1","스페인 라리가":"esp.1","이탈리아 세리에A":"ita.1","독일 분데스리가":"ger.1","프랑스 리그1":"fra.1","네덜란드 에레디비시":"ned.1","포르투갈 프리메이라리가":"por.1"};
const comp=f=>f.sport==="축구"&&Object.hasOwn(leagueMap,f.league)?leagueMap[f.league]:null;
const norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g,"");
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
const group=(rows,fn)=>{const m=new Map();for(const r of rows){const k=fn(r),g=m.get(k)??[];g.push(r);m.set(k,g);}return m;};
const bundles=["epl","laliga","seriea","bundesliga","ligue1"].map(n=>JSON.parse(readFileSync(new URL("./history/openfootball-"+n+".json",import.meta.url),"utf8")));
let archive;const getArchive=()=>archive??=loadCompetitionArchive();
const marketProb=m=>{const c=m?.choices;if(!Array.isArray(c)||c.length!==3||new Set(c.map(x=>x.side)).size!==3||c.some(x=>!F(x.odds)||x.odds<=1))return null;const p=Object.fromEntries(c.map(x=>[x.side,x.p]));return validProb(p)?p:null;};
// Recent independently verified results from existing collection ledger only.
// Never rewrite the archive; conservative no-overlap per competition and day.
export function recentHistory(a,records,asOf){
 const D=86400000,groups=group(records.filter(r=>typeof r.key==="string"),r=>r.key),audit=identityAudit(records.filter(r=>typeof r.key==="string"),asOf),latest=new Map(),candidates=[];
 for(const r of a.rows)if(r.regulationConfirmed&&F(r.knownAt)&&r.knownAt<=asOf&&r.startMs+2*D<=asOf)latest.set(r.competition,Math.max(latest.get(r.competition)??0,r.startMs));
 const reasons={};const reject=k=>reasons[k]=(reasons[k]??0)+1;
 for(const r of records){
  const competition=comp(r);if(!competition||!F(r.startMs)||r.startMs<asOf-90*D||r.startMs+2*D>asOf||Math.floor(r.startMs/D)<=Math.floor((latest.get(competition)??0)/D))continue;
  if(!r.key||r.key!==key(r)||groups.get(r.key)?.length!==1||audit.blocked.has(r.key)||!finalProof(r,asOf)){reject("FINAL_OR_IDENTITY_UNCONFIRMED");continue;}
  const h=a.resolve(r.home),g=a.resolve(r.away);
  if(!h||!g||h===g||!a.rows.some(x=>x.competition===competition&&(x.home===h||x.away===h))||!a.rows.some(x=>x.competition===competition&&(x.home===g||x.away===g))){reject("TEAM_LINK_UNCONFIRMED");continue;}
  candidates.push({id:"ledger:"+r.key,competition,home:h,away:g,hs:r.final.homeScore,as:r.final.awayScore,startMs:r.startMs,knownAt:r.verifiedAt,regulationConfirmed:true,source:"EXISTING_VERIFIED_LEDGER"});
 }
 const byPair=group(candidates,r=>JSON.stringify([r.competition,Math.floor(r.startMs/D),r.home,r.away]));
 const added=[...byPair.values()].filter(g=>g.length===1).map(g=>g[0]);
 return {archive:{...a,rows:[...a.rows,...added],sourceHash:a.sourceHash},added,diagnostics:{accepted:added.length,reasons,duplicatePairRows:candidates.length-added.length}};
}
export function resolvePoisson(f,asOf,a=getArchive()){
 const competition=comp(f);
 if(!competition)return {reason:"OUT_OF_SCOPE"};
 const h=a.resolve(f.home),g=a.resolve(f.away);
 if(!h||!g||h===g)return {reason:"TEAM_LINK_UNCONFIRMED"};
 const prior=a.rows.filter(r=>r.competition===competition&&r.regulationConfirmed===true&&F(r.knownAt)&&r.knownAt<=asOf&&r.startMs+2*D<=asOf&&r.startMs>=asOf-730*D);
 const info=id=>{const rows=prior.filter(r=>r.home===id||r.away===id),last=rows.length?Math.max(...rows.map(r=>r.startMs)):null;return {n:rows.length,lastAgeDays:last===null?null:(asOf-last)/D,recent90:rows.filter(r=>r.startMs>=asOf-90*D).length};};
 const home=info(h),away=info(g),context={competition,homeId:h,awayId:g,home,away,leagueN:prior.length,archiveHash:a.sourceHash};
 const model=predict({id:null,competition,home:h,away:g,startMs:f.startMs},a.rows,asOf,{simulated:false});
 return validProb(model?.p120)?{...context,reason:"MODELED",prob:model.p120,meanHome:model.meanHome,meanAway:model.meanAway}:{...context,reason:"INSUFFICIENT_HISTORY"};
}
function indexes(fixtures,records,now){
 const rs=records.filter(r=>typeof r.key==="string"),byKey=group(rs,r=>r.key),fs=fixtures.filter(f=>f.sport==="축구");
 return {byKey,keys:group(fs,key),ids:group(fs,f=>f.id),audit:identityAudit(rs,now)};
}
const unique=(f,k,x)=>!!k&&x.ids.get(f.id)?.length===1&&x.keys.get(k)?.length===1&&(x.byKey.get(k)?.length??0)<=1&&!x.audit.blocked.has(k);
export function lockPoisson(fixtures,markets,records,previous,now,asOf,v6Activation,{archive:provided}={}){
 let activation=previous,locked=0;
 if(![now,asOf].every(F)||asOf>now||now-asOf>5*M)return {activation,locked};
 const due=fixtures.filter(f=>comp(f)&&!f.truth&&F(f.startMs)&&F(f.firstSeenAt)&&f.firstSeenAt<=asOf&&f.startMs-now>=65*M&&f.startMs-now<=180*M&&marketProb(markets.get(f.id)));
 if(!due.length)return {activation,locked};
 const base=provided??getArchive();if(base.duplicateIds)throw Error("POISSON_ARCHIVE_DUPLICATES");
 const history=recentHistory(base,records,asOf),a=history.archive;
 if(!F(activation))activation=asOf;
 if(asOf<activation||now>=activation+28*D)return {activation,locked};
 const x=indexes(fixtures,records,asOf),v6a=v6Activation?.["축구"];
 const v5History=F(v6a)&&v6a<=asOf?combinedHistory(records.filter(r=>r.sport==="축구"),asOf,v6a,bundles):null;
 for(const f of due){
  const stage=f.startMs-now>120*M?"early":"standard",old=f.poisson120V1,k=key(f);
  if(old?.[stage]||old&&old.version!==V||f.startMs>=activation+28*D||!unique(f,k,x))continue;
  const market=marketProb(markets.get(f.id)),model=resolvePoisson(f,asOf,a);
  const v=f.prospectiveV6?.[stage],same=v?.asOf===asOf&&v?.lockedAt===now&&validProb(v.market)&&["win","draw","lose"].every(s=>Math.abs(v.market[s]-market[s])<1e-8);
  const v5=same?(validProb(v.v5)?v.v5:null):v5History?scoringModel(f,v5History.groups.get(JSON.stringify([f.sport,norm(f.league)]))??[],asOf)?.prob??null:null;
  const raw=validProb(model.prob)?model.prob:null;
  f.poisson120V1={...(old??{version:V}),[stage]:{asOf,lockedAt:now,market,poisson:raw,v5:validProb(v5)?v5:null,v5Source:same?"SAME_OBSERVATION_V6":"SAME_OBSERVATION_V5_CODE",mix10:raw?blend(market,raw,.1):null,mix20:raw?blend(market,raw,.2):null,model:{...model,dataPolicy:"CC0_PLUS_VERIFIED_LEDGER_V1",ledgerHistoryRows:history.added.filter(r=>r.competition===comp(f)).length,ledgerHistoryHash:createHash("sha256").update(JSON.stringify(history.added.filter(r=>r.competition===comp(f)).sort((a,b)=>a.id.localeCompare(b.id)))).digest("hex"),ledgerHistoryCutoff:asOf},officialChanged:false}};
  locked++;
 }
 return {activation:locked?activation:previous,locked};
}
function select(f,a,now){
 if(f.poisson120V1?.version!==V||!F(a))return null;
 for(const stage of ["standard","early"]){
  const c=f.poisson120V1[stage],lead=(f.startMs-c?.lockedAt)/M;
  if(c&&[c.asOf,c.lockedAt,f.firstSeenAt,f.startMs].every(F)&&c.asOf>=a&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt>=f.firstSeenAt&&c.lockedAt<=now&&f.startMs<a+28*D&&(stage==="standard"?lead>=65&&lead<=120:lead>120&&lead<=180)&&validProb(c.market))return c;
 }
 return null;
}
export function finalProof(r,now){
 if(!r||r.verdict!=="VERIFIED"||!F(r.verifiedAt)||r.verifiedAt<=r.startMs||r.verifiedAt>now||!r.finalEvidence||!r.finalProviderGameId||!r.resultSource||r.resultSource==="SPORTSAPI"||![r.final?.homeScore,r.final?.awayScore].every(v=>Number.isInteger(v)&&v>=0&&v<=30))return null;
 // retainedIdentity deduplicates proofs by provider ID: a later exact identity
 // may replace its evidence label, not the raw independent final provenance.
 if(!retainedIdentity(r,now).some(p=>p.provider===r.resultSource&&p.id===String(r.finalProviderGameId)))return null;
 return r.final.homeScore>r.final.awayScore?"win":r.final.homeScore<r.final.awayScore?"lose":"draw";
}
export function evaluatePoisson(fixtures,records,now){
 const x=indexes(fixtures,records,now);let changed=0;
 for(const f of fixtures.filter(f=>f.poisson120V1?.version===V)){
  const k=key(f),r=x.byKey.get(k)?.[0],y=finalProof(r,now);
  const confirmed=y&&r.sport===f.sport&&r.startMs===f.startMs&&r.league===f.league;
  const status=!unique(f,k,x)||confirmed&&f.truth&&f.truth.winner!==y?"QUARANTINED":confirmed?"VERIFIED":"PENDING";
  const next={status,y:status==="VERIFIED"?y:null,verifiedAt:status==="VERIFIED"?r.verifiedAt:null};
  const old=f.poisson120Evaluation;
  if(!old||old.status!==next.status||old.y!==next.y||old.verifiedAt!==next.verifiedAt){f.poisson120Evaluation={...next,observedAt:now};changed++;}
 }
 return changed;
}
const top=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
function pair(rows,c,b){
 const g=rows.filter(r=>validProb(r[c])&&validProb(r[b])),n=g.length;let both=0,candidateOnly=0,baselineOnly=0,neither=0;
 for(const r of g){const x=top(r[c])===r.y,z=top(r[b])===r.y;if(x&&z)both++;else if(x)candidateOnly++;else if(z)baselineOnly++;else neither++;}
 const candidate=metric(g,c),baseline=metric(g,b);
 return {n,candidate,baseline,paired:{both,candidateOnly,baselineOnly,neither},accuracyDelta:n?candidate.hitRate-baseline.hitRate:null,brierDelta:n?candidate.brier-baseline.brier:null,logLossDelta:n?candidate.logLoss-baseline.logLoss:null};
}
export function poissonReport(state,now){
 const a=state.poisson120StartedAt,all=(state.fixtures??[]).filter(comp),base={version:V,officialChanged:false,autoPromote:false,cutoffMinutes:65,windowDays:28};
 if(!F(a))return {...base,status:"NOT_STARTED",locked:0,graded:0,tripleMatched:0};
 const due=all.filter(f=>F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-65*M&&f.startMs-65*M>=a&&f.startMs-65*M<=now&&f.startMs<a+28*D);
 const locked=all.map(f=>({f,c:select(f,a,now)})).filter(x=>x.c),reasons={};
 for(const {c} of locked)reasons[c.model.reason]=(reasons[c.model.reason]??0)+1;
 const graded=locked.filter(({f})=>f.poisson120Evaluation?.status==="VERIFIED"&&F(f.poisson120Evaluation.verifiedAt)&&f.poisson120Evaluation.verifiedAt>f.startMs&&f.poisson120Evaluation.verifiedAt<=now).map(({f,c})=>({...c,y:f.poisson120Evaluation.y,league:f.league}));
 const compare=g=>({poissonVsMarket:pair(g,"poisson","market"),poissonVsV5:pair(g,"poisson","v5"),mix10VsMarket:pair(g,"mix10","market"),mix20VsMarket:pair(g,"mix20","market"),triple: Object.fromEntries(["poisson","market","v5"].map(k=>[k,metric(g.filter(r=>validProb(r.poisson)&&validProb(r.v5)),k)]))});
 const comparisons=compare(graded);
 return {...base,status:now<a+28*D?"COLLECTING":"REVIEW_REQUIRED",startedAt:a,endsAt:a+28*D,locked:locked.length,modeled:locked.filter(x=>validProb(x.c.poisson)).length,v5Modeled:locked.filter(x=>validProb(x.c.v5)).length,graded:graded.length,tripleMatched:comparisons.triple.poisson.n,reasons,deadline:{due:due.length,missed:due.filter(f=>!select(f,a,now)).length},comparisons,byDataPolicy:Object.fromEntries([...new Set(graded.map(r=>r.model.dataPolicy??"CC0_ONLY"))].map(p=>[p,compare(graded.filter(r=>(r.model.dataPolicy??"CC0_ONLY")===p))])),byLeague:Object.fromEntries(Object.keys(leagueMap).map(l=>[l,compare(graded.filter(r=>r.league===l))]))};
}
export function readiness(fixtures,now,a=getArchive()){
 const g=fixtures.filter(f=>f.sport==="축구"&&f.startMs>=now+65*M&&f.startMs<=now+7*D),reasons={},byLeague={};let modeled=0,stale=0;
 for(const f of g){const m=resolvePoisson(f,now,a),r=byLeague[f.league]??={total:0,modeled:0,stale:0,reasons:{}};r.total++;r.reasons[m.reason]=(r.reasons[m.reason]??0)+1;reasons[m.reason]=(reasons[m.reason]??0)+1;if(m.reason==="MODELED"){modeled++;r.modeled++;if(m.home.recent90<5||m.away.recent90<5){stale++;r.stale++;}}}
 return {diagnosticOnly:true,actualNewLocks:0,total:g.length,modeled,stale,scopeEligible:g.filter(comp).length,reasons,byLeague};
}
