"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import "./dashboard.css";
import {loadPublicProjection} from "./public-data-client.mjs";
type Pick={key:string;market:string;pick:string;probability:number|null;odds:number|null;expectedValue:number|null;edge:number|null;grade:string;score:number|null;resultStatus:string;actualLabel:string|null;resultNote:string|null};
type Match={id:string;sport:string;league:string;home:string;away:string;startMs:number;capturedAt:number;status:string;verifiedAt:number|null;decision:string;result:{homeScore:number|null;awayScore:number|null;source:string}|null;pre:{expectedHome:number|null;expectedAway:number|null;homeRecentSample:number|null;awayRecentSample:number|null;homeVenueSample:number|null;awayVenueSample:number|null}|null;courtPre:{expectedHome:number|null;expectedAway:number|null;homeRecentSample:number|null;awayRecentSample:number|null;homeVenueSample:number|null;awayVenueSample:number|null}|null;lineup:{stage:string;capturedAt:number|null}|null;top1:Pick|null;markets:Pick[];warnings:string[];verifyWaitReason?:string|null;verifyLastCheckedAt?:number|null};
type OfficialPreHealth={version:number;verified:number;rawVerified:number;required:number;sampleReady:boolean;restartApproved:boolean;gateStatus:string;status:string;preflightDue:number|null;runnerDue:number|null;selected:number;saved:number;published:number;rejected:number;analysisCompleted:number;analysisFailed:number;deferred?:number;analysisCoveragePct?:number|null;publicationCoveragePct?:number|null};
type ScanHealth={schema:string;scannedAt:string;expectedIntervalMinutes:number;sourceOk:boolean;sourceError:string|null;feedSports:Record<string,number>;eligibleForPregame:number;awaitingPostmatch:number;feedOrigin:string;officialPre?:OfficialPreHealth};
type EvidencePick={side:string;label:string;odds:number;marketProbability:number;openProbability:number;shift:number;marketHold:number;asOf:number};
type EvidenceRow={id:string;sport:string;league:string;home:string;away:string;startMs:number;firstSeenAt:number;lastSeenAt:number;observations:number;stage:string;reason:string;top1:EvidencePick|null;calibration:{samples:number;qualified:boolean;probability?:number;conservativeEV?:number;sportSamples?:number;leagueSamples?:number;backtest?:{samples:number;marketBrier?:number;modelBrier?:number;improved?:boolean}}|null};
type PilotMetric={decisions:number;hits:number;misses:number;hitRate:number|null;unitProfit:number|null;unitROI:number|null;marketBrier:number|null;hitLower90:number|null};
type PilotReport={status:string;startedAt:number|null;endsAt:number|null;completedDays:number;durationDays:number;grade?:string;
 counts?:{listed:number;pregameCandidates:number;verified:number;pendingFinal:number;shadowDays:number};
 all?:PilotMetric;shadowTop1?:PilotMetric;bySport?:Record<string,PilotMetric>;
 walkForward?:{decisions:number;marketBrier:number|null;modelBrier:number|null;improved:boolean};
 weeks?:Array<{week:number;complete:boolean;observed:number;frozen:number;metrics:PilotMetric}>;
 proposals?:string[];shadowHistory?:Array<{date:string;id:string;sport:string;home:string;away:string;side:string;odds:number;result:string}>};
type CollectionFunnelCount={registered:number;pregameWindow:number;pregameOdds:number;finalVerified:number;verifiedWithOdds:number;verifiedWithLineup:number;lineupConfirmed:number;lineupPartial:number;lineupUnsupported:number;overduePending:number;resultOnly:number;captureWarnings:number};
type CollectionFunnel={status:string;startedAt?:number;endsAt?:number;counts?:CollectionFunnelCount;bySport?:Record<string,CollectionFunnelCount>};
type ResearchEvidence={generatedAt:string;counts:{future:number;observed:number;researchTop1:number;insufficient:number};records:EvidenceRow[];collectionPipeline?:CollectionFunnel;
 pilot?:PilotReport;pilotTop1?:{id:string;sport:string;league:string;home:string;away:string;startMs:number;side:string;label:string;odds:number;marketProbability:number;shift:number;observedAt:number;grade:string;note:string}|null};
type CollectedRow={earlyMarketQuote?:{asOf:number;lockedAt:number;leadMinutes:number;side:string|null};key:string;sport:string;league:string;home:string;away:string;startMs:number;firstSeenAt:number;pregameCapturedAt:number|null;firstOddsAt?:number|null;latestOddsAt?:number|null;seenCount:number;oddsCount:number;resultChecks?:number;resultErrors?:Array<{at:number;reasons:string[]}>;captureIssue?:string|null;verdict:string;final:{homeScore:number;awayScore:number}|null;checkReason:string|null;finalVerificationStatus?:string;lastResultCheckAt?:number|null;lineup?:{status:string;source?:string;capturedAt?:number;homeCount?:number;awayCount?:number;homeStarter?:string|null;awayStarter?:string|null;reason?:string;lastAttemptAt?:number;lastError?:string;attempts?:number}};
type EffectTotals={collected:number;pregameCaptured:number;pregameOdds:number;verified:number;
 verifiedWithPregame:number;verifiedWithPregameOdds:number;lineupConfirmed:number;nba5v5Confirmed:number};
type EffectScan={id:string;at:number;commit:string;sourceFresh:boolean;
 capture:{listed:number;inThirtyMinuteWindow:number;captured:number;missingIdentity:number;watchlistMissing:number;delayed:boolean};
 lineup:{attempted:number;confirmed:number;nbaAttempted:number;nba5v5Confirmed:number;
  nbaFocusedRechecks:number;nbaFocusedRecovered:number;reasons:Record<string,number>};
 final:{checked:number;providerConfirmed:number;newVerified:number;selectedBySport:Record<string,number>;
  confirmedBySource:Record<string,number>;waitReasons:Record<string,number>;espnFailureReasons?:Record<string,number>;
  naverUpstreamFailures:number;naverFailedRows?:number;deferred?:number;naverCircuitSkipped:number};
 changes:EffectTotals;totals:EffectTotals};
type OperationalEffect={schema:string;baseline:{at:number;origin:string;totals:EffectTotals};
 latest:EffectScan;delta:EffectTotals;regressions:string[];historySize:number;recentScans:EffectScan[];
 current:{activeNbaFixtures:number;activeNbaAttempted:number;nbaLineupReasons:Record<string,number>;
  verifiedSources:Record<string,number>;pendingReasons:Record<string,number>};
 note:string};
