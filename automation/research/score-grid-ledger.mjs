// Append-only prospective research. Neither imports nor writes the official tracker.
import {createHash} from "node:crypto";
import {scoreGridCandidates,SCORE_RESEARCH_VERSION,compareScoreGridRows} from "./score-grid-candidates.mjs";
import {directLeague,same} from "./fixture-integrity.mjs";
import {parseEspnFinal} from "./espn-fast-final.mjs";
export const SCHEMA="wisetoto-score-grid-ledger-v1", DATA_BRANCH="research-data-scoregrid-v1", DATA_PATH="score-grid-ledger.json";
const M=60000,D=86400000,F=Number.isSafeInteger,txt=x=>typeof x==="string"&&x.trim().length>0,score=x=>Number.isInteger(x)&&x>=0&&x<=20;
const keys={threeWay:["승","무","패"],total:["언더","오버"]};
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
export const digest=x=>createHash("sha256").update(JSON.stringify(canonical(x))).digest("hex");
const seal=x=>({...x,digest:digest(x)}),sealed=x=>{if(!x||typeof x!=="object")return false;const {digest:d,...r}=x;return d===digest(r);};
const pick=(p,k)=>[...keys[k]].sort((a,b)=>p[b]-p[a])[0];
const cleanId=x=>typeof x==="string"&&/^[A-Za-z0-9._:-]{1,180}$/.test(x);
export function emptyLedger(createdAt){if(!F(createdAt)||createdAt<=0)throw Error("INVALID_CREATED_AT");return {schema:SCHEMA,version:SCORE_RESEARCH_VERSION,createdAt,locks:[],results:[],attempts:[]};}
function inputForm(form,g,now){
 if(!form||form.version!=="form-research-v1"||form.startMs!==g.startMs||!F(form.observedAt)||form.observedAt>now||form.observedAt<now-10*M||
  !cleanId(form.providerGameId)||form.providerLeague!==directLeague(g))return null;
 const out={};
 for(const position of ["home","away"]){
  const a=form[position]?.fixtures;if(!Array.isArray(a)||a.length<5||a.length>10||new Set(a.map(x=>x.id)).size!==a.length)return null;
  let last=Infinity;
  for(const x of a){
   const t=Date.parse(x.startTime);
   if(!cleanId(x.id)||x.id===form.providerGameId||!F(t)||t>=last||t>form.observedAt-120*M||t<form.observedAt-90*D||!["home","away"].includes(x.teamSide)||
    !txt(x.home)||!txt(x.away)||x[x.teamSide]!==g[position]||!score(x.homeScore)||!score(x.awayScore)||x.source!=="official-espn-form-v1")return null;
   last=t;
  }
  // All available confirmed 5–10 matches. Venue-specific component only with
  // >=3 observations; missing data is not represented as a zero.
  const stat=rows=>({n:rows.length,scored:rows.reduce((s,x)=>s+x[x.teamSide==="home"?"homeScore":"awayScore"],0),
   conceded:rows.reduce((s,x)=>s+x[x.teamSide==="home"?"awayScore":"homeScore"],0)});
  const all=stat(a),venue=stat(a.filter(x=>x.teamSide===position));
  out[position]={fixtures:structuredClone(a),all,venue,daysSinceLastKickoff:(g.startMs-Date.parse(a[0].startTime))/D,
   matchesLast14Days:a.filter(x=>Date.parse(x.startTime)>=form.observedAt-14*D).length};
 }
 // Declared model: fixed 1.35-goal, two-match smoothing prior; no missing form
 // is imputed. Home and away samples are combined symmetrically, with
 // venue blend only when both relevant venue sample sizes are >=3.
 const rate=(s,k)=>(s[k]+2*1.35)/(s.n+2);
 const h=out.home,a=out.away,venueUsed=h.venue.n>=3&&a.venue.n>=3;
 const aggregate=(x,y,k,l)=>(rate(x.all,k)+rate(y.all,l))/2;
 const v=(x,y,k,l)=>(rate(x.venue,k)+rate(y.venue,l))/2;
 const calc=(x,y,k,l)=>venueUsed?(aggregate(x,y,k,l)*2+v(x,y,k,l))/3:aggregate(x,y,k,l);
 return {form:{version:form.version,observedAt:form.observedAt,provider:"ESPN",providerLeague:form.providerLeague,providerGameId:form.providerGameId,...out},
  expectedHome:calc(h,a,"scored","conceded"),expectedAway:calc(a,h,"scored","conceded"),venueUsed,opponentStrength:null,playerAvailability:null};
}
export function marketSnapshot(m,round){
 if(!Number.isSafeInteger(round)||round<=0||!Number.isSafeInteger(m?.matchSeq)||m.matchSeq<=0||!m.status||
  m.status.live!=="N"||String(m.status.gameReject)!=="0"||String(m.status.buyReject)!=="0")return null;
 let kind,line,market;
 if(m.type==="moneyline"&&(m.line===null||m.line===0)){kind="threeWay";line=0;market="승무패";}
 else if(m.type==="handicap"&&m.homeBased===true&&Number.isInteger(m.line)&&m.line!==0&&Math.abs(m.line)<=5){kind="threeWay";line=m.line;market="H "+(line>0?"+":"")+line;}
 else if(m.type==="total"&&Number.isFinite(m.line)&&m.line>=.5&&m.line<=9.5&&Number.isInteger(m.line-.5)){kind="total";line=m.line;market="U/O "+line;}
 else return null;
 if(!Array.isArray(m.selections)||m.selections.length!==keys[kind].length)return null;
 const odds={},wanted=kind==="threeWay"?{win:"승",draw:"무",lose:"패"}:{win:"언더",lose:"오버"};
 for(const x of m.selections){
  const label=wanted[x.side];
  if(!label||x.label!==label||Object.hasOwn(odds,label)||!Number.isFinite(x.odds)||x.odds<=1||x.odds>1000)return null;
  if(m.type==="handicap"&&x.side==="win"&&x.line!==line)return null;
  if(m.type==="handicap"&&x.side==="lose"&&x.line!==-line)return null;
  if(m.type==="total"&&x.line!==line)return null;
  odds[label]=x.odds;
 }
 const inverse=Object.values(odds).reduce((s,x)=>s+1/x,0);
 return {marketId:kind+":"+line,sourceMarketId:round+":"+m.matchSeq,matchSeq:m.matchSeq,market,kind,line,odds,marketProb:Object.fromEntries(keys[kind].map(k=>[k,(1/odds[k])/inverse]))};
}
export function buildLock(game,form,feed,now){
 if(!game||game.sport!=="축구"||!txt(game.home)||!txt(game.away)||game.home===game.away||!txt(game.league)||!txt(game.key)||
 !F(game.startMs)||!F(game.gameDateMs)||game.gameDateMs!==game.startMs||Date.parse(game.gameDate)!==game.startMs||!F(now)||game.startMs-now<65*M||game.startMs-now>48*60*M||
 !F(feed?.receivedAt)||!F(feed?.serverAt)||feed.receivedAt>now||feed.serverAt>feed.receivedAt+30000||feed.receivedAt-feed.serverAt>5*M||now-feed.receivedAt>5*M||
 !Number.isSafeInteger(feed.round)||!Array.isArray(game.markets))return null;
 const model=inputForm(form,game,now);if(!model)return null;
 const ms=game.markets.map(m=>marketSnapshot(m,feed.round)).filter(Boolean);
 // No duplicate source sequence or semantic market (including inconsistent
 // quotes): reject the full input, not arbitrary first or last row.
 if(!ms.length||new Set(ms.map(x=>x.marketId)).size!==ms.length||new Set(ms.map(x=>x.sourceMarketId)).size!==ms.length)return null;
 // Even an invalid duplicate of an otherwise valid supported market is unsafe.
 const rawIds=game.markets.map(m=>m?.matchSeq).filter(Number.isSafeInteger);if(new Set(rawIds).size!==rawIds.length)return null;
 const markets=[];
 for(const m of ms){
  const candidates=scoreGridCandidates({expectedHome:model.expectedHome,expectedAway:model.expectedAway,kind:m.kind,line:m.line,market:m.marketProb});if(!candidates)return null;
  markets.push({...m,candidates,picks:Object.fromEntries(Object.entries(candidates).map(([k,p])=>[k,pick(p,m.kind)]))});
 }
 markets.sort((a,b)=>a.marketId.localeCompare(b.marketId));
 return seal({version:SCORE_RESEARCH_VERSION,featureVersion:"form-rate-smooth-venue-v1",fixtureId:"ESPN:"+form.providerLeague+":"+form.providerGameId,
  sourceFixtureId:game.key,sport:game.sport,league:game.league,home:game.home,away:game.away,startMs:game.startMs,
  lockedAt:now,sourceCapturedAt:feed.receivedAt,sourceServerAt:feed.serverAt,sourceRound:feed.round,source:"BETMAN_VERCEL_FRESH_ENVELOPE",...model,markets});
}
export function assertLedger(ledger){
 if(ledger?.schema!==SCHEMA||ledger.version!==SCORE_RESEARCH_VERSION||!F(ledger.createdAt)||!["locks","results","attempts"].every(k=>Array.isArray(ledger[k])))throw Error("RESEARCH_LEDGER_SCHEMA");
 const ids=new Set(),sources=new Set(),quotes=new Set(),by=new Map();
 for(const l of ledger.locks){
  if(!sealed(l)||l.version!==SCORE_RESEARCH_VERSION||l.sport!=="축구"||!txt(l.fixtureId)||!txt(l.sourceFixtureId)||ids.has(l.fixtureId)||sources.has(l.sourceFixtureId)||
   !F(l.lockedAt)||l.lockedAt<ledger.createdAt||l.startMs-l.lockedAt<65*M||l.sourceCapturedAt>l.lockedAt||l.lockedAt-l.sourceCapturedAt>5*M||
   l.form?.observedAt>l.lockedAt||!Array.isArray(l.markets)||!l.markets.length||new Set(l.markets.map(m=>m.marketId)).size!==l.markets.length)throw Error("RESEARCH_LOCK_INVALID_OR_DUPLICATE");
  for(const m of l.markets){
   if(quotes.has(m.sourceMarketId)||!keys[m.kind]||!m.candidates||Object.keys(m.candidates).length!==4||
    !["poisson","dixonColes","dcMarket","market"].every(k=>m.picks?.[k]===pick(m.candidates[k],m.kind)))throw Error("RESEARCH_QUOTE_CONFLICT");
   const c=scoreGridCandidates({expectedHome:l.expectedHome,expectedAway:l.expectedAway,kind:m.kind,line:m.line,market:m.marketProb});
   if(!c||digest(c)!==digest(m.candidates))throw Error("RESEARCH_PROBABILITY_MISMATCH");quotes.add(m.sourceMarketId);
  }
  ids.add(l.fixtureId);sources.add(l.sourceFixtureId);by.set(l.fixtureId,l);
 }
 const settled=new Set();
 for(const r of ledger.results){
  const l=by.get(r.fixtureId);
  if(!sealed(r)||!l||settled.has(r.fixtureId)||r.lockDigest!==l.digest||r.status!=="VERIFIED"||r.provider!=="ESPN"||r.providerGameId!==l.form.providerGameId||
   r.providerLeague!==l.form.providerLeague||r.startMs!==l.startMs||!F(r.verifiedAt)||r.verifiedAt<l.startMs+120*M||
   !score(r.homeScore)||!score(r.awayScore)||!txt(r.sourceUrl)||!txt(r.evidenceDigest))throw Error("RESEARCH_RESULT_INVALID_OR_DUPLICATE");
  settled.add(r.fixtureId);
 }
 const attemptIds=new Set();
 for(const a of ledger.attempts){if(!sealed(a)||!txt(a.id)||attemptIds.has(a.id)||!F(a.at)||a.at<ledger.createdAt||!Array.isArray(a.fixtures))throw Error("RESEARCH_ATTEMPT_INVALID");attemptIds.add(a.id);}
 return true;
}
export function assertAppendOnly(before,after){
 assertLedger(before);assertLedger(after);
 if(before.createdAt!==after.createdAt||before.schema!==after.schema||before.version!==after.version)throw Error("RESEARCH_CAMPAIGN_RESET");
 for(const k of ["locks","results","attempts"])if(before[k].length>after[k].length||before[k].some((x,i)=>digest(x)!==digest(after[k][i])))throw Error("RESEARCH_APPEND_ONLY");
 return true;
}
export function appendLock(ledger,lock){
 assertLedger(ledger);
 if(!sealed(lock))throw Error("RESEARCH_UNLOCKED_INPUT");
 const same=ledger.locks.find(l=>l.fixtureId===lock.fixtureId||l.sourceFixtureId===lock.sourceFixtureId);
 if(same)return {ledger,reason:same.digest===lock.digest?"DUPLICATE_NOOP":"ALREADY_LOCKED_CONFLICT_HELD"};
 const next={...ledger,locks:[...ledger.locks,lock]};assertAppendOnly(ledger,next);return {ledger:next,reason:"LOCKED"};
}
export function independentlyGrade(lock,events,url,now){
 if(!F(now)||now<lock.startMs+120*M||!Array.isArray(events)||typeof url!=="string"||
 !url.startsWith("https://site.api.espn.com/apis/site/v2/sports/soccer/"+lock.form.providerLeague+"/scoreboard?"))return null;
 const sameId=events.filter(e=>String(e.id)===lock.form.providerGameId),l=lock.form.providerLeague;
 if(sameId.length!==1)return null;
 const e=sameId[0];
 if(Date.parse(e.date)!==lock.startMs||!["STATUS_FULL_TIME","STATUS_FINAL"].includes(e.statusName)||e.completed!==true||
 !Array.isArray(e.competitors)||e.competitors.length!==2||!["home","away"].every(s=>{const c=e.competitors.find(x=>x.homeAway===s);return c&&[c.name,c.shortName].some(n=>same(lock[s],n,l,c.teamId));}))return null;
 const p=parseEspnFinal({ok:true,league:l,events:[{...e,competitors:e.competitors.map(x=>({...x,name:lock[x.homeAway],shortName:lock[x.homeAway]}))}]},lock,{now,league:l});
 if(!p.ok||p.gameId!==lock.form.providerGameId||!score(p.result.homeScore)||!score(p.result.awayScore))return null;
 return seal({fixtureId:lock.fixtureId,lockDigest:lock.digest,status:"VERIFIED",provider:"ESPN",providerGameId:p.gameId,providerLeague:l,startMs:lock.startMs,
  homeScore:p.result.homeScore,awayScore:p.result.awayScore,verifiedAt:now,sourceUrl:url,evidenceDigest:digest(e),evidence:p.sourceEvidence});
}
export function appendResult(ledger,result){
 assertLedger(ledger);if(!sealed(result))throw Error("RESEARCH_UNVERIFIED_RESULT");
 const old=ledger.results.find(r=>r.fixtureId===result.fixtureId);
 if(old)return {ledger,reason:old.homeScore===result.homeScore&&old.awayScore===result.awayScore?"ALREADY_VERIFIED":"RESULT_CONFLICT_HELD"};
 const next={...ledger,results:[...ledger.results,result]};assertAppendOnly(ledger,next);return {ledger:next,reason:"VERIFIED"};
}
export function appendAttempt(ledger,attempt){
 if(ledger.attempts.some(a=>a.id===attempt.id))throw Error("RESEARCH_DUPLICATE_RUN");
 const next={...ledger,attempts:[...ledger.attempts,seal(attempt)]};assertAppendOnly(ledger,next);return next;
}
export function reportLedger(ledger,now,official=[]){
 assertLedger(ledger);
 const by=new Map(ledger.results.map(r=>[r.fixtureId,r])),rows=[];
 const attempts=new Map(),observed=new Map(),reasonCounts={};for(const a of ledger.attempts)for(const f of a.fixtures){
  observed.set(f.sourceFixtureId,f);reasonCounts[f.reason??"UNCLASSIFIED"]=(reasonCounts[f.reason??"UNCLASSIFIED"]??0)+1;
  if(Number.isInteger(f.homeCount)&&Number.isInteger(f.awayCount))attempts.set(f.sourceFixtureId,f);
 }
 const missed=[...observed.values()].filter(f=>Number.isSafeInteger(f.startMs)&&f.startMs-now<65*M&&!ledger.locks.some(l=>l.sourceFixtureId===f.sourceFixtureId)&&!["UNSUPPORTED_LEAGUE","DUPLICATE_OR_INVALID_FEED_KEY"].includes(f.reason));
 for(const l of ledger.locks){
  const r=by.get(l.fixtureId);if(!r)continue;
  for(const m of l.markets){
   const actual=m.kind==="threeWay"?(r.homeScore+m.line>r.awayScore?"승":r.homeScore+m.line===r.awayScore?"무":"패"):(r.homeScore+r.awayScore<m.line?"언더":"오버");
   // Official comparisons are READ ONLY and never influence a lock or the
   // market benchmark. Match unique frozen market ID + line + exact fixture.
   const matches=official.filter(o=>o.sport===l.sport&&o.league===l.league&&o.home===l.home&&o.away===l.away&&o.startMs===l.startMs&&o.capturedAt<=l.startMs-65*M);
   const om=matches.length===1?matches[0].markets.filter(q=>q.key==="seq:"+m.matchSeq&&q.market===m.market):[];
   rows.push({recordId:l.fixtureId,marketKey:m.marketId,kind:m.kind,line:m.line,market:m.market,actual,candidates:m.candidates,
    officialPick:m.picks.market,officialActualPick:om.length===1&&keys[m.kind].includes(om[0].pick)?om[0].pick:null,both10:l.form.home.all.n===10&&l.form.away.all.n===10,league:l.league});
  }
 }
 const measure=rs=>{
  const metrics=compareScoreGridRows(rs),actualDraws=rs.filter(r=>r.actual==="무").length;
  return {markets:rs.length,fixtures:new Set(rs.map(r=>r.recordId)).size,actualDraws,actualDrawRate:rs.length?actualDraws/rs.length:null,
   metrics:Object.fromEntries(Object.entries(metrics).map(([k,x])=>{const ps=rs.filter(r=>r.kind==="threeWay");return [k,{...x,meanDrawProbability:ps.length?ps.reduce((s,r)=>s+r.candidates[k]["무"],0)/ps.length:null}]})),
   officialMatched:rs.filter(r=>r.officialActualPick).length,officialPaired:compareScoreGridRows(rs.filter(r=>r.officialActualPick).map(r=>({...r,officialPick:r.officialActualPick})))};
 };
 const groups=Object.fromEntries([...new Set(rows.map(r=>r.market))].sort().map(k=>[k,measure(rows.filter(r=>r.market===k))]));
 const spanDays=ledger.locks.length?Math.floor((now-Math.min(...ledger.locks.map(l=>l.lockedAt)))/D):0;
 return {schema:SCHEMA,version:SCORE_RESEARCH_VERSION,lockedFixtures:ledger.locks.length,lockedMarkets:ledger.locks.reduce((s,l)=>s+l.markets.length,0),
  verifiedFixtures:ledger.results.length,pendingFixtures:ledger.locks.length-ledger.results.length,spanDays,requiredFixtures:80,requiredDays:28,
  coverage:{observableFixtures:observed.size,attemptedFixtures:attempts.size,observedWithoutLockAfterCutoff:missed.map(f=>({sourceFixtureId:f.sourceFixtureId,startMs:f.startMs,lastReason:f.reason})),reasonCounts,both5: [...attempts.values()].filter(f=>f.homeCount>=5&&f.awayCount>=5).length,both10:[...attempts.values()].filter(f=>f.homeCount>=10&&f.awayCount>=10).length},
  marketComparison:measure(rows),byMarket:groups,byForm:{both10:measure(rows.filter(r=>r.both10)),lessThan10:measure(rows.filter(r=>!r.both10))},
  researchOnly:true,officialChanged:false,autoPromote:false,sampleReady:ledger.results.length>=80&&spanDays>=28,manualReviewEligible:false};
}
