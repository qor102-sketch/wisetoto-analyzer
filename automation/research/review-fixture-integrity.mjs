import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {auditDirect,applyIdentityAndFinalPlan,identityAudit,directLeague} from "./fixture-integrity.mjs";
import {mergeProviderFinal} from "./collect-first.mjs";
const [input,output]=process.argv.slice(2),raw=readFileSync(input),state=JSON.parse(raw),at=Date.now();
if(state.schema!=="wisetoto-collect-first-v1"||!Array.isArray(state.records)||state.records.some(r=>!["축구","야구"].includes(r.sport)))throw Error("INVALID_FOCUSED_LEDGER");
const counts=s=>({rows:s.records.length,verified:s.records.filter(r=>r.verdict==="VERIFIED").length,pending:s.records.filter(r=>r.verdict==="PENDING").length,overdue:s.records.filter(r=>r.verdict==="PENDING"&&r.startMs<=at-86400000).length,missingSportsApiId:s.records.filter(r=>r.fixtureId==null).length});
const before=counts(state),audit=identityAudit(state.records,at),direct=await auditDirect(state,at),after=applyIdentityAndFinalPlan(state,direct.proposals,at,mergeProviderFinal);
const old=new Map(state.records.map(r=>[r.key,r]));
for(const r of after.state.records){const p=old.get(r.key);if(!p||p.fixtureId!==r.fixtureId||p.startMs!==r.startMs||JSON.stringify(p.odds)!==JSON.stringify(r.odds)||JSON.stringify(p.latestOdds)!==JSON.stringify(r.latestOdds)||JSON.stringify(p.lineup)!==JSON.stringify(r.lineup)||p.pregameCapturedAt!==r.pregameCapturedAt||p.verdict==="VERIFIED"&&(p.verifiedAt!==r.verifiedAt||JSON.stringify(p.final)!==JSON.stringify(r.final)||p.resultSource!==r.resultSource))throw Error("IMMUTABILITY_REGRESSION");}
const a=identityAudit(after.state.records,at);
const result={schema:"fixture-integrity-review-v1",at:new Date(at).toISOString(),inputSha256:createHash("sha256").update(raw).digest("hex"),before,after:counts(after.state),identityBefore:audit.summary,identityAfter:a.summary,newVerified:after.settled,blockedFinals:after.blocked,sources:direct.sources,errors:direct.errors,reasons:direct.reasons,attempted:direct.attempted.length,identityProposals:direct.proposals.length,overdueNewlySupported:state.records.filter(r=>r.verdict==="PENDING"&&r.startMs<=at-86400000&&["uefa.nations","fifa.friendly","concacaf.nations.league","ita.coppa_italia"].includes(directLeague(r))).length,settledRows:after.state.records.filter(r=>old.get(r.key).verdict==="PENDING"&&r.verdict==="VERIFIED").map(r=>({key:r.key,league:r.league,home:r.home,away:r.away,final:r.final,gameId:r.finalProviderGameId})),quarantinedKeys:[...a.blocked],officialChanged:false,productionChanged:false};
writeFileSync(output,JSON.stringify(result,null,2)+"\n");
console.log("FIXTURE_INTEGRITY_REVIEW "+JSON.stringify({...result,quarantinedKeys:undefined,settledRows:undefined}));
