// A one-way POSTMATCH bridge: independent final -> genuine frozen official PRE.
// No market/odds/model updates, no synthetic PRE, no source-ID namespace mixing.
import fs from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {TRACKER_KEY,sportName} from "./logic.mjs";
import {fixtureKey,SCHEMA} from "./research/collect-first.mjs";
import {identityAudit,retainedIdentity} from "./research/fixture-integrity.mjs";
import {scorePlausibility} from "../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs";
import {validReviewedOfficialFinal,reviewedOfficialFinal} from "./reviewed-official-final.mjs";
import {gradeOfficialSoccerPick} from "../WisetotoAnalyzer-LiveFree/src/lib/official-soccer-settlement.mjs";

const proofs={
 ESPN:["ESPN_SCOREBOARD_FINAL","ESPN_EXPLICIT_REGULATION_PERIODS_FINAL","ESPN_CUP_SUMMARY_REGULATION_FINAL","ESPN_ID_FIFA_OFFICIAL_ZERO_AFTER_120"],
 JLEAGUE:["JLEAGUE_OFFICIAL_J2_FULL_TIME","JLEAGUE_CUP_OFFICIAL_REGULATION_FINAL","JLEAGUE_CUP_EXPLICIT_REGULATION_FINAL","JLEAGUE_CUP_OFFICIAL_90MIN_FINAL"],
 KLEAGUE:["KLEAGUE_OFFICIAL_FE_Y_MATCH","KLEAGUE_PLAYOFF_REGULATION_CROSSCHECK"],
 API_FOOTBALL:["API_FOOTBALL_EXACT_FT"]
};
const norm=v=>String(v??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9가-힣]/g,"");
const identity=r=>{
 const key=fixtureKey({...r,gameDateMs:r.startMs}),league=norm(r.league);
 return key&&league&&Number.isSafeInteger(r.startMs)&&norm(r.home)!==norm(r.away)?key+"|"+league:null;
};
const add=(map,k,r)=>{if(k){const list=map.get(k)??[];list.push(r);map.set(k,list);}};
const finite=(...a)=>a.every(Number.isFinite);
function metrics(r,h,a){
 const pre=r.footballPre,shadow=r.venueShadow,out={};
 if(pre&&finite(pre.expectedHome,pre.expectedAway)){
  const x=Math.abs(pre.expectedHome-h),y=Math.abs(pre.expectedAway-a);
  out.footballPreResult={homeAbsError:x,awayAbsError:y,scoreMae:(x+y)/2,totalAbsError:Math.abs(pre.expectedHome+pre.expectedAway-h-a),marginAbsError:Math.abs(pre.expectedHome-pre.expectedAway-h+a)};
 }
 if(shadow&&finite(shadow.rawHome,shadow.rawAway,shadow.shadowHome,shadow.shadowAway)){
  out.venueShadowResult={};
  for(const k of ["raw","shadow"]){
   const x=shadow[k+"Home"],y=shadow[k+"Away"];
   Object.assign(out.venueShadowResult,{[k+"HomeAbsError"]:Math.abs(x-h),[k+"AwayAbsError"]:Math.abs(y-a),[k+"TotalAbsError"]:Math.abs(x+y-h-a),[k+"MarginAbsError"]:Math.abs(x-y-h+a)});
  }
 }
 return out;
}
export function settleOfficial(state,ledger,{now=Date.now(),prior=null,allowedRecordIds=null}={}){
 if(state?.schema!=="wisetoto-auto-v1"||ledger?.schema!==SCHEMA||!Array.isArray(ledger.records))throw Error("OFFICIAL_SETTLEMENT_INPUT_SCHEMA");
 const storage=JSON.parse(state.localStorage[TRACKER_KEY]),rows=Array.isArray(storage)?storage:storage?.records;
 if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=="string")||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("OFFICIAL_SETTLEMENT_TRACKER_SCHEMA");
 const lookup=new Map(),official=new Map(),publicById=new Map((prior?.records??[]).map(r=>[r.id,r]));
 for(const r of ledger.records)add(lookup,identity(r),r);
 for(const r of rows)add(official,identity(r),r);
 const blocked=identityAudit(ledger.records,now).blocked;
 const report={version:1,at:now,eligible:0,settled:0,marketHit:0,marketMiss:0,top1Hit:0,top1Miss:0,reasons:{},matches:[]};
 const reject=reason=>{report.reasons[reason]=(report.reasons[reason]??0)+1;};
 const next=rows.map(r=>{
  if(allowedRecordIds&&!allowedRecordIds.has(r.id))return r;
  if(r.verificationStatus!=="PENDING"||sportName(r.sport)!=="축구"||!(r.startMs<now))return r;
  report.eligible++;
  if(!finite(r.capturedAt,r.startMs)||r.capturedAt<=0||r.capturedAt>=r.startMs){reject("INVALID_PRE_TIME");return r;}
  const k=identity(r),matches=lookup.get(k)??[];
  if(!k||(official.get(k)??[]).length!==1||matches.length!==1){reject(matches.length===0?"NO_EXACT_LEDGER_IDENTITY":"AMBIGUOUS_IDENTITY");return r;}
  const l=matches[0];
  if(typeof l.key!=="string"||l.key!==fixtureKey({...r,gameDateMs:r.startMs})||blocked.has(l.key)||l.identityQuarantine){reject("IDENTITY_QUARANTINED");return r;}
  if(r.fixtureId!=null&&l.fixtureId!=null&&String(r.fixtureId)!==String(l.fixtureId)){reject("SPORTSAPI_ID_CONFLICT");return r;}
  if(l.verdict!=="VERIFIED"||!finite(l.verifiedAt)||l.verifiedAt<=r.startMs||l.verifiedAt>now||
    !(proofs[l.resultSource]?.includes(l.finalEvidence)||(l.historicalRecovery===true&&validReviewedOfficialFinal(l,l.resultSource,l.finalProviderGameId,l.finalEvidence,l.final,l.verifiedAt,now)))||
    // retainedIdentity deduplicates provider/scope/id; a pregame lineup or exact
    // identity proof can replace the evidence label. The raw immutable verified
    // final proof and time are checked above, independently of that label.
    !retainedIdentity(l,now).some(p=>p.provider===l.resultSource&&p.id===String(l.finalProviderGameId))){
   reject("INDEPENDENT_REGULATION_FINAL_UNCONFIRMED");return r;
  }
  const h=l.final?.homeScore,a=l.final?.awayScore;
  if(![h,a].every(Number.isSafeInteger)||!scorePlausibility("축구",h,a).ok){reject("INVALID_FINAL_SCORE");return r;}
  const p=publicById.get(r.id);
  if(p&&p.status!=="PENDING"&&(p.status!=="VERIFIED"||p.result?.homeScore!==h||p.result?.awayScore!==a)){reject("PUBLISHED_RESULT_CONFLICT");return r;}
  if(!Array.isArray(r.marketResults)||!r.marketResults.length||!Array.isArray(r.picks)){reject("FROZEN_MARKETS_MISSING");return r;}
  const truth={homeScore:h,awayScore:a,firstHalfHomeScore:null,firstHalfAwayScore:null,sourceLabel:l.resultSource+" 독립 정규시간 최종 결과"};
  const settle=list=>{
   if(new Set(list.map(x=>x.key)).size!==list.length)return null;
   const out=list.map(x=>{
    const grade=gradeOfficialSoccerPick(x,truth);
    if(!grade||!x.key||!["PENDING",grade.resultStatus].includes(x.resultStatus))return null;
    return {...x,...grade};
   });
   return out.every(Boolean)?out:null;
  };
  const marketResults=settle(r.marketResults),picks=settle(r.picks);
  if(!marketResults||!picks||picks.some(x=>!marketResults.some(m=>m.key===x.key&&m.pick===x.pick&&m.market===x.market&&m.resultStatus===x.resultStatus))){reject("UNSUPPORTED_OR_CONFLICTING_FROZEN_MARKET");return r;}
  if(p?.status==="VERIFIED"){
   const priorMarkets=new Map((p.markets??[]).map(x=>[x.key,x]));
   if(marketResults.some(x=>["HIT","MISS","VOID"].includes(priorMarkets.get(x.key)?.resultStatus)&&priorMarkets.get(x.key).resultStatus!==x.resultStatus)||
     (p.top1&&["HIT","MISS","VOID"].includes(p.top1.resultStatus)&&p.top1.resultStatus!==picks[0]?.resultStatus)){reject("PUBLISHED_GRADE_CONFLICT");return r;}
  }
  const hits=marketResults.filter(x=>x.resultStatus==="HIT").length,misses=marketResults.length-hits;
  report.settled++;report.marketHit+=hits;report.marketMiss+=misses;
  if(picks[0]?.resultStatus==="HIT")report.top1Hit++;
  if(picks[0]?.resultStatus==="MISS")report.top1Miss++;
  report.matches.push({id:r.id,home:r.home,away:r.away,startMs:r.startMs,score:[h,a],source:l.resultSource,providerGameId:l.finalProviderGameId,hits,misses,markets:marketResults.map(x=>({market:x.market,pick:x.pick,actual:x.actualLabel,status:x.resultStatus}))});
  return {...r,...metrics(r,h,a),picks,marketResults,result:truth,verificationStatus:"VERIFIED",verifiedAt:now,
    verifyWaitReason:null,verifyLastCheckedAt:now,verifyMatchMethod:"TEAM_TIME_EXACT",verifyMatchAudit:l.historicalRecovery?"독립 과거 결과 · 종목/리그/킥오프/홈·원정 정확 일치":"독립 장부 · 종목/리그/킥오프/홈·원정 정확 일치",
    verifyResultSource:l.resultSource,independentFinal:{ledgerKey:l.key,source:l.resultSource,providerGameId:l.finalProviderGameId,evidence:l.finalEvidence,verifiedAt:l.verifiedAt,...(l.resultSource==="MLS_OFFICIAL"?{reviewedEvidence:reviewedOfficialFinal(l,now)}:{}),...(l.historicalRecovery?{origin:"HISTORICAL_RESULT_ONLY"}:{})}};
 });
 const updated=report.settled?{...state,localStorage:{...state.localStorage,[TRACKER_KEY]:JSON.stringify(Array.isArray(storage)?next:{...storage,records:next})}}:state;
 return {state:updated,report};
}
async function run(){
 const dir=process.env.WISETOTO_STATE_ROOT??"automation-state",audit=process.argv.includes("--audit-only");
 const read=async name=>JSON.parse(await fs.readFile(dir+"/"+name,"utf8"));
 const [state,ledger]=await Promise.all([read("state.json"),read("collect-first-state.json")]);
 const prior=await read("prior-public-history.json").catch(()=>null);
 const out=settleOfficial(state,ledger,{prior});
 if(!audit){
  if(out.report.settled){await fs.writeFile(dir+"/state.json.settle-tmp",JSON.stringify(out.state)+"\n");await fs.rename(dir+"/state.json.settle-tmp",dir+"/state.json");}
  await fs.writeFile(dir+"/official-postmatch.json",JSON.stringify(out.report,null,2)+"\n");
  if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,"changed="+(out.report.settled>0)+"\n");
 }
 console.log("OFFICIAL_INDEPENDENT_SETTLEMENT "+JSON.stringify(out.report));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run();
