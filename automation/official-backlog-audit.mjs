// Read-only historical result discovery for official PRE entries older than
// the independent collection ledger. No synthetic PRE or automatic mutation.
import fs from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {directLeague,fetchDirectRange,matchDirect,retainedIdentity} from "./research/fixture-integrity.mjs";
import {fixtureKey} from "./research/collect-first.mjs";
const D=86400000;
const key=r=>fixtureKey({...r,gameDateMs:r.startMs});
const exact=r=>key(r)+"|"+String(r.league??"").normalize("NFKC").toLowerCase().replace(/\s+/g,"");
export async function auditOfficialBacklog(history,ledger,now,{fetchFn=fetch}={}){
 const active=new Set(ledger.records.map(exact)),pending=history.records.filter(r=>r.sport==="축구"&&r.status==="PENDING"&&Number.isFinite(r.capturedAt)&&r.capturedAt<r.startMs&&r.startMs<now-2*3600000&&!active.has(exact(r)));
 const candidates=pending.slice(0,24),cache=new Map(),owner=new Map(),results=[];
 for(const r of ledger.records)for(const p of retainedIdentity(r,now).filter(p=>p.provider==="ESPN")){
  const k=p.scope+"|"+p.id,a=owner.get(k)??new Set();a.add(exact(r));owner.set(k,a);
 }
 // Bounded sequential daily source reads and shared cache.
 let calls=0,halt=false;
 for(const r of candidates){
  const league=directLeague(r),out={id:r.id,home:r.home,away:r.away,league:r.league,startMs:r.startMs};
  if(!league){results.push({...out,status:"LEAGUE_UNSUPPORTED"});continue;}
  const utcDay=Math.floor(r.startMs/D)*D,ck=league+"|"+utcDay;
  try{
   if(!cache.has(ck)){
    if(halt||calls>=16)throw Error("SOURCE_REQUEST_BUDGET");
    calls++;cache.set(ck,await fetchDirectRange(league,utcDay,utcDay,{fetchFn}));
   }
   let p=matchDirect(r,cache.get(ck).events,now);
   // North American fixtures shortly after midnight UTC may appear in the
   // source's preceding LOCAL day. Still require the exact original kickoff.
   // Never do a date retry to resolve conflicting or ambiguous identities.
   if(league==="usa.1"&&r.startMs-utcDay<10*3600000&&p.reason==="NO_EXACT_MATCH"){
    const prev=utcDay-D,pc=league+"|"+prev;
    if(!cache.has(pc)){
     if(halt||calls>=16)throw Error("SOURCE_REQUEST_BUDGET");
     calls++;cache.set(pc,await fetchDirectRange(league,prev,prev,{fetchFn}));
    }
    p=matchDirect(r,[...cache.get(ck).events,...cache.get(pc).events],now);
   }
   if(!p.identity||p.identity.sourceKickoffAt!==r.startMs){results.push({...out,status:p.identity?"SOURCE_KICKOFF_NOT_EXACT":p.reason});continue;}
   const id=p.identity.scope+"|"+p.identity.id;
   if((owner.get(id)?.size??0)>0&&(!owner.get(id).has(exact(r))||owner.get(id).size>1)){results.push({...out,status:"PROVIDER_ID_ALREADY_ASSIGNED"});continue;}
   if(!p.final?.ok){results.push({...out,status:p.reason});continue;}
   results.push({...out,status:"EXACT_REGULATION_FINAL_CANDIDATE",source:p.final.source,providerId:p.identity.id,providerScope:p.identity.scope,evidence:p.final.sourceEvidence,score:p.final.result,observedAt:now});
  }catch(e){const reason=String(e.message);if(/HTTP_(403|429)/.test(reason))halt=true;results.push({...out,status:reason.slice(0,80)});}
 }
 const count=new Map();for(const r of results)if(r.status==="EXACT_REGULATION_FINAL_CANDIDATE"){const k=r.providerScope+"|"+r.providerId;count.set(k,(count.get(k)??0)+1);}
 for(const r of results)if(r.status==="EXACT_REGULATION_FINAL_CANDIDATE"&&count.get(r.providerScope+"|"+r.providerId)>1)r.status="PROVIDER_ID_DUPLICATE_CANDIDATE";
 const reasons={};for(const r of results)reasons[r.status]=(reasons[r.status]??0)+1;
 return {pending:pending.length,audited:results.length,requests:calls,exactCandidates:results.filter(r=>r.status==="EXACT_REGULATION_FINAL_CANDIDATE").length,reasons,results,officialChanged:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [history,ledger]=await Promise.all(process.argv.slice(2,4).map(p=>fs.readFile(p,"utf8").then(JSON.parse)));
 console.log("OFFICIAL_BACKLOG_READ_ONLY "+JSON.stringify(await auditOfficialBacklog(history,ledger,Date.now())));
}
