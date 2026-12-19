// Public, read-only projection of the separate Actions tracker.
// Never publish browser localStorage or rewrite original frozen records.
import fs from "node:fs/promises";
import {getRecords,STATE_FILE} from "./logic.mjs";
import {shadowCommitments} from "./official-shadow-commitments.mjs";
import {scorePlausibility,positiveValueCandidate} from "../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs";
export const firstNumeric=(...values)=>{
  for(const v of values) if(typeof v==="number"&&Number.isFinite(v))return v;
  return null;
};
export function summarizePick(p){
  if(!p||typeof p!=="object")return null;
  return {
    key:String(p.key??""),market:String(p.market??""),pick:String(p.pick??""),
    probability:firstNumeric(p.probability),odds:firstNumeric(p.odds),
    marketProbability:firstNumeric(p.marketProbability),
    expectedValue:firstNumeric(p.expectedValue),edge:firstNumeric(p.edge),
    grade:String(p.grade??"PASS"),score:firstNumeric(p.recommendationScore),
    resultStatus:String(p.resultStatus??"PENDING"),
    actualLabel:p.actualLabel==null?null:String(p.actualLabel),
    resultNote:p.resultNote==null?null:String(p.resultNote)
  };
}
export function summarizeRecord(r){
 const pre=r.footballPre&&typeof r.footballPre==="object"?r.footballPre:null;
 const court=r.courtPre&&typeof r.courtPre==="object"?r.courtPre:null;
 const result=r.result&&typeof r.result==="object"?r.result:null;
 const picks=(Array.isArray(r.picks)?r.picks:[]).map(summarizePick).filter(Boolean);
 const markets=(Array.isArray(r.marketResults)?r.marketResults:[]).map(summarizePick).filter(Boolean);
 const startMs=firstNumeric(r.startMs);
 const capturedAt=firstNumeric(r.capturedAt);
 const warnings=[];
 if(r.verificationStatus==="VERIFIED" && result && !scorePlausibility(r.sport,result.homeScore,result.awayScore).ok)
   warnings.push("기존 종료 검증 점수가 종목 규칙에 맞지 않음 — 원본 재검토 필요");
 if(picks.some(p=>["VALUE","STRONG VALUE"].includes(p.grade)&&!positiveValueCandidate(p)))
   warnings.push("과거 잠금 VALUE의 EV/배당/확률 불일치 — 신규 후보는 차단, 원본 보존");

 if(startMs!==null&&capturedAt!==null&&capturedAt>=startMs)warnings.push("킥오프 이후 캡처 — PRE 유효성 점검");
 if(pre){
   const h=firstNumeric(pre.homeRecentSample),a=firstNumeric(pre.awayRecentSample);
   if(h!==null&&a!==null&&(h<5||a<5))warnings.push("경기 전 최근 Form 부족 ("+h+"/"+a+")");
 }
 const best=picks[0]??null;
 if(String(r.sport)==="축구"&&best&&["VALUE","STRONG VALUE","약추천","실전 추천"].includes(best.grade)&&best.expectedValue!==null&&best.expectedValue<=0){
    warnings.push("축구 추천 등급 대비 EV 비양수");
 }
 return {
   id:String(r.id??""),sport:String(r.sport??""),league:String(r.league??""),
   home:String(r.home??""),away:String(r.away??""),
   startMs,capturedAt,
   decision:String(r.decision??"PASS"),
   status:r.verificationStatus==="VERIFIED" && result &&
      !scorePlausibility(r.sport,result.homeScore,result.awayScore).ok
        ? "REVIEW_REQUIRED" : String(r.verificationStatus??"PENDING"),
   verifiedAt:firstNumeric(r.verifiedAt),
   verifyWaitReason:r.verificationStatus==="PENDING" && r.verifyWaitReason ? String(r.verifyWaitReason).slice(0,64) : null,
   verifyLastCheckedAt:firstNumeric(r.verifyLastCheckedAt),
   result:result?{homeScore:firstNumeric(result.homeScore),awayScore:firstNumeric(result.awayScore),source:String(result.source??result.sourceLabel??"")} :null,
   pre:pre?{
     expectedHome:firstNumeric(pre.expectedHome),expectedAway:firstNumeric(pre.expectedAway),
     homeRecentSample:firstNumeric(pre.homeRecentSample),awayRecentSample:firstNumeric(pre.awayRecentSample),
     homeVenueSample:firstNumeric(pre.homeVenueSample),awayVenueSample:firstNumeric(pre.awayVenueSample),
     ...(pre.independentFormEvidence?{independentForm:{home:pre.independentFormEvidence.home?.source??null,away:pre.independentFormEvidence.away?.source??null}}:{})
   }:null,
   // Court PRE is a first-capture snapshot, never a value recomputed after results.
   courtPre:court?{
     expectedHome:firstNumeric(court.expectedHome),expectedAway:firstNumeric(court.expectedAway),
     homeRecentSample:firstNumeric(court.homeRecentSample),awayRecentSample:firstNumeric(court.awayRecentSample),
     homeVenueSample:firstNumeric(court.homeVenueSample),awayVenueSample:firstNumeric(court.awayVenueSample)
   }:null,
   lineup:r.footballLineup?{
     stage:String(r.footballLineup.stage??""),capturedAt:firstNumeric(r.footballLineup.capturedAt)
   }:null,
   top1:best,markets,warnings
 };
}
// Separate official selected TOP1 from all stored market directions (including
// PASS). Only genuine PRE and verified grades contribute to the denominator.
export function verifiedMarketCounts(records){
 const eligible=records.filter(r=>r.status==="VERIFIED"&&Number.isFinite(r.startMs)&&Number.isFinite(r.capturedAt)&&r.capturedAt<r.startMs&&r.result&&scorePlausibility(r.sport,r.result.homeScore,r.result.awayScore).ok);
 let marketHit=0,marketMiss=0,marketVoid=0,marketPending=0;
 for(const r of eligible){
  const unique=new Map();
  for(const p of (r.markets?.length?r.markets:r.top1?[r.top1]:[])){
   if(!p.key)continue;
   const old=unique.get(p.key);
   unique.set(p.key,old&&old!==p.resultStatus?"PENDING":p.resultStatus);
  }
  for(const status of unique.values()){
   if(status==="HIT")marketHit++;
   else if(status==="MISS")marketMiss++;
   else if(status==="VOID")marketVoid++;
   else marketPending++;
  }
 }
 const n=marketHit+marketMiss;
 return {marketHit,marketMiss,marketVoid,marketPending,marketAccuracy:n?Math.round(10000*marketHit/n)/100:null};
}
// Coverage and observed accuracy by PRE form quality. Cohorts differ; this
// is not a causal estimate of the new source's effect or a promotion signal.
export function soccerFormAudit(records){
 const rows=records.filter(r=>r.sport==="축구"&&Number.isFinite(r.startMs)&&Number.isFinite(r.capturedAt)&&r.capturedAt<r.startMs);
 const full=r=>Number(r.pre?.homeRecentSample)>=5&&Number(r.pre?.awayRecentSample)>=5;
 const independent=r=>r.pre?.independentForm?.home==="official-espn-form-v1"||r.pre?.independentForm?.away==="official-espn-form-v1";
 const summarize=group=>({pre:group.length,verified:group.filter(r=>r.status==="VERIFIED").length,...verifiedMarketCounts(group)});
 return {ready:summarize(rows.filter(full)),insufficient:summarize(rows.filter(r=>!full(r))),independent:summarize(rows.filter(independent))};
}
export function publishProjection(state){
 const raw=getRecords(state);
 const records=raw.map((source,index)=>{
   const item=summarizeRecord(source);
   // Never silently drop a frozen row just because one metadata field is broken.
   // Synthetic display IDs mark an error; they do NOT modify the frozen source.
   if(!item.id||item.startMs===null||item.capturedAt===null){
     if(!item.id)item.id="MISSING_ID_RAW_INDEX_"+index;
     item.status="REVIEW_REQUIRED";
     item.warnings.push("보관된 원본 PRE 식별/시각 데이터 누락 — 원본 수정 금지·수동 점검");
   }
   return item;
 }).sort((a,b)=>(b.startMs??0)-(a.startMs??0)||a.id.localeCompare(b.id));
 return {
  schema:"wisetoto-public-history-v1",
  publishedAt:new Date().toISOString(),
  lastRunAt:state?.meta?.lastRunAt??null,
  officialHandicapCommitments:shadowCommitments(state),
  source:"GitHub Actions 자동 LIVE TRACKER (수동 분석 기록과 별개)",
  policy:{nbaExcluded:true,reason:"USER_DIRECTED_NO_NBA_COLLECTION_2026_11_07",
    nonNbaFrozenPregamePreserved:true},
  counts:{
    ...verifiedMarketCounts(records),
    soccerForm:soccerFormAudit(records),
    total:records.length,pending:records.filter(r=>r.status==="PENDING").length,
    verified:records.filter(r=>r.status==="VERIFIED").length,
    review:records.filter(r=>r.status==="REVIEW_REQUIRED").length,
    void:records.filter(r=>r.status==="VOID").length,
    hit:records.filter(r=>r.status==="VERIFIED"&&r.top1?.resultStatus==="HIT").length,
    miss:records.filter(r=>r.status==="VERIFIED"&&r.top1?.resultStatus==="MISS").length,
    warnings:records.filter(r=>r.warnings.length).length,
    overdue:records.filter(r=>r.status==="PENDING" && r.startMs!==null && r.startMs<Date.now()-6*60*60_000).length
  },
  records
 };
}
if(process.argv[1]?.endsWith("/publish.mjs")){
  const state=JSON.parse(await fs.readFile(STATE_FILE,"utf8"));
  const result=publishProjection(state);
  await fs.writeFile("automation-state/public-history.json",JSON.stringify(result,null,2)+"\n","utf8");
  console.log("Public dashboard projection",result.counts);
}

