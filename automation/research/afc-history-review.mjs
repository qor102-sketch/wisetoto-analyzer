// Bounded read-only AFC competition history. No historical availability claim.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {fetchDirectRange,matchDirect,directLeague} from "./fixture-integrity.mjs";
import {scoringCoverage,scoringModel,sparseScoringModel} from "./sport-specific.mjs";
const D=86400000,H=3600000,now=Date.now(),league="afc.champions",name="AFC 챔피언스리그 엘리트";
const raw=readFileSync(process.argv[2]),ledger=JSON.parse(raw),research=JSON.parse(readFileSync(process.argv[3]));
if(ledger.schema!=="wisetoto-collect-first-v1"||research.schema!=="wisetoto-market-evidence-v1")throw Error("SCHEMA");
const local=ledger.records.filter(r=>r.sport==="축구"&&directLeague(r)===league),dates=new Set();
const add=d=>{if(d>=now-450*D&&d<now+7*D)dates.add(new Date(d).toISOString().slice(0,10));};
for(const r of local)for(const h of [-12,0,12])add(r.startMs+h*H);
// Conference schedules normally use Monday–Thursday; this is a discovery
// subset, not a claim of season completeness. No request per team or fixture.
for(const [a,b] of [["2026-02-01","2026-03-31"],["2026-09-01","2026-12-08"]])for(let d=Date.parse(a);d<=Date.parse(b);d+=D)if([1,2,3,4].includes(new Date(d).getUTCDay()))add(d);
const days=[...dates].sort().slice(-110),all=[],sources=[],errors=[];
for(let i=0;i<days.length;i+=4)await Promise.all(days.slice(i,i+4).map(async date=>{
 try{const d=Date.parse(date+"T00:00:00Z"),x=await fetchDirectRange(league,d,d);sources.push({date,url:x.url,rawCount:x.rawCount});all.push(...x.events);}
 catch(e){errors.push({date,reason:String(e.message??e)});}
}));
const unique=new Map(),conflict=new Set();
for(const e of all){if(unique.has(e.id)&&JSON.stringify(unique.get(e.id))!==JSON.stringify(e))conflict.add(e.id);unique.set(e.id,e);}
const events=[...unique.values()].filter(e=>!conflict.has(e.id));
const at=Date.now(),rows=[];
for(const e of events){
 if(!e.completed||!["STATUS_FULL_TIME","STATUS_FINAL"].includes(e.statusName)||Date.parse(e.date)+2*D>at)continue;
 const h=e.competitors.find(x=>x.homeAway==="home"),a=e.competitors.find(x=>x.homeAway==="away");
 if(!h||!a||h.teamId===a.teamId||![h.score,a.score].every(x=>/^\d+$/.test(String(x??""))&&Number(x)<=30))continue;
 rows.push({sport:"축구",league:name,home:h.teamId,away:a.teamId,startMs:Date.parse(e.date),final:{homeScore:Number(h.score),awayScore:Number(a.score)},featureDateOnly:true,knownAt:at,sourceId:e.id,source:"ESPN_AFC_ELITE",homeName:h.name,awayName:a.name});
}
rows.sort((a,b)=>a.startMs-b.startMs||a.sourceId.localeCompare(b.sourceId));
const matches=[],unmatched=[];
for(const r of local){
 const x=matchDirect(r,events,at);
 if(!x.identity){unmatched.push({key:r.key,reason:x.reason});continue;}
 const e=events.find(e=>e.id===x.identity.id),h=e.competitors.find(x=>x.homeAway==="home"),a=e.competitors.find(x=>x.homeAway==="away");
 const f={sport:"축구",league:name,home:h.teamId,away:a.teamId};
 const d=scoringCoverage(f,rows,at);
 matches.push({key:r.key,home:r.home,away:r.away,startMs:r.startMs,sourceId:e.id,homeId:h.teamId,awayId:a.teamId,upcoming:r.startMs>=at+65*60000,coverage:d,modelAvailable:!!scoringModel(f,rows,at),sparseAvailable:!!sparseScoringModel(f,rows,at)});
}
const duplicate=new Set(matches.filter((m,i)=>matches.some((x,j)=>i!==j&&x.sourceId===m.sourceId)).map(x=>x.sourceId));
const future=matches.filter(m=>m.upcoming&&!duplicate.has(m.sourceId));
const audit={schema:"afc-history-review-v1",knownAt:new Date(at).toISOString(),notCompleteSeason:true,trainingApproved:false,source:"ESPN",league,requests:days.length,success:sources.length,errors,conflictingSourceIds:[...conflict],games:rows.length,teams:new Set(rows.flatMap(r=>[r.home,r.away])).size,linkedLedgerRows:matches.length,duplicateSourceIds:[...duplicate],upcomingLinked:future.length,upcomingModeled:future.filter(m=>m.modelAvailable).length,upcomingSparse:future.filter(m=>m.sparseAvailable).length,oldLocksRewritten:false,historicalPublicationVerified:false,ledgerSha256:createHash("sha256").update(raw).digest("hex"),sources,rows,matches,unmatched};
writeFileSync(process.argv[4],JSON.stringify(audit,null,2)+"\n");
console.log("AFC_HISTORY_REVIEW "+JSON.stringify({...audit,sources:undefined,rows:undefined,matches:undefined,unmatched:unmatched.length}));
