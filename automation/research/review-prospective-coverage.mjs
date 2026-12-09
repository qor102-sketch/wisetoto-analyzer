// Read-only diagnosis at stored V5 lock timestamps. Never create/backfill a lock.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {combinedHistory} from "./early-advanced.mjs";
import {scoringCoverage,scoringModel,sparseScoringModel} from "./sport-specific.mjs";
import {identityAudit} from "./fixture-integrity.mjs";
const [ledgerPath,researchPath,out]=process.argv.slice(2);
const lr=readFileSync(ledgerPath),rr=readFileSync(researchPath),ledger=JSON.parse(lr),state=JSON.parse(rr),now=Date.now();
if(ledger.schema!=="wisetoto-collect-first-v1"||state.schema!=="wisetoto-market-evidence-v1"||!Array.isArray(ledger.records)||!Array.isArray(state.fixtures))throw Error("INVALID_INPUT");
const bundles=["epl","laliga","seriea","bundesliga","ligue1"].map(n=>JSON.parse(readFileSync(new URL("./history/openfootball-"+n+".json",import.meta.url),"utf8")));
const norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g,""),key=f=>JSON.stringify([f.sport,norm(f.league)]);
const F=Number.isFinite,cut=65*60000,activation=state.specificStartedAt,rows=[],byReason={},leagues={};
for(const f of state.fixtures){
 const c=f.specificV5;
 if(!["축구","야구"].includes(f.sport)||c?.version!=="sport-specific-v5"||!F(c.asOf)||!F(c.lockedAt)||!F(activation)||c.asOf<activation||c.asOf>c.lockedAt||c.lockedAt-c.asOf>5*60000||c.lockedAt>f.startMs-cut||c.lockedAt>now)continue;
 const hist=combinedHistory(ledger.records,c.asOf,activation,bundles).groups.get(key(f))??[];
 const d=scoringCoverage(f,hist,c.asOf),v=scoringModel(f,hist,c.asOf),s=sparseScoringModel(f,hist,c.asOf);
 const m=c.market,sp=s?.prob??null,mix=sp?Object.fromEntries(Object.keys(m).map(k=>[k,.8*m[k]+.2*sp[k]])):null;
 const y=F(f.truth?.verifiedAt)&&f.truth.verifiedAt>f.startMs&&f.truth.verifiedAt<=now&&Object.hasOwn(m,f.truth.winner)?f.truth.winner:null;
 const row={id:f.id,sport:f.sport,league:f.league,home:f.home,away:f.away,asOf:c.asOf,lockedAt:c.lockedAt,startMs:f.startMs,originalModeled:!!c.model,replayV5:!!v,diagnostic:d,sparseAvailable:!!s,market:m,originalV5:c.model,sparse:sp,sparseMix:mix,y};
 rows.push(row);byReason[d.reason]=(byReason[d.reason]??0)+1;
 const k=key(f),l=leagues[k]??={sport:f.sport,league:f.league,n:0,original:0,replay:0,sparse:0};l.n++;l.original+=Number(!!c.model);l.replay+=Number(!!v);l.sparse+=Number(!!s);
}
const top=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const round=x=>Number(x.toFixed(6));
function metric(a,k){return {graded:a.length,hits:a.filter(r=>top(r[k])===r.y).length,hitRate:a.length?round(a.filter(r=>top(r[k])===r.y).length/a.length):null,brier:a.length?round(a.reduce((n,r)=>n+Object.keys(r[k]).reduce((s,k2)=>s+(r[k][k2]-Number(k2===r.y))**2,0),0)/a.length):null,logLoss:a.length?round(a.reduce((n,r)=>n-Math.log(Math.max(1e-9,r[k][r.y])),0)/a.length):null};}
const same=(a,arms)=>Object.fromEntries(arms.map(k=>[k,metric(a,k)]));
const joint=rows.filter(r=>r.y&&r.originalV5&&r.sparse),extra=rows.filter(r=>r.y&&!r.originalV5&&r.sparse),allSparse=rows.filter(r=>r.y&&r.sparse);
const audit=identityAudit(ledger.records,now),pending=ledger.records.filter(r=>r.verdict==="PENDING"),past=pending.filter(r=>r.startMs<=now-86400000),residual={};
for(const r of past){const k=r.league;residual[k]=(residual[k]??0)+1;}
const summary={schema:"prospective-coverage-replay-v1",at:new Date(now).toISOString(),inputHashes:{ledger:createHash("sha256").update(lr).digest("hex"),research:createHash("sha256").update(rr).digest("hex")},notProspective:true,notBlind:true,originalLocksPreserved:true,locked:rows.length,originalModeled:rows.filter(r=>r.originalModeled).length,replayV5Modeled:rows.filter(r=>r.replayV5).length,sparseModeled:rows.filter(r=>r.sparseAvailable).length,additionalSparse:rows.filter(r=>!r.originalModeled&&r.sparseAvailable).length,byReason,leagues:Object.values(leagues),matchedExisting:same(joint,["market","originalV5","sparse","sparseMix"]),matchedAdditional:same(extra,["market","sparse","sparseMix"]),matchedAllSparse:same(allSparse,["market","sparse","sparseMix"]),pending:pending.length,overdue:past.length,overdueByLeague:residual,identity:audit.summary,officialChanged:false,autoPromote:false};
writeFileSync(out,JSON.stringify({summary,rows,overdueRows:past.map(r=>({key:r.key,sport:r.sport,league:r.league,home:r.home,away:r.away,startMs:r.startMs,checkReason:r.checkReason,duplicate:audit.blocked.has(r.key)}))},null,2)+"\n");
console.log("PROSPECTIVE_COVERAGE_REPLAY "+JSON.stringify(summary));
