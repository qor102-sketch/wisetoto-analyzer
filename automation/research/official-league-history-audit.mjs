// Read-only replay of source-owned J2 and K League regular-league finals.
// No settlement, training, rescheduling, source ID overwrite or lock migration.
import {isJleagueJ2,officialJ2ListUrl,lookupJleagueJ2Final,parseJleagueJ2Final,officialJ2Matches,jleagueOfficialTeamEq} from "./jleague-j2-final.mjs";
import {officialKLeagueId,officialKLeagueRequest,lookupOfficialKLeagueFinal} from "./kleague-official-final.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {fixtureKey} from "./collect-first.mjs";
const M=60000,D=86400000;
const count=(o,k)=>o[k]=(o[k]??0)+1;
const source=r=>isJleagueJ2(r)?"JLEAGUE":officialKLeagueId(r)?"KLEAGUE":null;
const expectedEvidence={JLEAGUE:"JLEAGUE_OFFICIAL_J2_FULL_TIME",KLEAGUE:"KLEAGUE_OFFICIAL_FE_Y_MATCH"};
const describe=r=>({key:r.key,league:r.league,home:r.home,away:r.away,kickoff:new Date(r.startMs).toISOString(),verdict:r.verdict,storedId:r.finalProviderGameId??null,stored:r.final??null});
const validScore=v=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=20;
const side=q=>q.homeScore>q.awayScore?"win":q.homeScore<q.awayScore?"lose":"draw";
const canonical=r=>fixtureKey({sport:r.sport,home:r.home,away:r.away,gameDateMs:r.startMs});
const group=(rows,key)=>{const m=new Map();for(const r of rows){const k=key(r);if(k)m.set(k,[...(m.get(k)??[]),r]);}return m;};
const scopeKey=(r,provider,id)=>provider+":"+(provider==="JLEAGUE"?"j2":officialKLeagueId({sport:"축구",league:r.league})) + ":"+id;
const normalizedIdentity=(r,i)=>i.provider==="JLEAGUE_DETAIL"&&source(r)==="JLEAGUE"&&/^j2\/20\d{2}\/\d{6}$/.test(i.id)?scopeKey(r,"JLEAGUE",i.id.slice(3)):i.provider===source(r)?scopeKey(r,i.provider,i.id):null;
function officialOwners(rows,at){
 const map=new Map();for(const r of rows.filter(x=>source(x)))for(const i of retainedIdentity(r,at)){const k=normalizedIdentity(r,i);if(k){const a=map.get(k)??new Set();a.add(r.key);map.set(k,a);}}return map;
}
export function compareOfficialFinal(r,p,owners){
 if(p?.ok!==true||p.finalConfirmed!==true)return {status:"SOURCE_UNCONFIRMED",reason:p?.waitReason??"INVALID_SOURCE_RESPONSE"};
 if(p.source!==source(r)||p.sourceEvidence!==expectedEvidence[p.source]||typeof p.gameId!=="string"||!p.gameId||!validScore(p.result?.homeScore)||!validScore(p.result?.awayScore))return {status:"SOURCE_PROOF_INVALID"};
 const q={source:p.source,id:p.gameId,evidence:p.sourceEvidence,official:p.result};
 const other=[...(owners.get(scopeKey(r,p.source,p.gameId))??[])].filter(k=>k!==r.key);
 if(other.length)return {...q,status:"SOURCE_ID_COLLISION",otherOwners:other};
 if(r.verdict!=="VERIFIED")return {...q,status:"PENDING_FINAL_CANDIDATE",requiresSeparateApproval:true};
 if(r.resultSource!==p.source||r.finalEvidence!==p.sourceEvidence)return {...q,status:"STORED_SOURCE_BASIS_MISMATCH"};
 if(r.finalProviderGameId!==p.gameId)return {...q,status:r.finalProviderGameId?"SOURCE_ID_MISMATCH":"STORED_ID_MISSING"};
 if(!validScore(r.final?.homeScore)||!validScore(r.final?.awayScore))return {...q,status:"STORED_SCORE_INVALID"};
 const equal=r.final.homeScore===p.result.homeScore&&r.final.awayScore===p.result.awayScore;
 return {...q,status:equal?"MATCH":"MISMATCH",changedOutcome:!equal&&side(r.final)!==side(p.result)};
}
function scheduleCandidates(html,r,at){
 const parsed=officialJ2Matches(html);if(!parsed.ok)return [];
 const out=[];for(const g of parsed.matches){
  if(!jleagueOfficialTeamEq(r.home,g.homeTeam?.fullName??g.homeTeam?.name)||!jleagueOfficialTeamEq(r.away,g.awayTeam?.fullName??g.awayTeam?.name))continue;
  if(!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(String(g.time??"")))continue;
  const t=Date.parse(g.officialDate+"T"+String(g.time).padStart(5,"0")+":00+09:00");
  if(!Number.isFinite(t)||Math.abs(t-r.startMs)>36*60*M)continue;
  // This is diagnostic only. Validate the official identity from the source's
  // clock, but never substitute that clock into the real ledger or predictions.
  const p=parseJleagueJ2Final(html,{...r,startMs:t},{now:at});
  out.push({kickoff:new Date(t).toISOString(),deltaMinutes:(t-r.startMs)/M,state:g.state??null,sourceId:p.gameId??null,proof:p.ok?p:{ok:false,reason:p.waitReason}});
 }
 return out;
}
// Exact official match detail is a diagnostic lane when the daily list no
// longer contains a previously observed pregame lineup ID. Do not infer a
// score or settlement from a page heading, title, or unstructured text.
export function retainedJ2DetailUrl(r,at){
 if(!isJleagueJ2(r)||!Number.isFinite(r.startMs))return null;
 const ids=retainedIdentity(r,at).filter(x=>x.provider==="JLEAGUE_DETAIL"&&x.evidence==="EXISTING_PREGAME_LINEUP"&&/^j2\/20\d{2}\/\d{6}$/.test(x.id));
 if(ids.length!==1)return null;
 const i=ids[0],day=new Date(r.startMs+9*3600000).toISOString().slice(0,10),season=Number(day.slice(0,4))-(Number(day.slice(5,7))<=6?1:0);
 if(i.id.slice(3,7)!==String(season)||i.id.slice(8,12)!==day.slice(5,7)+day.slice(8,10))return null;
 return "https://www.jleague.jp/en/match/"+i.id+"/";
}
function detailDiagnostic(html){
 if(typeof html!=="string"||html.length<200||html.length>2500000)return {status:"DETAIL_DOCUMENT_UNCONFIRMED"};
 const title=(html.match(/<title[^>]*>([^<]{1,400})<\/title>/i)?.[1]??"").replace(/&amp;/g,"&").trim();
 const plain=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/\s+/g," ").trim();
 const ft=plain.search(/\b(?:Full Time|Match Finished|Match Ended|Final Score)\b|試合終了/i);
 if(ft<0)return {status:/\bLoading\b/i.test(plain)?"DETAIL_LOADING_OR_UNCONFIRMED":"DETAIL_RESULT_UNCONFIRMED",title,diagnosticOnly:true};
 return {status:"DETAIL_READ_REVIEW_REQUIRED",title,headerExcerpt:plain.slice(Math.max(0,ft-300),ft+300),diagnosticOnly:true};
}
export async function auditOfficialLeagueHistory(ledger,research,at,{fetchFn=fetch,maxRequests=45,maxPending=10,pauseMs=200,sleepFn=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const all=ledger.records.filter(r=>source(r)),verified=all.filter(r=>r.verdict==="VERIFIED"),due=all.filter(r=>r.verdict==="PENDING"&&r.startMs<=at-150*M),identity=identityAudit(ledger.records,at),owners=officialOwners(ledger.records,at),caches={JLEAGUE:new Map(),KLEAGUE:new Map()},requests={JLEAGUE:0,KLEAGUE:0},halt={},samples=[],pending=[],seen=new Map(),byLeague={},summary={};
 const limit=Math.max(0,Math.min(45,Number.isInteger(maxRequests)?maxRequests:0));
 let total=0;
 const guarded=provider=>async(url,opts)=>{
  if(halt[provider])throw Error("SOURCE_HALTED_"+halt[provider]);
  if(total>=limit){halt[provider]="REQUEST_LIMIT";throw Error("REQUEST_LIMIT");}
  if(total&&pauseMs>0)await sleepFn(pauseMs);
  total++;requests[provider]++;
  const res=await fetchFn(url,opts);
  if([403,429].includes(res.status))halt[provider]="HTTP_"+res.status;
  return res;
 };
 const query=async r=>{
  const p=source(r),cache=caches[p],key=p==="JLEAGUE"?officialJ2ListUrl(r):officialKLeagueRequest(r)?.key;
  if(!key)return {ok:false,waitReason:"UNSUPPORTED_REQUEST"};
  if(halt[p]&&!cache.has(key))return {ok:false,waitReason:"SOURCE_HALTED_"+halt[p]};
  return p==="JLEAGUE"?lookupJleagueJ2Final(r,{fetchFn:guarded(p),cache,now:at}):lookupOfficialKLeagueFinal(r,{fetchFn:guarded(p),cache,now:at});
 };
 // source requests are sequential and cached by date / league-month, so
 // 153 historical fixtures need roughly 21 requests, not 153.
 for(const r of verified){
  const p=source(r);
  if(identity.blocked.has(r.key)){samples.push({...describe(r),status:"LEDGER_IDENTITY_CONFLICT"});continue;}
  const result=await query(r),q=compareOfficialFinal(r,result,owners);
  samples.push({...describe(r),...q});
 }
 for(const r of due.slice(0,Math.max(0,Math.min(10,maxPending)))){
  if(identity.blocked.has(r.key)){pending.push({...describe(r),status:"LEDGER_IDENTITY_CONFLICT"});continue;}
  const q=compareOfficialFinal(r,await query(r),owners),item={...describe(r),...q,canAutoSettle:false};
  if(q.status==="SOURCE_UNCONFIRMED"&&source(r)==="JLEAGUE"){
   const candidates=[];
   for(const offset of [0,-D,D]){
    const probe={...r,startMs:r.startMs+offset},url=officialJ2ListUrl(probe);
    if(!caches.JLEAGUE.has(url)&&!halt.JLEAGUE)await query(probe);
    const cached=caches.JLEAGUE.get(url);if(cached?.ok)candidates.push(...scheduleCandidates(cached.html,r,at));
   }
   const distinct=group(candidates,x=>x.sourceId??x.kickoff+"|"+x.state);
   item.scheduleCandidates=[...distinct.values()].map(v=>v[0]);
   const contradictory=[...distinct.values()].some(v=>v.some(x=>JSON.stringify(x)!==JSON.stringify(v[0])));
   // Do not resolve a moved kickoff even if there's a single candidate.
   if(contradictory)item.scheduleStatus="CONFLICTING_OFFICIAL_SCHEDULE";
   else if(item.scheduleCandidates.length===1){
    const c=item.scheduleCandidates[0],p=c.proof;
    if(p.ok){const other=[...(owners.get(scopeKey(r,p.source,p.gameId))??[])].filter(k=>k!==r.key);item.scheduleStatus=other.length?"SOURCE_ID_COLLISION":"OFFICIAL_SCHEDULE_DIFFERENCE";item.scheduleOtherOwners=other;}
    else item.scheduleStatus="OFFICIAL_FIXTURE_FINAL_UNCONFIRMED";
   }else item.scheduleStatus=item.scheduleCandidates.length?"AMBIGUOUS_OFFICIAL_SCHEDULE":"NO_OFFICIAL_FIXTURE_WITHIN_36H";
  }
  const detailUrl=retainedJ2DetailUrl(r,at);
  if(detailUrl&&q.status==="SOURCE_UNCONFIRMED"){
   if(halt.JLEAGUE)item.retainedDetail={url:detailUrl,status:"SOURCE_HALTED_"+halt.JLEAGUE};
   else{
    const readDetail=async url=>{try{const res=await guarded("JLEAGUE")(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000),headers:{accept:"text/html"}});return {url,...(res.ok?detailDiagnostic(await res.text()):{status:"HTTP_"+res.status})};}catch(e){return {url,status:"DETAIL_UNAVAILABLE",reason:String(e?.message??e).slice(0,100)};}};
    item.retainedDetail=await readDetail(detailUrl);
    // The Japanese-language route uses the same independently retained ID.
    // No fallback to another fixture, domain, or wider identity tolerance.
    if(item.retainedDetail.status!=="DETAIL_READ_REVIEW_REQUIRED"&&!halt.JLEAGUE)item.retainedDetailJapanese=await readDetail(detailUrl.replace("/en/match/","/match/"));
   }
  }
  pending.push(item);
 }
 // Two rows can independently match one external ID even if it was not
 // previously retained. Flag rather than double count either of them.
 for(const item of [...samples,...pending])if(item.id&&item.source&&["MATCH","MISMATCH","PENDING_FINAL_CANDIDATE"].includes(item.status)){const k=scopeKey(item,item.source,item.id),a=seen.get(k)??[];a.push(item);seen.set(k,a);}
 for(const a of seen.values())if(a.length>1)for(const q of a){q.previousStatus=q.status;q.status="DUPLICATE_SOURCE_MATCH_HOLD";}
 const rmap=group(Object.values(research.fixtures??{}),canonical),lmap=group(ledger.records,canonical),researchSummary={},researchMismatches=[];
 for(const q of samples){count(summary,q.status);count(byLeague[q.league]??={},q.status);
  if(q.status!=="MATCH")continue;
  const r=verified.find(x=>x.key===q.key),key=canonical(r),matches=rmap.get(key)??[];
  if(!key||lmap.get(key)?.length!==1||matches.length>1||matches.length===1&&matches[0].league!==r.league){count(researchSummary,"AMBIGUOUS");continue;}
  if(!matches.length){count(researchSummary,"NOT_FOUND");continue;}
  count(researchSummary,"MATCHED_FIXTURE");
  const f=matches[0];
  for(const field of ["truth","unifiedEvaluation","poisson120Evaluation","modelLongLeadEvaluation","marketDrawEvaluation"]){
   const e=f[field],y=e?.winner??e?.y;
   if(!e||field!=="truth"&&e.status!=="VERIFIED"||!["win","draw","lose"].includes(y)||e.winner!=null&&e.y!=null&&e.winner!==e.y)continue;
   count(researchSummary,field+"_CHECKED");if(y!==side(q.official))researchMismatches.push({key:q.key,field,stored:y,official:side(q.official)});
  }
 }
 const pendingSummary={};for(const x of pending)count(pendingSummary,x.status);
 return {at:new Date(at).toISOString(),verified:verified.length,due:due.length,replayed:samples.length,summary,byLeague,pendingSummary,pending,requests,halt,researchSummary,researchMismatches,samples,actualLedgerWrites:0,actualResearchWrites:0,officialChanged:false,existingLocksChanged:false,trainingChanged:false,fullExternalVerification:false};
}
