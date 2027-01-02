// Read-only offer coverage audit. Does not construct PRE, modify archives or settle results.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {liveFeed} from './feed.mjs';
import {sportName} from './logic.mjs';
import {isFocusSport} from './sport-focus.mjs';
const MIN=65*60000, MAX=180*60000, F=Number.isFinite;
const name=x=>typeof x==='string'?x.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,''):'';
const start=g=>g.startMs??g.gameDateMs??(typeof g.gameDate==='string'?Date.parse(g.gameDate):null);
const ident=g=>{const s=sportName(g.sport),t=start(g),v=[g.league,g.home,g.away].map(name);return s&&F(t)&&t>0&&v.every(Boolean)&&v[1]!==v[2]?JSON.stringify([s,t,...v]):null};
const flagged=v=>v===true||v===1||typeof v==='string'&&/^(1|y|yes|true|closed|suspended|stopped|cancelled|판매중지|판매마감)$/i.test(v.trim());
const suspended=m=>[m.suspended,m.closed,m.gameReject,m.buyReject,m.status?.gameReject,m.status?.buyReject,m.status?.live,m.status?.protoStatus,m.status?.matchState].some(flagged);
export function usableMarket(m,sport){
 if(!m||suspended(m))return false;
 const labels=m.type==='moneyline'?(sport==='축구'?['승','무','패']:['승','패']):
 m.type==='handicap'&&F(m.line)&&Number.isInteger(m.line*2)?(sport==='축구'&&Number.isInteger(m.line)?['승','무','패']:['승','패']):
 m.type==='total'&&F(m.line)&&m.line>=0&&Number.isInteger(m.line*2)?['언더','오버']:
 m.type==='other'&&/SUM|홀짝|홀\/짝/i.test([m.betName,m.betTypeName,m.displayName].join(' '))?['홀','짝']:null;
 if(!labels||!Array.isArray(m.selections)||m.selections.length!==labels.length)return false;
 return labels.every(l=>m.selections.filter(x=>x&&String(x.label).trim()===l&&F(x.odds)&&x.odds>1&&!suspended(x)).length===1);
}
const marketCount=g=>(Array.isArray(g.markets)?g.markets:[]).filter(m=>usableMarket(m,sportName(g.sport))).length;
const detail=g=>({sport:sportName(g.sport),league:g.league,home:g.home,away:g.away,startMs:start(g)});
const tally=(rows,key)=>Object.fromEntries([...new Set(rows.map(x=>x[key]))].sort().map(k=>[k,rows.filter(x=>x[key]===k).length]));
export function auditCoverage(history,research,collection,feed,observedAt){
 if(!Array.isArray(history.records)||!Array.isArray(research.fixtures)||!Array.isArray(collection.records)||!Array.isArray(feed.games)||!F(observedAt))throw Error('AUDIT_INPUT_INVALID');
 const published=Date.parse(history.publishedAt);if(!F(published)||observedAt<published)throw Error('AUDIT_CLOCK_INVALID');
 const pre=history.records,scope=pre.filter(isFocusSport),indexed=new Map();
 for(const r of pre){const k=ident(r);if(k){const a=indexed.get(k)??[];a.push(r);indexed.set(k,a);}}
 const historic=new Map();
 for(const [kind,items] of [['research',research.fixtures],['collection',collection.records]])for(const r of items){
  const key=ident(r);if(!key||!isFocusSport(r)||!F(r.lastSeenAt)||r.lastSeenAt<published-20*60000||r.lastSeenAt>published||start(r)<=published)continue;
  const x=historic.get(key)??{...detail(r),lastSeenAt:r.lastSeenAt,sources:[],windowQuote:false,marketObserved:false,identityQuarantined:false};
  x.sources.push(kind);x.lastSeenAt=Math.max(x.lastSeenAt,r.lastSeenAt);x.identityQuarantined||=!!r.identityQuarantine;
  if(kind==='research'){
   const q=(r.snapshots??[]).filter(s=>F(s.at)&&s.at<=published&&s.market&&Array.isArray(s.market.choices)&&s.market.choices.length>=2);
   x.marketObserved||=q.length>0;x.windowQuote||=q.some(s=>start(r)-s.at>=MIN&&start(r)-s.at<=MAX);
  }else{
   const q=[[r.firstOddsAt,r.odds],[r.latestOddsAt,r.latestOdds]];
   x.marketObserved||=q.some(([at,a])=>F(at)&&at<=published&&Array.isArray(a)&&a.length>0);
   // Only independently normalized complete moneyline snapshots establish a strict opportunity.
  }
  historic.set(key,x);
 }
 const historical=[...historic].map(([key,r])=>({...r,preCount:(indexed.get(key)??[]).length,deadlinePassed:r.startMs-observedAt<MIN,started:r.startMs<=observedAt}));
 const games=feed.games,groups=new Map();for(const g of games){const k=ident(g);if(k)groups.set(k,(groups.get(k)??0)+1);}
 const current=games.map(g=>{
  const key=ident(g),lead=start(g)-observedAt,market=marketCount(g),count=key?(indexed.get(key)??[]).length:0;
  const reason=!isFocusSport(g)?'OUT_OF_SCOPE':!key?'INVALID_IDENTITY':groups.get(key)!==1||count>1?'IDENTITY_CONFLICT':count===1?'ALREADY_PRE':lead<=0?'AFTER_KICKOFF':lead<MIN?'LEAD_LT65':lead>MAX?'LEAD_GT180':!market?'NO_COMPLETE_MARKET':'ELIGIBLE_NO_PRE';
  return {...detail(g),leadMinutes:F(lead)?Math.round(lead/60000*100)/100:null,marketCount:market,preCount:count,reason,shadowPotential:reason==='ALREADY_PRE'&&sportName(g.sport)==='축구'&&lead>=MIN&&lead<=MAX&&market>0&&observedAt-published<=2*3600000};
 });
 const timing=rows=>({n:rows.length,known:rows.filter(r=>F(r.startMs)&&F(r.capturedAt)).length,atLeast65:rows.filter(r=>F(r.startMs)&&F(r.capturedAt)&&r.startMs-r.capturedAt>=MIN).length,below65:rows.filter(r=>F(r.startMs)&&F(r.capturedAt)&&r.startMs-r.capturedAt<MIN).length});
 const inScope=current.filter(r=>r.reason!=='OUT_OF_SCOPE');
 return {observedAt,officialPublishedAt:history.publishedAt,officialAgeHours:(observedAt-published)/3600000,
  priorTiming:{all:timing(pre),scope:timing(scope)},
  historical:{count:historical.length,marketObserved:historical.filter(x=>x.marketObserved).length,deadlinePassedWithoutPre:historical.filter(x=>x.deadlinePassed&&x.preCount===0).length,startedWithoutPre:historical.filter(x=>x.started&&x.preCount===0).length,strictWindowObservedWithoutPre:historical.filter(x=>x.deadlinePassed&&x.preCount===0&&x.windowQuote&&!x.identityQuarantined).length,rows:historical},
  live:{returned:games.length,nbaExcluded:feed.nbaExcludedCount??0,scope:inScope.length,completeMarket:inScope.filter(r=>r.marketCount>0).length,pre:inScope.filter(r=>r.preCount===1).length,withoutPre:inScope.filter(r=>r.preCount===0).length,eligibleWithoutPre:inScope.filter(r=>r.reason==='ELIGIBLE_NO_PRE').length,shadowPotential:inScope.filter(r=>r.shadowPotential).length,reasons:tally(current,'reason'),rows:current},
  limitations:['Observed source only; unobserved issuance during outage is unknown.','Archived quote in 65–180 window is a lower bound, not proof of successful model execution.','Current offers are one snapshot; missing PRE before its deadline is not final loss.','Exact league/team/time match only; unmatched identities remain unresolved.','No predictions or records created.']};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const root=process.argv[2]??'automation-state',read=async n=>JSON.parse(await fs.readFile(path.join(root,n),'utf8'));
 const [h,r,c]=await Promise.all(['prior-public-history.json','research-state.json','collect-first-state.json'].map(read));
 const f=await liveFeed('https://wisetoto-analyzer.vercel.app',{retries:2});
 const report=auditCoverage(h,r,c,f.payload,f.fetchedAt);
 console.log('OFFICIAL_PRE_COVERAGE_READONLY '+JSON.stringify(report));
}
