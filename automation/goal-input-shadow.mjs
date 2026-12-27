// Separate private research lane. Never creates a historical PRE or rewrites an official pick.
import {createHash} from 'node:crypto';
import {gradeOfficialSoccerPick} from '../WisetotoAnalyzer-LiveFree/src/lib/official-soccer-settlement.mjs';
const V='goal-input-shadow-v1', F=Number.isFinite, C=(x,a,b)=>Math.max(a,Math.min(b,x)), avg=x=>x.length?x.reduce((a,b)=>a+b,0)/x.length:null;
const id=x=>typeof x==='string'&&/^\d+$/.test(x)&&Number(x)>0;
const goal=x=>Number.isSafeInteger(x)&&x>=0&&x<=30;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const mean=(rows,k)=>{let s=0,w=0;rows.slice(0,5).forEach((r,i)=>{const a=.78**i;s+=r[k]*a;w+=a;});return s/w;};
// Explicit league priors from original soccerLeagueProfile. Reproduction
// gate below rejects any mismatch with the frozen official expected score.
const priors={'eng.1':[1.52,.10],'esp.1':[1.40,.10],'ita.1':[1.41,.09],'ger.1':[1.55,.09],'fra.1':[1.46,.09],'kor.1':[1.33,.10],'kor.2':[1.33,.10],'jpn.1':[1.40,.09],'jpn.2':[1.40,.09],'usa.1':[1.55,.10]};
const profile=l=>priors[l]??[1.38,.08];
function rowsFor(entry,side){
 const team=entry.recentSummary?.[side],teamId=entry[side==='home'?'providerHomeId':'providerAwayId'];
 if(!id(teamId)||!Array.isArray(team?.fixtures)||team.fixtures.length<5||team.fixtures.length>10)return null;
 const rows=[],seen=new Set();
 for(const f of team.fixtures){
  const t=Date.parse(f.startTime),sideId=f.teamSide==='home'?f.providerHomeId:f.teamSide==='away'?f.providerAwayId:null;
  if(!id(f.id)||f.id===entry.providerGameId||seen.has(f.id)||!id(f.providerHomeId)||!id(f.providerAwayId)||f.providerHomeId===f.providerAwayId||sideId!==teamId||
     f.providerLeague!==entry.providerLeague||f.source!=='official-espn-form-v1'||!f.providerSourceUrl?.startsWith('https://site.api.espn.com/apis/site/v2/sports/soccer/'+entry.providerLeague+'/scoreboard?dates=')||!F(t)||t>entry.observedAt-7200000||!goal(f.homeScore)||!goal(f.awayScore))return null;
  seen.add(f.id);rows.push({id:f.id,t,venue:f.teamSide,scored:f.teamSide==='home'?f.homeScore:f.awayScore,conceded:f.teamSide==='home'?f.awayScore:f.homeScore,opponent:f.teamSide==='home'?f.providerAwayId:f.providerHomeId,source:f.providerSourceUrl});
 }
 return rows.sort((a,b)=>b.t-a.t);
}
function stats(rows,venue,prior,venueOnly=false){
 const v=rows.filter(r=>r.venue===venue),n=Math.min(5,v.length),w=n?C(n/3,.25,.75):0;
 if(venueOnly&&n<3)return null;
 const blend=k=>venueOnly?mean(v,k):mean(rows,k)*(1-w)+(n?mean(v,k)*w:0);
 const shrink=x=>C(x,.3,2.7)*(5/(5+(n?2.5:4)))+prior*(1-5/(5+(n?2.5:4)));
 return {scored:shrink(blend('scored')),allowed:shrink(blend('conceded')),n,all:rows.length};
}
function pair(h,a,prior,edge,strength,market,coverage){
 let home=C((h.scored+a.allowed)/2*strength+prior*(1-strength),.45,2.75)+edge;
 let away=C((a.scored+h.allowed)/2*strength+prior*(1-strength),.45,2.75);
 if(market){const diff=100*(market['승']-market['패']),margin=home-away;
  if(diff>=18&&margin<-.05||diff<=-18&&margin>.05){
   const w=C(.14+(1-coverage)*.16+C((Math.abs(diff)-18)/35,0,1)*.08,.14,.38),tot=Math.max(.4,home+away),delta=margin*(1-w)+C(diff/100*1.15,-.85,.85)*w;
   home=Math.max(.2,tot/2+delta/2);away=Math.max(.2,tot/2-delta/2);
  }
 }
 return [home,away];
}
function validMarket(m){return m&&['승','무','패'].every(k=>F(m[k])&&m[k]>0&&m[k]<1)&&Math.abs(m['승']+m['무']+m['패']-1)<1e-6;}
export function candidateInputs(entry,record,market,history=[]){
 if(!entry||!record||entry.version!=='official-espn-form-v1'||record.sport!=='축구'||entry.startMs!==record.startMs||entry.league!==record.league||entry.home!==record.home||entry.away!==record.away||!id(entry.providerGameId)||entry.providerHomeId===entry.providerAwayId||!F(entry.observedAt)||entry.observedAt>record.capturedAt||record.capturedAt>=record.startMs||!validMarket(market))return {reason:'IDENTITY_OR_TIME_OR_MARKET_MISSING'};
 const h=rowsFor(entry,'home'),a=rowsFor(entry,'away'),p=record.footballPre;
 if(!h||!a||!p||!F(p.expectedHome)||!F(p.expectedAway))return {reason:'PROVEN_FORM_MISSING'};
 for(const s of ['home','away']){
  const e=p.independentFormEvidence?.[s],rs=s==='home'?h:a;
  if(e?.source!==entry.version||e.observedAt!==entry.observedAt||e.providerGameId!==entry.providerGameId||!Array.isArray(e.eventIds)||e.eventIds.length!==rs.length||new Set(e.eventIds).size!==rs.length||rs.some(r=>!e.eventIds.includes(r.id)))return {reason:'ORIGINAL_FORM_LOCK_MISMATCH'};
 }
 const [prior,edge]=profile(entry.providerLeague),hs=stats(h,'home',prior),as=stats(a,'away',prior);
 const coverage=C((Math.min(hs.n,3)+Math.min(as.n,3))/6,0,1),strength=C(.35+.33+Math.min(6,hs.n+as.n)/6*.14,.35,.82);
 const reconstructed=pair(hs,as,prior,edge,strength,market,coverage);
 if(p.homeRecentSample!==5||p.awayRecentSample!==5||p.homeVenueSample!==hs.n||p.awayVenueSample!==as.n||Math.abs(reconstructed[0]-p.expectedHome)>.011||Math.abs(reconstructed[1]-p.expectedAway)>.011)return {reason:'BASELINE_REPRODUCTION_MISMATCH',formCounts:[h.length,a.length]};
 const variants={baseline:[p.expectedHome,p.expectedAway],noSecondShrink:pair(hs,as,prior,edge,1,market,coverage)};
 const hv=stats(h,'home',prior,true),av=stats(a,'away',prior,true);
 if(hv&&av)variants.venue=pair(hv,av,prior,edge,strength,market,coverage);
 // Train only from exact independent verified results already recorded before
 // observation. League sample never includes target, future or unverified data.
 const hist=history.filter(x=>x.id!==record.id&&x.league===record.league&&F(x.startMs)&&F(x.verifiedAt)&&x.startMs<x.verifiedAt&&x.verifiedAt<entry.observedAt&&goal(x.homeScore)&&goal(x.awayScore));
 const distinct=[...new Map(hist.map(r=>[r.id,r])).values()];
 if(distinct.length>=12){
  const lp=(avg(distinct.map(x=>x.homeScore))+avg(distinct.map(x=>x.awayScore)))/2,le=avg(distinct.map(x=>x.homeScore-x.awayScore));
  if(lp>=.5&&lp<=2.7)variants.league=pair(stats(h,'home',lp),stats(a,'away',lp),lp,C(le,-.3,.5),strength,market,coverage);
 }
 // Opponent adjustment requires separately verified, timestamped provider-
 // scoped opponent rating rows, not a guessed ID mapping. Held for now.
 return {reason:'READY',variants,formCounts:[h.length,a.length],venueCounts:[hs.n,as.n],trainingIds:distinct.map(x=>x.id),source:{provider:'ESPN',league:entry.providerLeague,id:entry.providerGameId,observedAt:entry.observedAt,homeId:entry.providerHomeId,awayId:entry.providerAwayId,home:h,away:a},opponentRating:entry.opponentRating??null,held:{opponent:entry.opponentRating?.status==='READY_DIAGNOSTIC'?'RATING_DIAGNOSTIC_ONLY_NOT_VALIDATED':'NO_PREOBSERVED_PROVIDER_RATING_SERIES',...(!hv||!av?{venue:'VENUE_SAMPLE_LT3'}:{}),...(!variants.league?{league:'LEAGUE_SAMPLE_LT12'}:{})}};
}
function probs(lambda,market){
 const k=market.match(/^H ([+-]?\d+(?:\.\d+)?)$/),u=market.match(/^U\/O (\d+(?:\.\d+)?)$/);
 if(market!=='승무패'&&market!=='SUM'&&!k&&!u)return null;
 if(u&&Number(u[1])%1!==.5)return null;
 if(k&&!Number.isInteger(Number(k[1]))&&Math.abs(Number(k[1])%1)!==.5)return null;
 const [h,a]=lambda,pmf=x=>{const p=[Math.exp(-x)];for(let i=1;i<=25;i++)p.push(p[i-1]*x/i);return p;},hp=pmf(h),ap=pmf(a),p={};
 for(let i=0;i<hp.length;i++)for(let j=0;j<ap.length;j++){const d=i+(k?Number(k[1]):0)-j,y=market==='SUM'?(i+j)%2===0?'짝':'홀':u?i+j>Number(u[1])?'오버':'언더':d>0?'승':d<0?'패':'무';p[y]=(p[y]??0)+hp[i]*ap[j];}
 const sum=Object.values(p).reduce((x,y)=>x+y,0);return Object.fromEntries(Object.entries(p).map(([key,v])=>[key,v/sum]));
}
export function appendGoalLocks(old,accepted,entries,handicapLocks,history,now,feed=null){
 const state=old??{version:V,locks:[]};
 if(state.version!==V||!Array.isArray(state.locks)||new Set(state.locks.map(x=>x.id)).size!==state.locks.length||state.locks.some(l=>digest(l.data)!==l.digest))throw Error('GOAL_SHADOW_INTEGRITY');
 const seen=new Set(state.locks.map(l=>l.id)),locks=[...state.locks],held={};
 for(const r of accepted){
  if(seen.has(r.id)||r.sport!=='축구'||r.verificationStatus!=='PENDING'||r.result!=null||!F(now)||now<r.capturedAt||now>=r.startMs)continue;
  const e=entries.filter(x=>x.startMs===r.startMs&&x.home===r.home&&x.away===r.away&&x.league===r.league),q=handicapLocks.filter(x=>x.recordId===r.id&&x.line===0);
  const c=candidateInputs(e.length===1?e[0]:null,r,q.length===1?q[0].market:null,history);
  if(c.reason!=='READY'){held[c.reason]=(held[c.reason]??0)+1;continue;}
  const markets=(r.marketResults??[]).filter(m=>m.market==='승무패'||m.market==='SUM'||/^H [+-]?\d/.test(m.market)||/^U\/O \d/.test(m.market));
  if(new Set(markets.map(m=>m.key)).size!==markets.length){held.DUPLICATE_MARKET=(held.DUPLICATE_MARKET??0)+1;continue;}
  const quotes=(feed?.games??[]).filter(g=>g.home===r.home&&g.away===r.away&&g.league===r.league&&Number(g.gameDateMs??Date.parse(g.gameDate))===r.startMs);
  const data={...c,modelVersion:V,recordId:r.id,capturedAt:r.capturedAt,startMs:r.startMs,lockedAt:now,markets:markets.map(m=>{
    const probabilities=Object.fromEntries(Object.entries(c.variants).map(([k,v])=>[k,probs(v,m.market)]));
    const refs=handicapLocks.filter(x=>x.recordId===r.id&&x.marketKey===m.key&&x.officialPick===m.pick&&x.officialProbability===m.probability/100);
    const ref=refs[0],raw=probabilities.baseline;
    // Same frozen market vector and weight for old/new (not an optimized weight).
    let calibrated=refs.length===1&&validMarket(ref.market)&&F(ref.weight)&&ref.weight>=0&&ref.weight<=1&&raw&&validMarket(ref.poisson)&&Object.keys(raw).every(k=>Math.abs(raw[k]-ref.poisson[k])<.001)&&Object.values(probabilities).every(p=>validMarket(p))?
     Object.fromEntries(Object.entries(probabilities).map(([name,p])=>[name,Object.fromEntries(Object.keys(p).map(k=>[k,ref.weight*p[k]+(1-ref.weight)*ref.market[k]]))])):null;
    // Two-way markets may be compared only with the exact same fresh quote,
    // selected raw value and original calibration weight. Otherwise raw-only
    // diagnostics are retained and not labeled as official-model probability.
    const offered=quotes.length===1?quotes[0].markets?.filter(q=>'seq:'+Number(q.matchSeq??q.gameSeq??q.seq)===m.key):[];
    const labels=Object.keys(raw??{}),quote=offered?.length===1?offered[0]:null,w=m.modelSnapshot?.calibrationWeight;
    if(!calibrated&&labels.length===2&&quote?.selections?.length===2&&F(w)&&w>=0&&w<=1&&F(m.modelSnapshot?.rawProbability)&&Math.abs(100*raw[m.pick]-m.modelSnapshot.rawProbability)<=.11){
     const odds=Object.fromEntries(quote.selections.map(q=>[String(q.label).trim(),Number(q.odds)]));
     if(labels.every(k=>F(odds[k])&&odds[k]>1.02&&odds[k]<=100)&&odds[m.pick]===m.odds){
      const sum=labels.reduce((n,k)=>n+1/odds[k],0);
      const mix=p=>Object.fromEntries(labels.map(k=>[k,w*p[k]+(1-w)/odds[k]/sum]));
      if(sum>=.99&&sum<=1.35&&Math.abs(100/sum/odds[m.pick]-m.marketProbability)<=.11&&Math.abs(100*mix(raw)[m.pick]-m.probability)<=.8)calibrated=Object.fromEntries(Object.entries(probabilities).map(([k,p])=>[k,mix(p)]));
     }
    }
    return {key:m.key,market:m.market,officialPick:m.pick,officialProbability:m.probability,probabilities,calibrated,choices:Object.fromEntries(Object.entries(probabilities).filter(([,p])=>p).map(([name,p])=>[name,top(p)])),calibratedChoices:calibrated?Object.fromEntries(Object.entries(calibrated).map(([name,p])=>[name,top(p)])):null,calibrationAvailable:!!calibrated};
   }).filter(m=>Object.values(m.probabilities).every(Boolean))};
  locks.push({id:r.id,data,digest:digest(data)});seen.add(r.id);
 }
 return {state:{version:V,locks},added:locks.length-state.locks.length,held};
}
const top=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
export function evaluateGoals(state,rows,independent){
 const valid=new Set(independent.map(x=>x.recordId)),byId=new Map(rows.map(x=>[x.id,x])),cohorts={};
 for(const l of state?.locks??[]){
  if(digest(l.data)!==l.digest)throw Error('GOAL_SHADOW_INTEGRITY');
  const d=l.data,r=byId.get(l.id);if(!r||!valid.has(l.id)||r.capturedAt!==d.capturedAt||r.startMs!==d.startMs||d.lockedAt>=r.startMs||!goal(r.result?.homeScore)||!goal(r.result?.awayScore))continue;
  for(const [name,lambda] of Object.entries(d.variants)){
   if(name==='baseline')continue;
   const z=cohorts[name]??={scores:[],markets:{}};
   const h=r.result.homeScore,a=r.result.awayScore,errors=v=>[Math.abs(v[0]-h),Math.abs(v[1]-a),Math.abs(v[0]+v[1]-h-a),Math.abs(v[0]-v[1]-h+a)];
   z.scores.push({baseline:errors(d.variants.baseline),candidate:errors(lambda)});
   const seenMarket=new Set();
   for(const m of [...d.markets].sort((a,b)=>a.key.localeCompare(b.key))){const frozen=r.marketResults?.find(x=>x.key===m.key),g=gradeOfficialSoccerPick(frozen,r.result);if(!g||g.resultStatus!==frozen.resultStatus||frozen.pick!==m.officialPick||!m.probabilities[name])continue;
    const b=m.probabilities.baseline,c=m.probabilities[name],y=g.actualLabel;
    if(!(y in b)||!(y in c))continue;
    const bucket=m.market==='승무패'?'1X2':m.market;
    if(seenMarket.has(bucket))continue;seenMarket.add(bucket);
    const arr=z.markets[bucket+' RAW']??=[];const measure=(p,choice=top(p))=>({hit:choice===y?1:0,brier:Object.entries(p).reduce((s,[k,v])=>s+(v-(k===y?1:0))**2,0),logLoss:-Math.log(Math.max(1e-12,p[y])),actualDraw:y==='무'?1:0,predictedDraw:choice==='무'?1:0,drawHit:y==='무'&&choice==='무'?1:0});
    arr.push({baseline:measure(b),candidate:measure(c),officialHit:g.resultStatus==='HIT'?1:0});
    if(m.calibrated?.baseline&&m.calibrated[name]){
     const a=z.markets[bucket+' CALIBRATED']??=[];a.push({baseline:measure(m.calibrated.baseline),candidate:measure(m.calibrated[name]),officialHit:g.resultStatus==='HIT'?1:0});
     // Calibration can reverse the maximum (observed U/O 3.5). This lane
     // changes only lambda, preserving the original raw-argmax pick rule.
     // If the original pick is not reproducible, do not guess its rule.
     if(top(b)===m.officialPick){
      const fixed=z.markets[bucket+' CALIBRATED_FIXED_PRE_RULE']??=[];
      fixed.push({baseline:measure(m.calibrated.baseline,m.officialPick),candidate:measure(m.calibrated[name],top(c)),officialHit:g.resultStatus==='HIT'?1:0});
     }
    }
   }
  }
 }
 const report={};for(const [name,c] of Object.entries(cohorts))report[name]={fixtures:c.scores.length,mae:{baseline:[0,1,2,3].map(i=>avg(c.scores.map(x=>x.baseline[i]))),candidate:[0,1,2,3].map(i=>avg(c.scores.map(x=>x.candidate[i])))},markets:Object.fromEntries(Object.entries(c.markets).map(([k,rs])=>[k,{n:rs.length,baseline:Object.fromEntries(['hit','brier','logLoss'].map(p=>[p,avg(rs.map(x=>x.baseline[p]))])),candidate:Object.fromEntries(['hit','brier','logLoss'].map(p=>[p,avg(rs.map(x=>x.candidate[p]))])),officialAccuracy:avg(rs.map(x=>x.officialHit)),draw:Object.fromEntries(['baseline','candidate'].map(k=>{const a=rs.reduce((n,x)=>n+x[k].actualDraw,0),p=rs.reduce((n,x)=>n+x[k].predictedDraw,0),h=rs.reduce((n,x)=>n+x[k].drawHit,0);return [k,{actual:a,predicted:p,hit:h,recall:a?h/a:null,precision:p?h/p:null}]})),improvedVsOfficial:rs.filter(x=>x.candidate.hit>x.officialHit).length,worsenedVsOfficial:rs.filter(x=>x.candidate.hit<x.officialHit).length,improved:rs.filter(x=>x.candidate.hit>x.baseline.hit).length,worsened:rs.filter(x=>x.candidate.hit<x.baseline.hit).length}]))};
 return {version:V,locks:state?.locks?.length??0,cohorts:report,officialChanged:false,autoPromote:false};
}
