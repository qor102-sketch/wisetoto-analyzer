// Read-only regression probe against the original Dec 18 cohort.
// Does not edit the source ledger; only measures provider-verified recovery.
import {readFile} from "node:fs/promises";
import {lookupEspnFinal} from "./espn-fast-final.mjs";
import {identityAudit} from "./fixture-integrity.mjs";

const path=process.argv[2];
if(!path)throw Error("LEDGER_PATH_REQUIRED");
const state=JSON.parse(await readFile(path,"utf8"));
if(state.schema!=="wisetoto-collect-first-v1"||!Array.isArray(state.records))throw Error("INVALID_LEDGER");
const from=Date.parse("2026-12-18T00:00:00+09:00"),to=Date.parse("2026-12-18T09:00:00+09:00");
const now=Date.now(),base=process.env.WISETOTO_URL||"https://wisetoto-analyzer.vercel.app";
const cohort=state.records.filter(r=>r.sport==="축구"&&r.startMs>=from&&r.startMs<to);
const blocked=identityAudit(state.records,now).blocked,cache=new Map(),results=[];
for(const r of cohort){
 const c={home:r.home,away:r.away,stored:r.verdict,strictPre:!!r.pregameCapturedAt};
 if(blocked.has(r.key)){results.push({...c,ok:false,reason:"IDENTITY_COLLISION"});continue;}
 const x=await lookupEspnFinal(r,{base,cache,now});
 results.push({...c,ok:x.ok===true,...(x.ok?{gameId:x.gameId,result:x.result,
  conflict:r.verdict==="VERIFIED"&&(r.final?.homeScore!==x.result.homeScore||r.final?.awayScore!==x.result.awayScore)}:{reason:x.waitReason})});
}
console.log("DEC18_PRE_FINAL_READONLY "+JSON.stringify({
 total:cohort.length,strictCaptured:cohort.filter(r=>Number.isFinite(r.pregameCapturedAt)).length,
 previouslyVerified:cohort.filter(r=>r.verdict==="VERIFIED").length,
 providerVerified:results.filter(r=>r.ok).length,
 recoverablePending:results.filter(r=>r.ok&&r.stored==="PENDING").length,
 conflicts:results.filter(r=>r.conflict).length,sharedRequests:cache.size,ledgerWritten:false,results
}));