type DataQualityAudit={at:number;overdue24h:number;bySport:Record<string,number>;
 byLeague:Record<string,number>;byReason:Record<string,number>;byProvider:Record<string,number>;
 byConcurrentFailure?:Record<string,number>;
 espnKickoffOffsets?:Record<string,number>;
 espnKickoffSamples?:Array<{sport:string;league:string;home:string;away:string;
 fixtureStartMs:number;officialEspnStartMs:number;deltaMinutes:number;espnEventId:string;note:string}>;
 nbaPast:number;nbaPregame:Record<string,number>;nbaFuture:number;note:string};
type CollectedLedger={generatedAt:string;earlyMarketQuoteAudit?:{activeLocked:number;activeVerified:number;activeStrictMissingWithQuote:number};qualityAudit?:DataQualityAudit;operationalEffect?:OperationalEffect|null;resultAudit?:{future:number;awaitingLikelyFinish:number;dueNow:number;coolingDown:number;overdueSixHours:number;overdue24Hours:number;outsideRetryHorizon:number};source?:{lastFeedAt:number|null;ok:boolean;error:string|null;lastCaptureSummary?:{listed:number;window:number;new:number;noOdds:number;missingIdentity:number;missedWindow:number;watchlistMissing?:number;delayedScan?:boolean;sinceLastScanMs?:number|null}|null};counts:{collected:number;active?:number;archived?:number;verified:number;pending:number;pregameCaptured:number;verifiedWithPregame:number;resultOnly:number;missingFixtureId:number;lineupConfirmed?:number;lineupPartial?:number;lineupUnsupported?:number;verifiedWithLineup?:number};records:CollectedRow[]};
type History={scanHealth?:ScanHealth|null;schema:string;publishedAt:string;lastRunAt:number|null;source:string;counts:{total:number;pending:number;verified:number;review?:number;void:number;hit:number;miss:number;warnings:number;marketHit?:number;marketMiss?:number;marketAccuracy?:number|null;marketVoid?:number;marketPending?:number;soccerForm?:{ready:{pre:number;marketAccuracy:number|null};insufficient:{pre:number;marketAccuracy:number|null};independent:{pre:number;verified:number;marketAccuracy:number|null}};overdue?:number};records:Match[]};
function date(ms:number|null|undefined){return typeof ms==="number"&&Number.isFinite(ms)?new Date(ms).toLocaleString("ko-KR",{timeZone:"Asia/Seoul",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}):"—";}
function num(v:number|null|undefined,d=1){return typeof v==="number"&&Number.isFinite(v)?v.toFixed(d):"—";}
function stateText(r:Match){if(r.status==="VOID")return "취소 / 무효";if(r.status==="REVIEW_REQUIRED")return "검증 오류 · 재검토";if(r.status==="VERIFIED")return "결과 검증 완료";return Date.now()<r.startMs?"경기 전 PRE 잠금":Date.now()-r.startMs>6*60*60_000?"결과 확인 지연":"종료 결과 검증 대기";}
function collectedFinalText(r:CollectedRow,at:number){
 const status=r.finalVerificationStatus??(r.verdict==="VERIFIED"?"VERIFIED":at<r.startMs+150*60_000?"WAITING_FOR_END":!r.lastResultCheckAt?"FINAL_AUDIT_NOT_ATTEMPTED":"FINAL_RETRY_DUE");
 const labels:Record<string,string>={VERIFIED:"결과 검증 완료",WAITING_FOR_END:"종료 조회 가능 시점 전",FINAL_AUDIT_NOT_ATTEMPTED:"결과 조회 지연 · 최초 조회 대기",REGULATION_PROOF_PENDING:"정규시간 90분 결과 증거 대기",IDENTITY_REVIEW_REQUIRED:"독립 경기 ID 재검토",FINAL_RETRY_COOLDOWN:"독립 결과 미확정 · 재조회 간격 대기",FINAL_RETRY_DUE:"독립 결과 미확정 · 재조회 대상",OUTSIDE_RETRY_HORIZON:"자동 재조회 기간 초과",KICKOFF_UNCONFIRMED:"경기 시작 시각 미확정"};
 return labels[status]??"독립 결과 검증 대기";
}
function pickText(p:Pick|null){if(!p)return "PASS";if(p.resultStatus==="HIT")return "적중";if(p.resultStatus==="MISS")return "미적중";if(p.resultStatus==="VOID")return "무효";return "검증 대기";}
function statusClass(t:string){return t==="HIT"||t==="VERIFIED"?"good":t==="MISS"||t==="VOID"||t==="REVIEW_REQUIRED"?"bad":"neutral";}
export default function AutomationDashboard(){
 const [data,setData]=useState<History|null>(null);
 const [loading,setLoading]=useState(true);
 const [evidence,setEvidence]=useState<ResearchEvidence|null>(null);
 const [collection,setCollection]=useState<CollectedLedger|null>(null);
 const [collectionError,setCollectionError]=useState("");
 const [error,setError]=useState("");
 const [edgeNotice,setEdgeNotice]=useState("");
 const [filter,setFilter]=useState("all");
 const [sport,setSport]=useState("all");
 const [query,setQuery]=useState("");
 const [open,setOpen]=useState<string|null>(null);
 const [listPage,setListPage]=useState(0);
 const request=useRef<AbortController|null>(null);
 async function reload(){
  request.current?.abort();
  const current=new AbortController();request.current=current;
  setLoading(true);setError("");
  try{
   // Browser -> Vercel CDN rewrite -> public GitHub projection:
   // no Next.js function or mutation of the immutable PRE/TOP1 ledger.
   const [history,health]=await Promise.all([
    loadPublicProjection<History>("history",{signal:current.signal}),
    loadPublicProjection<ScanHealth>("health",{signal:current.signal}).catch(()=>null)
   ]);
   if(current.signal.aborted||request.current!==current)return;
   setListPage(0);
   setData({...history.data,scanHealth:health?.data??history.data.scanHealth??null});
   setEdgeNotice(history.transport==="legacy"
    ?"공개 데이터 CDN 연결 문제로 임시 서버 대체 경로를 사용하고 있습니다.":history.transport==="paged"?"전체 공개 이력 페이지 조회 및 무결성 검증 완료.":"");
  }catch(e){if(!current.signal.aborted&&request.current===current)setError(e instanceof Error?e.message:"데이터 연결 오류");}
  finally{if(!current.signal.aborted&&request.current===current)setLoading(false);}
 }
 useEffect(()=>{void reload();return ()=>request.current?.abort();},[]);
 useEffect(()=>{
  let alive=true;
  void loadPublicProjection<CollectedLedger>("collection")
   .then(v=>{if(alive){setCollection(v.data);setCollectionError("");}})
   .catch(e=>{if(alive)setCollectionError(e instanceof Error?e.message:"수집 데이터 조회 실패");});
  return ()=>{alive=false;};
 },[]);
 useEffect(()=>{
  let alive=true;
  void loadPublicProjection<ResearchEvidence>("research")
   .then(v=>{if(alive)setEvidence(v.data);})
   .catch(()=>{});
  return ()=>{alive=false;};
 },[]);
 const records=data?.records||[];
 const sports=useMemo(()=>Array.from(new Set(records.map(r=>r.sport))),[data]);
 const visible=useMemo(()=>records.filter(r=>(sport==="all"||r.sport===sport)&&
  (filter==="all"||(filter==="pending"&&r.status==="PENDING")||(filter==="verified"&&r.status==="VERIFIED")||(filter==="miss"&&r.top1?.resultStatus==="MISS")||(filter==="issues"&&(r.warnings?.length>0||r.status==="REVIEW_REQUIRED")))&&
  (r.home+" "+r.away+" "+r.league).toLowerCase().includes(query.toLowerCase())
 ),[data,sport,filter,query]);
 const listPageSize=100;
 const lastListPage=Math.max(0,Math.ceil(visible.length/listPageSize)-1);
 const shownPage=Math.min(listPage,lastListPage);
 const displayed=visible.slice(shownPage*listPageSize,(shownPage+1)*listPageSize);
 return <main className="auto-page"><div className="auto-background" aria-hidden="true"/><div className="auto-container">
  <nav className="auto-nav"><a className="auto-logo" href="/"><span>W</span> WISETOTO <small>ANALYZER</small></a><a href="/">← 실전 분석으로</a></nav>
  <header className="auto-header"><div className="auto-eyebrow"><i/> AUTOMATED MATCH INTELLIGENCE · V13.12.34</div>
    <div className="auto-heading"><div><h1>자동분석 결과</h1><p>경기 전 최초 예측을 고정하고, 종료 결과·TOP1·오차와 데이터 품질을 추적합니다.</p></div><button onClick={()=>void reload()} disabled={loading}>{loading?"조회 중…":"↻ 새로고침"}</button></div>
    <aside className="auto-explainer">이 화면은 <strong>GitHub Actions 자동 LIVE TRACKER</strong> 기록입니다. 브라우저에서 수동으로 분석한 기록과는 별도로 저장되며, 사후 검증으로 기존 λ·확률·TOP1을 변경하지 않습니다.</aside>
  </header>
  {error&&<div className="auto-error" role="alert">{error}{data?" · 마지막 정상 확인 이력을 표시합니다.":""} <button disabled={loading} onClick={()=>void reload()}>재시도</button></div>}
  {edgeNotice&&<div className="auto-error" role="status">{edgeNotice}</div>}
  {data&&<><div className="auto-meta"><span><i/> 마지막 자동실행 {date(data.lastRunAt)} KST</span><span>공개 이력 갱신 {new Date(data.publishedAt).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})}</span><a target="_blank" rel="noopener noreferrer" href="https://github.com/qor102-sketch/wisetoto-analyzer/actions/workflows/wisetoto-auto-analysis.yml">실행 로그 ↗</a></div>
   <section className="auto-scan-health" aria-label="최근 자동 경기검색 상태">
    {data.scanHealth?(()=>{
      const h=data.scanHealth;
      const last=Date.parse(h.scannedAt),gap=Date.now()-last;
      const stale=!Number.isFinite(last)||gap>25*60_000;
      return <div className={"scan-health-box "+(!h.sourceOk||stale?"scan-alert":"scan-success")}>
        <div className="scan-head"><strong>{stale?"⚠ 자동 경기검색 지연":h.sourceOk?"✓ 자동 경기검색 정상":"⚠ 경기목록 수집 실패"}</strong><span>마지막 검색 {Number.isFinite(last)?date(last)+" KST":"미확인"}</span></div>
        <div className="scan-metrics"><span>축구 {h.feedSports?.["축구"]??0}</span><span>야구 {h.feedSports?.["야구"]??0}</span><span>경기 전 분석 대상 {h.eligibleForPregame??0}</span><span>신규 자동 분석: 축구·야구 전용 (과거 공식 기록 보존)</span></div>
        {h.officialPre?(()=>{const p=h.officialPre;const states:Record<string,string>={RESTART_APPROVAL_REQUIRED:"공식 PRE 재개 승인 대기",INSUFFICIENT_VERIFIED_SAMPLE:"검증 표본 부족",LEDGER_UNAVAILABLE:"검증 장부 복원 실패",TRACKER_RESTORE_UNCONFIRMED:"기존 공식 PRE 원본 복원 미확인",PREFLIGHT_UNAVAILABLE:"분석 대상 확인 불가",SOURCE_UNAVAILABLE:"경기목록 수집 실패",READY_TO_RUN:"공식 PRE 실행 대기",PIPELINE_SKIPPED:"분석 단계 건너뜀",PRE_EXECUTION_FAILED:"공식 PRE 실행 실패",BRIDGE_VERSION_UNCONFIRMED:"운영 분석 연결 버전 미확인",PRE_INCOMPLETE:"공식 PRE 일부 또는 전체 저장 실패",PUBLICATION_NOT_CONFIRMED:"공식 PRE 공개 반영 미확인",NO_DUE_GAMES:"공식 PRE 대상 없음",NO_LONGER_DUE:"실행 시 분석 대상 없음",PRE_SAVED:"공식 PRE 저장 및 공개 확인",PRE_PARTIAL_DEFERRED:"선택 경기 저장 완료 · 나머지 분석 대기"};return <><p><strong>공식 PRE · {states[p.status]??"상태 미확인"}</strong> · 독립 검증 표본 {p.verified}/{p.required} · 재개 승인 {p.restartApproved?"승인됨":"미승인"}</p><div className="scan-metrics"><span>실행 선택 {p.selected}경기</span><span>경기 전 잠금 {p.saved}경기</span><span>공개 반영 {p.published}경기</span>{p.analysisCoveragePct!=null&&<span>실행 대상 대비 저장률 {p.analysisCoveragePct.toFixed(1)}%</span>}{p.publicationCoveragePct!=null&&<span>실행 대상 대비 공개율 {p.publicationCoveragePct.toFixed(1)}%</span>}{p.deferred!==undefined&&<span>다음 스캔 대기 {p.deferred}경기</span>}{p.rejected>0&&<span>유효 PRE 차단 {p.rejected}건</span>}</div></>})():<p>공식 PRE 실행·저장 상태는 별도 확인 필요 (검색 정상만으로 저장을 보장하지 않음)</p>}
        {!h.sourceOk&&<p>Betman 조회 실패. 신규 PRE 저장이 중단될 수 있습니다. <a target="_blank" rel="noopener noreferrer" href="https://github.com/qor102-sketch/wisetoto-analyzer/actions/workflows/wisetoto-auto-analysis.yml">오류 로그 확인 ↗</a></p>}
        {stale&&<p>최근 25분 이상 정상적인 검색 기록이 없습니다. GitHub Actions 예약 실행 상태를 확인하세요.</p>}
      </div>;
    })():<div className="scan-health-box scan-alert">검색 상태 초기화 대기 — 자동 실행 기록을 확인하세요.</div>}
   </section>
   <section className="auto-stats" aria-label="자동분석 요약">{[
    ["고정 PRE",data.counts.total,"최초 경기 전 예측"],["종료 검증",data.counts.verified,"점수 유효성 통과"],["검증 재검토",data.counts.review??0,"종목 규칙과 결과 불일치"],["TOP1 적중",data.counts.hit,"검증된 픽"],["TOP1 미적중",data.counts.miss,"원인 분석 대상"],["결과 확인 지연",data.counts.overdue??records.filter(r=>r.status==="PENDING"&&r.startMs<Date.now()-6*60*60_000).length,"시작 6시간 후에도 결과 미확인"],["검토 신호",data.counts.warnings,"수집 품질 확인"]
   ].map(([title,value,desc])=><div key={String(title)} className="auto-stat"><span>{title}</span><strong>{value}</strong><small>{desc}</small></div>)}</section>
   {data.counts.marketHit!==undefined&&<div className="auto-explainer"><strong>전체 시장 방향 적중률 (PASS 포함, TOP1과 별도)</strong> · {data.counts.marketAccuracy==null?"집계 대기":data.counts.marketAccuracy.toFixed(2)+"%"} · 적중 {data.counts.marketHit} / 미적중 {data.counts.marketMiss??0} · 무효 {data.counts.marketVoid??0} · 정산 미확인 {data.counts.marketPending??0}</div>}
   {data.counts.soccerForm&&<div className="auto-explainer"><strong>축구 PRE Form 품질 검증</strong> · 양 팀 5경기 이상 {data.counts.soccerForm.ready.pre}경기 (전체 시장 {data.counts.soccerForm.ready.marketAccuracy==null?"정산 대기":data.counts.soccerForm.ready.marketAccuracy.toFixed(1)+"%"}) · 부족 {data.counts.soccerForm.insufficient.pre}경기 (전체 시장 {data.counts.soccerForm.insufficient.marketAccuracy==null?"정산 대기":data.counts.soccerForm.insufficient.marketAccuracy.toFixed(1)+"%"}) · 독립 Form 사용 {data.counts.soccerForm.independent.pre}경기 / 종료 {data.counts.soccerForm.independent.verified}경기 · 표본 차이가 있어 인과적 성능 개선으로 해석하지 않음</div>}
   <section className="auto-results" aria-label="경기 시작 30분 전 수집 및 종료 결과" style={{marginBottom:20}}>
    <div className="auto-section-title"><div><h2>30분 전 경기 수집 → 최종 결과 장부</h2>
      <p>예측과 별도 저장 · 경기 전 관측만 기록 · 공식 최종 결과 확인 전에는 PENDING 유지</p>
    </div><strong>{collection?collection.counts.collected+"경기 수집":"수집 시작 대기"}</strong></div>
    {collection?<><div className="auto-explainer">등록된 경기 {collection.counts.collected} (최근 장부 {collection.counts.active??collection.counts.collected} · 장기 보관 {collection.counts.archived??0}) · 30분 전 자료 수집 {collection.counts.pregameCaptured??0} · 종료 검증 {collection.counts.verified} · 사전 수집+종료 검증 표본 {collection.counts.verifiedWithPregame??0}/40 · 검증 대기 {collection.counts.pending} · 사전 수집 누락(결과만) {collection.counts.resultOnly??0} · 외부 경기 ID 부족 {collection.counts.missingFixtureId} · <strong>시작 전 확정 라인업 {collection.counts.lineupConfirmed??0}건</strong> · 부분 라인업 {collection.counts.lineupPartial??0}건 · 제공처 미지원 {collection.counts.lineupUnsupported??0}건 · 라인업+종료 검증 동시 완료 {collection.counts.verifiedWithLineup??0}건</div>
      {collection.earlyMarketQuoteAudit&&<div className="auto-explainer"><strong>판매 종료 전 시장 확률 잠금 (활성 장부)</strong> · 사전 잠금 {collection.earlyMarketQuoteAudit.activeLocked}경기 · 결과 확인 {collection.earlyMarketQuoteAudit.activeVerified}경기 · 30분 창은 놓쳤지만 사전 시장 잠금 보존 {collection.earlyMarketQuoteAudit.activeStrictMissingWithQuote}경기. 공식 PRE/TOP1 및 30분 검증 표본에는 포함하지 않습니다.</div>}
      {collection.operationalEffect?<div className="scan-health-box" style={{marginBottom:14}}>
        <div className="scan-head"><strong>실측 운영 효과 · 실제 GitHub 수집·검증 장부</strong>
          <span>첫 계측 전 장부 {date(collection.operationalEffect.baseline.at)} KST → 마지막 계측 {date(collection.operationalEffect.latest.at)} KST · 실행 {collection.operationalEffect.latest.id}</span></div>
        <div className="auto-explainer">
          실행 코드 {collection.operationalEffect.latest.commit.slice(0,12)} · 최신 스캔 {collection.operationalEffect.latest.sourceFresh?"Betman 정상":"Betman 미확인 / 재시도"} ·
          {Date.now()-collection.operationalEffect.latest.at>30*60000?<strong> 기록 갱신 30분 초과 · 자동 실행 확인 필요</strong>:" 측정 장부 정상 갱신 구간"}
        </div>
        <div className="scan-metrics">
          <span>경기 등록 {collection.operationalEffect.latest.totals.collected} (증가 {collection.operationalEffect.delta.collected>=0?"+":""}{collection.operationalEffect.delta.collected})</span>
          <span>진짜 시작 전 배당 {collection.operationalEffect.latest.totals.pregameOdds} (증가 {collection.operationalEffect.delta.pregameOdds>=0?"+":""}{collection.operationalEffect.delta.pregameOdds})</span>
          <span>최종 점수 검증 {collection.operationalEffect.latest.totals.verified} (증가 {collection.operationalEffect.delta.verified>=0?"+":""}{collection.operationalEffect.delta.verified})</span>
          <span>시작 전 배당+결과 {collection.operationalEffect.latest.totals.verifiedWithPregameOdds} (증가 {collection.operationalEffect.delta.verifiedWithPregameOdds>=0?"+":""}{collection.operationalEffect.delta.verifiedWithPregameOdds})</span>
          <span>실제 선발 확정 {collection.operationalEffect.latest.totals.lineupConfirmed} (증가 {collection.operationalEffect.delta.lineupConfirmed>=0?"+":""}{collection.operationalEffect.delta.lineupConfirmed})</span>

        </div>
        <div className="auto-explainer">
          <strong>최신 스캔 실측</strong> · 경기 전 선발 조회 {collection.operationalEffect.latest.lineup.attempted}경기 / 신규 선발 확정 {collection.operationalEffect.latest.lineup.confirmed}경기 ·
          종료 결과 조회 {collection.operationalEffect.latest.final.checked}건 / 제공처 최종 확인 {collection.operationalEffect.latest.final.providerConfirmed}건 / 장부 검증 증가 {collection.operationalEffect.latest.final.newVerified}건 ·
          네이버 실패 조회 주소 {collection.operationalEffect.latest.final.naverUpstreamFailures}개 / 영향받은 경기 {collection.operationalEffect.latest.final.naverFailedRows??0}건 / 실제 조회 없이 보류 {collection.operationalEffect.latest.final.deferred??0}건 / 동일 그룹 회로 차단 {collection.operationalEffect.latest.final.naverCircuitSkipped}건.
        </div>
        <div className="auto-explainer">
          <strong>최신 종료 조회 실패 분류</strong> ·
          {Object.entries(collection.operationalEffect.latest.final.waitReasons).slice(0,5).map(([k,v])=>k+" "+v+"건").join(" / ")||"실패 없음"}.
        </div>
        <div className="auto-explainer">
          <strong>최근 ESPN 조회별 실패 이유</strong> ·
          {Object.entries(collection.operationalEffect.latest.final.espnFailureReasons??{}).slice(0,8).map(([k,v])=>k+" "+v+"회").join(" / ")||"기록 없음"}.
          경기 한 건에 여러 날짜 조회가 포함될 수 있어 경기 수와 합산하지 않습니다.
        </div>
        <div className="auto-explainer">
          <strong>최근 자동 실행 이력 ({collection.operationalEffect.historySize}회 보존, 최근 5회 표시)</strong>:
          {collection.operationalEffect.recentScans.slice(-5).reverse().map(scan=><div key={scan.id}>
            {date(scan.at)} KST · {scan.sourceFresh?"수집 정상":"수집 장애"} ·
            경기 전 배당 증가 {scan.changes.pregameOdds} ·
            종료 결과 확정 증가 {scan.changes.verified} · 종료 조회 {scan.final.checked}건
          </div>)}
        </div>
        {collection.operationalEffect.regressions.length>0?<div className="auto-explainer">
          <strong>수집/검증 누적 건수 감소 감지: {collection.operationalEffect.regressions.join(", ")} · 원본 장부 감사 필요</strong>
        </div>:null}
        <div className="auto-explainer">측정 시작 전 장부를 기준으로 자동 비교합니다. 이전에 확인되지 않은 경기 전 자료를 소급 생성하지 않으며, 누적 증가만으로 PR의 인과적 성능 개선을 단정하지 않습니다. 점수는 독립 제공처의 정확한 FINAL 확인 이후에만 검증 완료로 집계합니다.</div>
      </div>:<div className="auto-explainer">운영 효과 계측 초기화 대기 · 수집 장부의 다음 정상 자동 실행부터 실제 경기별 증가분과 실패 원인을 기록합니다. 이전 자료를 소급 추정하지 않습니다.</div>}
      {collection.qualityAudit&&<div className="scan-health-box" style={{marginBottom:14}}>
        <div className="scan-head"><strong>데이터 품질 감사 · 경기 시작 후 24시간 이상 미확정</strong>
          <span>{collection.qualityAudit.overdue24h}경기 · 마지막 집계 {date(collection.qualityAudit.at)} KST</span></div>
        <div className="auto-explainer">
          <strong>독립 ESPN 지원 {collection.qualityAudit.byProvider.ESPN_SUPPORTED??0}건 / J.LEAGUE 공식 J2 지원 {collection.qualityAudit.byProvider.JLEAGUE_OFFICIAL_J2_SUPPORTED??0}건 / K리그 공식 결과 지원 {collection.qualityAudit.byProvider.KLEAGUE_OFFICIAL_SOURCE_SUPPORTED??0}건 / KBO 공식 결과 지원 {collection.qualityAudit.byProvider.KBO_OFFICIAL_SOURCE_SUPPORTED??0}건 / 기타 독립 리그 제공처 미확보 {collection.qualityAudit.byProvider.NO_INDEPENDENT_LEAGUE_SOURCE??0}건</strong> ·
          NBA 제외 정책 적용 · 나머지 종목만 수집 및 검증.
        </div>
        <div className="auto-explainer">
          <strong>장기 미확정 원인 (최근 실제 조회 오류 분류)</strong> ·
          {Object.entries(collection.qualityAudit.byReason).map(([name,count])=>name+" "+count+"건").join(" / ")||"분류 대기"}
        </div>
        <div className="auto-explainer">
          <strong>중복 발생한 제공처 장애 (서로 중복 집계 가능)</strong> ·
          {Object.entries(collection.qualityAudit.byConcurrentFailure??{}).map(([name,count])=>name+" "+count+"경기").join(" / ")||"추가 분류 대기"}
        </div>
        <div className="auto-explainer">
          <strong>ESPN 실제 동일 팀 경기의 시작 시각 차이 (진단 전용)</strong> ·
          {Object.entries(collection.qualityAudit.espnKickoffOffsets??{}).map(([name,count])=>name+" "+count+"건").join(" / ")||"동일 팀의 공식 시각 대조 자료 미확보"}
        </div>
        {(collection.qualityAudit.espnKickoffSamples??[]).length>0&&<div className="auto-explainer">
          <strong>ESPN 시각 오차 경기별 근거 (최대 12건, 결과 검증 아님)</strong>
          {collection.qualityAudit.espnKickoffSamples?.map((r,i)=><div key={r.espnEventId+"-"+i}>
            {r.league} · {r.home} vs {r.away} · 원본 {date(r.fixtureStartMs)} KST /
            ESPN {date(r.officialEspnStartMs)} KST · 차이 {r.deltaMinutes}분 · ESPN ID {r.espnEventId}
          </div>)}
        </div>}
        <div className="auto-explainer">
          <strong>지연 리그 상위</strong> ·
          {Object.entries(collection.qualityAudit.byLeague).map(([name,count])=>name+" "+count+"건").join(" / ")||"없음"}
        </div>

        <div className="auto-explainer">미검증 경기는 경과 시간만으로 종료 확정하지 않아. 동일 제공처 장애의 반복 조회를 제한하더라도 ESPN의 실제 종료 증거와 검증되지 않은 경기 종료 결과를 대신 만들어내지 않아.</div>
      </div>}
      {collection.resultAudit&&<div className="auto-explainer">미검증 대기열 (활성 장부 기준) · 미래 경기 {collection.resultAudit.future}건 · 종목별 조회 가능 시점 전 {collection.resultAudit.awaitingLikelyFinish}건 · 종료 여부 확인 대상 {collection.resultAudit.dueNow}건 · 재조회 간격 대기 {collection.resultAudit.coolingDown}건 · 시작 후 6시간 이상 미확정 {collection.resultAudit.overdueSixHours}건 (24시간 이상 {collection.resultAudit.overdue24Hours}건) · 42일 재조회 범위 초과 {collection.resultAudit.outsideRetryHorizon}건. <strong>시각 기준 대상 분류는 실제 경기 종료 확인이 아니며, 독립 제공처의 FINAL 증거로만 VERIFIED 처리합니다.</strong></div>}
      {collection.source&&<div className="auto-explainer">
        Betman 최신 상태: {collection.source.ok?"정상":"수집 오류 · 이전 장부 유지"} · 마지막 정상 목록 조회 {date(collection.source.lastFeedAt)} KST
        {!collection.source.ok&&<strong> · 오류: {collection.source.error||"원인 확인 필요"}</strong>}
        {collection.source.lastCaptureSummary&&<span> · 직전 정상 스캔 {collection.source.lastCaptureSummary.listed}경기 중 30분 창 {collection.source.lastCaptureSummary.window}건 · 신규 사전 수집 {collection.source.lastCaptureSummary.new}건 · 배당 없음 {collection.source.lastCaptureSummary.noOdds}건 · 식별 불가 {collection.source.lastCaptureSummary.missingIdentity}건 · 창 경과 경기 {collection.source.lastCaptureSummary.missedWindow}건 · 목록에서 사라진 관찰 경기 {collection.source.lastCaptureSummary.watchlistMissing??0}건 · 스캔 지연 {collection.source.lastCaptureSummary.delayedScan?"확인 필요":"없음"}</span>}
      </div>}
      <div className="auto-game-list">{collection.records.slice(0,20).map(r=><article className="auto-game" key={r.key} style={{padding:12}}>
        <div className="auto-game-identity"><span className="auto-game-meta">{r.sport} · {r.league} · {date(r.startMs)} KST · 관측 {r.seenCount}회 · 배당 항목 {r.oddsCount}개 · 최초 배당 {date(r.firstOddsAt)} KST · 최신 배당 {date(r.latestOddsAt)} KST</span>
          <strong>{r.home} <em>vs</em> {r.away}</strong><small>{r.verdict==="VERIFIED"?"결과 확인 "+r.final?.homeScore+" : "+r.final?.awayScore:(r.pregameCapturedAt===null?"경기 목록 등록":"30분 전 수집 완료")+" · "+collectedFinalText(r,Date.parse(collection.generatedAt))+(r.checkReason&&r.checkReason!=="WAITING_FOR_END"?" · "+r.checkReason:"")+" · 마지막 결과 조회 "+date(r.lastResultCheckAt)}</small>
          {r.earlyMarketQuote&&<small>판매 종료 전 최초 시장 잠금: {date(r.earlyMarketQuote.asOf)} KST · 시작 전 {Math.round(r.earlyMarketQuote.leadMinutes)}분 · {r.earlyMarketQuote.side==="win"?"홈승":r.earlyMarketQuote.side==="draw"?"무승부":r.earlyMarketQuote.side==="lose"?"원정승":"공동 최대 확률"} · 공식 PRE 아님</small>}
          {r.lineup?<small>경기 전 라인업: {r.lineup.status==="CONFIRMED"?"양팀 발표 명단 저장 완료":r.lineup.status==="PARTIAL"?"일부 명단만 사전 확인":r.lineup.status==="UNSUPPORTED"?"현재 확인 가능한 라인업 제공처 없음":"발표 대기 / 경기 식별 또는 조회 실패"} · 홈 {r.lineup.homeCount??0}명 / 원정 {r.lineup.awayCount??0}명 · 선수 명단 수집 {date(r.lineup.capturedAt)} KST · 조회 {r.lineup.attempts??0}회 · 선발투수 {r.lineup.homeStarter||"미확인"} / {r.lineup.awayStarter||"미확인"}{r.lineup.lastError?" · 최근 오류: "+r.lineup.lastError:""}</small>:<small>경기 전 라인업 미수집 · 명단 조회 여부 미확인</small>}
          {r.captureIssue?<small>수집 추적 경고 · {r.captureIssue}</small>:null}
          {r.resultErrors?.length?<small>결과 확인 오류 이력 · 총 조회 {r.resultChecks??0}회 · 최근 {r.resultErrors[r.resultErrors.length-1].reasons.join(" / ")}</small>:null}
        </div>
      </article>)}</div></>:<div className="auto-empty">{collectionError?"수집 API 상태: "+collectionError:"신규 30분 전 수집 기록은 기능 승인 및 첫 GitHub 스캔 후 표시됩니다. 기존 PRE를 소급 생성하지 않습니다."}</div>}
   </section>
   <section className="auto-results" aria-label="경기 전 배당 축적 연구" style={{marginBottom:20}}>
    <div className="auto-section-title"><div>
      <h2>경기 전 축적 자료 · 실험 TOP1 연구</h2>
      <p>공식 LIVE TRACKER TOP1과 완전히 별개입니다. 10분 검색 → 시점별 배당 기록 → 과거 확정 결과로 보정합니다.</p>
    </div><strong>{evidence?evidence.counts.future+"경기 수집":"첫 관측 데이터 대기"}</strong></div>
    <div className="auto-explainer">4주간 사전 잠금한 그림자 TOP1 성적과 미래 경기의 탐색 TOP1을 구분해 표시합니다. 소표본 분석은 검증된 실전 추천이 아니며, 공식 PRE·TOP1은 바꾸지 않습니다.</div>
    {evidence?.collectionPipeline&&<div className="scan-health-box" style={{marginBottom:14}}>
      <div className="scan-head"><strong>4주 경기 전체 수집 → 경기 전 자료 → 종료 결과</strong>
        <span>{evidence.collectionPipeline.status==="LEDGER_UNAVAILABLE"?"전체 수집 장부 대기":"실제 수집 장부에서 집계"}</span></div>
      {evidence.collectionPipeline.counts?<div className="scan-metrics">
        <span>경기 등록 {evidence.collectionPipeline.counts.registered}</span>
        <span>시작 30분 창 {evidence.collectionPipeline.counts.pregameWindow}</span>
        <span>진짜 사전 배당 {evidence.collectionPipeline.counts.pregameOdds}</span>
        <span>시작 전 라인업 {evidence.collectionPipeline.counts.lineupConfirmed}</span>
        <span>최종 결과 검증 {evidence.collectionPipeline.counts.finalVerified}</span>
        <span>배당+결과 {evidence.collectionPipeline.counts.verifiedWithOdds}</span>
        <span>배당+라인업+결과 {evidence.collectionPipeline.counts.verifiedWithLineup}</span>
        <span>종료 확인 지연 {evidence.collectionPipeline.counts.overduePending}</span>
      </div>:<p>장부가 확인되지 않아 실제 누적 수를 추정하지 않습니다.</p>}
      {evidence.collectionPipeline.bySport&&<div className="scan-metrics">
        {Object.entries(evidence.collectionPipeline.bySport).map(([name,c])=>
          <span key={name}>{name} · 등록 {c.registered} / 사전 배당 {c.pregameOdds} / 라인업 {c.lineupConfirmed} / 결과 {c.finalVerified}</span>)}
      </div>}
    </div>}
    {evidence?.pilot&&<div className="scan-health-box" style={{marginBottom:14}}>
      <div className="scan-head"><strong>28일 TOP1 연구 파일럿 · {evidence.pilot.status==="NOT_STARTED"?"실제 수집 시작 대기":evidence.pilot.status==="FOUR_WEEK_REVIEW_READY"?"4주 분석 보고서 생성":"데이터 검증 중"}</strong>
      <span>{evidence.pilot.startedAt?date(evidence.pilot.startedAt)+" 시작 · "+date(evidence.pilot.endsAt)+" 종료 기준":"첫 정상 실제 수집 이후 28일"}</span></div>
      <div className="scan-metrics"><span>진행 {evidence.pilot.completedDays??0}/28일</span>
        <span>경기 전 후보 {evidence.pilot.counts?.pregameCandidates??0}</span>
        <span>검증 완료 {evidence.pilot.counts?.verified??0}</span>
        <span>종료 확인 대기 {evidence.pilot.counts?.pendingFinal??0}</span>
        <span>하루 1건 사전 선정 그림자 TOP1 {evidence.pilot.shadowTop1?.decisions??0}건</span>
        <span>적중 {evidence.pilot.shadowTop1?.hits??0}건</span></div>
      {evidence.pilot.status==="FOUR_WEEK_REVIEW_READY"&&<>
        <p>연구 평가 등급: {evidence.pilot.grade==="PROMISING_RESEARCH"?"후속 그림자 검증 가능":"탐색적 결과 · 추가 검증 필요"}
        {" · "}그림자 TOP1 가상 ROI: {evidence.pilot.shadowTop1?.unitROI==null?"표본 부족":(evidence.pilot.shadowTop1.unitROI*100).toFixed(1)+"%"}
        {" · "}시간순 OOS: {evidence.pilot.walkForward?.decisions??0}건
        {" · "}시장확률 대비 Brier 개선: {evidence.pilot.walkForward?.improved?"관찰됨":"입증되지 않음"}</p>
        {evidence.pilot.proposals?.map((p,i)=><p key={i}>· {p}</p>)}
        <p>측정값은 실제 결과 확인 경기 기준입니다. 미확정·사후 발견 경기는 적중률에 포함하지 않습니다.</p>
      </>}
      {evidence.pilot.weeks&&<div className="scan-metrics">
        {evidence.pilot.weeks.map(w=><span key={w.week}>{w.week}주 {w.complete?"완료":"진행 중"} · 사전 후보 {w.frozen} · 검증 {w.metrics.decisions}</span>)}
      </div>}
    </div>}
    {evidence?.pilotTop1&&<div className="scan-health-box" style={{marginBottom:14}}>
      <div className="scan-head"><strong>4주 이후 미래 경기 연구 TOP1 · {evidence.pilotTop1.grade==="EXPLORATORY_TOP1"?"탐색적 후보":"연구 후보"}</strong>
        <span>사전 관측 {date(evidence.pilotTop1.observedAt)} KST</span></div>
      <p>{evidence.pilotTop1.sport} · {evidence.pilotTop1.league} · {evidence.pilotTop1.home} vs {evidence.pilotTop1.away}
        {" · "}시작 {date(evidence.pilotTop1.startMs)} KST
        {" · "}방향 {evidence.pilotTop1.label} · 배당 {evidence.pilotTop1.odds.toFixed(2)}
        {" · "}시장 환산확률 {(evidence.pilotTop1.marketProbability*100).toFixed(1)}%
        {" · "}배당 확률 이동 {(evidence.pilotTop1.shift*100).toFixed(1)}%p</p>
      <p>{evidence.pilotTop1.note}</p>
    </div>}
    {evidence&&<div className="auto-scan-health"><div className="scan-health-box scan-success">
      <div className="scan-metrics"><span>관찰 대상 {evidence.counts.future}</span><span>시장 변화 후보 {evidence.counts.observed}</span><span>검증 기준 통과 TOP1 {evidence.counts.researchTop1}</span><span>근거 부족·HOLD {evidence.counts.insufficient}</span></div>
    </div></div>}
    <div className="auto-game-list">{(evidence?.records||[]).slice(0,12).map(r=><article className="auto-game" key={r.id} style={{padding:14}}>
      <div className="auto-game-identity">
        <span className="auto-game-meta">{r.sport} · {r.league} · {date(r.startMs)} KST · 경기 전 관측 {r.observations}회</span>
        <strong>{r.home} <em>vs</em> {r.away}</strong>
        <small>{r.stage==="RESEARCH_TOP1"?"연구 TOP1 조건 충족":r.top1?"WATCH · 배당 이동 관찰":"HOLD · 자료 축적 중"} · {r.reason}</small>
        {r.top1&&<small>관찰 방향: {r.top1.label} · 배당 {r.top1.odds.toFixed(2)} · 시장 환산확률 {(100*r.top1.marketProbability).toFixed(1)}% · 최초 대비 {(100*r.top1.shift).toFixed(1)}%p · {date(r.top1.asOf)} KST</small>}
        {r.calibration&&<small>선행 종료 검증표본 {r.calibration.samples}건 · 종목 {r.calibration.sportSamples??0}건 / 리그 {r.calibration.leagueSamples??0}건 · 시간순 OOS {r.calibration.backtest?.samples??0}건 · {r.calibration.backtest?.improved?"시장확률 대비 Brier 개선":"성능 개선 미확인"} · 보수적 EV {typeof r.calibration.conservativeEV==="number"?(100*r.calibration.conservativeEV).toFixed(1)+"%":"미산정"} · {r.calibration.qualified?"연구 보정 기준 통과":"TOP1 보류"}</small>}
      </div>
    </article>)}
      {!evidence&&<div className="auto-empty">독립 연구 기록은 Production 승인 후 첫 경기 전 수집부터 생성됩니다. 기존 PASS에서 픽을 사후 생성하지 않습니다.</div>}
    </div>
   </section>
   <section className="auto-results"><div className="auto-section-title"><div><h2>경기별 추적 기록</h2><p>PRE 원본과 종료 후 검증 결과를 따로 표시</p></div><strong>{visible.length} / {records.length} 경기</strong></div>
    <div className="auto-filters"><div className="auto-tabs">{[["all","전체"],["pending","검증 대기"],["verified","검증 완료"],["miss","미적중"],["issues","수집 점검"]].map(([k,label])=><button key={k} onClick={()=>{setFilter(k);setListPage(0);}} aria-pressed={filter===k} className={filter===k?"active":""}>{label}</button>)}</div><div className="auto-fields"><select aria-label="종목" value={sport} onChange={e=>{setSport(e.target.value);setListPage(0);}}><option value="all">모든 종목</option>{sports.map(x=><option key={x} value={x}>{x}</option>)}</select><input aria-label="팀 검색" value={query} onChange={e=>{setQuery(e.target.value);setListPage(0);}} placeholder="팀명 · 리그 검색"/></div></div>
    {visible.length>listPageSize&&<div className="auto-filters" aria-label="경기 목록 페이지"><button disabled={shownPage===0} onClick={()=>setListPage(shownPage-1)}>이전</button><span>{shownPage*listPageSize+1}–{Math.min((shownPage+1)*listPageSize,visible.length)} / {visible.length} 경기</span><button disabled={shownPage===lastListPage} onClick={()=>setListPage(shownPage+1)}>다음</button></div>}
    <div className="auto-game-list">{visible.length===0?<div className="auto-empty">해당 조건의 자동분석 기록이 없습니다.</div>:displayed.map(r=>{
      const expanded=open===r.id,p=r.top1;
      return <article className="auto-game" key={r.id}>
       <button className="auto-game-button" onClick={()=>setOpen(expanded?null:r.id)} aria-expanded={expanded}>
        <div className="auto-game-identity"><span className="auto-game-meta">{r.sport} · {r.league} · {date(r.startMs)} KST</span><strong>{r.home} <em>vs</em> {r.away}</strong><small>PRE 잠금 {date(r.capturedAt)} · {r.decision}</small></div>
        <div className="auto-game-status"><span className={"auto-chip "+statusClass(r.status)}>{stateText(r)}</span><strong>{r.result?.homeScore!=null&&r.result?.awayScore!=null?r.result.homeScore+" : "+r.result.awayScore:"결과 대기"}</strong></div>
        <div className="auto-game-top"><small>TOP1 · {p?.grade||"PASS"}</small><strong>{p?p.market+" · "+p.pick:"선택된 픽 없음"}</strong><span>{p?num(p.probability)+"%":"—"} <b className={"auto-chip "+statusClass(p?.resultStatus||"")}>{pickText(p)}</b></span></div><span className="auto-expand">{expanded?"−":"+"}</span>
       </button>
       {expanded&&<div className="auto-detail"><div className="auto-detail-stats">
        <div><span>{r.sport==="축구"?"축구 PRE 예상득점 λ":r.sport==="농구"?"농구 PRE 예상점수":"경기 전 예상점수"}</span><strong>{r.sport==="축구"?(r.pre?num(r.pre.expectedHome,2)+" : "+num(r.pre.expectedAway,2):"축구 PRE 예상득점 미저장"):r.sport==="농구"?(r.courtPre&&r.courtPre.expectedHome!==null&&r.courtPre.expectedAway!==null?num(r.courtPre.expectedHome,1)+" : "+num(r.courtPre.expectedAway,1):"과거 PRE 예상점수 미저장"):"종목별 PRE 점수 별도 미저장"}</strong></div>
        <div><span>최근 Form 홈 / 원정</span><strong>{r.sport==="축구"&&r.pre?String(r.pre.homeRecentSample??"—")+" / "+String(r.pre.awayRecentSample??"—"):r.sport==="농구"&&r.courtPre?String(r.courtPre.homeRecentSample??"—")+" / "+String(r.courtPre.awayRecentSample??"—"):"해당 PRE 표본 미저장"}</strong></div>
        <div><span>{r.sport==="축구"?"선발 XI 검증":"선발 검증"}</span><strong>{r.lineup?.stage||"미확보"}</strong></div><div><span>결과 검증</span><strong>{stateText(r)}</strong></div>
       </div>{r.warnings?.length>0&&<div className="auto-warning"><b>점검 신호</b>{r.warnings.map((w,i)=><p key={i}>· {w}</p>)}</div>}
       {r.status==="PENDING"&&r.startMs<Date.now()-2*60*60_000&&<p className="auto-audit-footer">결과 검증 상태: ${r.verifyWaitReason||"결과 조회 진행/미확인"} · 마지막 결과 조회 ${date(r.verifyLastCheckedAt)} KST. 공식 최종점수가 확인될 때까지 결과를 임의로 확정하지 않습니다.</p>}
       {p&&<div className="auto-top-metrics"><span>TOP1 확률 <b>{num(p.probability)}%</b></span><span>배당 <b>{num(p.odds,2)}</b></span><span>EV <b>{num(p.expectedValue)}%</b></span><span>TOP1 점수 <b>{num(p.score)}</b></span><span>정산 <b>{pickText(p)}</b></span></div>}
       <h3>시장별 PRE 및 정산</h3><div className="auto-table-scroll"><table><thead><tr><th>시장</th><th>선택</th><th>확률</th><th>EV</th><th>등급</th><th>정산</th></tr></thead><tbody>{(r.markets?.length?r.markets:p?[p]:[]).map((m,i)=><tr key={m.key||i}><td>{m.market}</td><td>{m.pick}</td><td>{num(m.probability)}%</td><td>{num(m.expectedValue)}%</td><td>{m.grade}</td><td>{pickText(m)}</td></tr>)}{!r.markets?.length&&!p&&<tr><td colSpan={6}>저장된 시장 선택이 없습니다. PASS 경기입니다.</td></tr>}</tbody></table></div>
       <p className="auto-audit-footer">검증 시각: {date(r.verifiedAt)} · 결과 출처: {r.result?.source||"대기"} · 추적 ID: {r.id}</p>
       </div>}
      </article>;
    })}</div>
   </section><footer className="auto-footer"><div><strong>데이터 검증 → 원인 파악 → 안전한 코드 수정</strong><p>미적중만으로 모델 오류를 단정하지 않습니다. 확인된 데이터 수집 결함만 별도 PR로 수정하며 frozen PRE는 유지합니다.</p></div><a target="_blank" rel="noopener noreferrer" href="https://github.com/qor102-sketch/wisetoto-analyzer/issues">수정 검토 이슈 ↗</a></footer>
  </>}
  {!data&&!error&&<div className="auto-empty">{loading?"자동분석 기록 불러오는 중…":"자동분석 기록이 아직 없습니다."}</div>}
 </div></main>;
}

