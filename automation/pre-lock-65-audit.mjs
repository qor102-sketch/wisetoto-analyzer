// Research-only comparison of existing 10-minute official window and proposed 65-minute window.
// Does not generate PRE, change policy, publish, or use results to create past predictions.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {dueGames,sportName} from './logic.mjs';
import {isFocusSport,focusFeed} from './sport-focus.mjs';
import {usableMarket} from './pre-coverage-audit.mjs';
import {liveFeed} from './feed.mjs';
const minute=60_000, F=Number.isFinite;
const norm=x=>typeof x==='string'?x.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,''):'';
const start=x=>x.startMs??x.gameDateMs??(typeof x.gameDate==='string'?Date.parse(x.gameDate):null);
const ident=x=>{
 const sport=sportName(x.sport),t=start(x),[league,home,away]=[x.league,x.home,x.away].map(norm);
 return isFocusSport(x)&&F(t)&&t>0&&league&&home&&away&&home!==away?JSON.stringify([sport,t,league,home,away]):null;
};
const hasQuote=(m,sport)=>m&&Array.isArray(m.choices)&&usableMarket({...m,selections:m.choices},sport);
const inWindow=(lead,min)=>F(lead)&&lead>=min*minute&&lead<=180*minute;
const detail=x=>({sport:sportName(x.sport),league:x.league,home:x.home,away:x.away,startMs:start(x)});
const groups=(rows,fn)=>{const m=new Map();for(const r of rows){const k=fn(r);if(k){const a=m.get(k)??[];a.push(r);m.set(k,a);}}return m;};
export function auditLockLead(history,research,collection,feed,now){
 if(![history.records,research.fixtures,collection.records].every(Array.isArray)||!F(now)||!F(Date.parse(history.publishedAt))||now<Date.parse(history.publishedAt))throw Error('LOCK_AUDIT_INVALID');
 const official=history.records.filter(isFocusSport),preMap=groups(official,ident),quoteMap=new Map();
 const push=(r,at,m,kind)=>{
  const key=ident(r),t=start(r);
  if(!key||r.identityQuarantine||!F(at)||at<=0||at>now||at>=t||!hasQuote(m,sportName(r.sport)))return;
  const a=quoteMap.get(key)??{...detail(r),at:[]};a.at.push({at,kind});quoteMap.set(key,a);
 };
 for(const r of research.fixtures)for(const s of r.snapshots??[])push(r,s.at,s.market,'research-snapshot');
 for(const r of collection.records){
  const q=r.earlyMarketQuote;
  if(q?.source==='FRESH_BETMAN'&&F(q.asOf)&&F(q.lockedAt)&&q.asOf<=q.lockedAt&&q.lockedAt-q.asOf<=5*minute)
   push(r,q.lockedAt,q.market,'collection-early-quote');
 }
 const all=[...quoteMap.entries()].filter(([,r])=>r.startMs<=now);
 const opportunity=all.map(([key,r])=>({...detail(r),observed10:r.at.some(q=>inWindow(r.startMs-q.at,10)),observed65:r.at.some(q=>inWindow(r.startMs-q.at,65)),preCount:(preMap.get(key)??[]).length})).filter(r=>r.observed10);
 const late=official.filter(r=>F(r.capturedAt)&&F(r.startMs)&&r.startMs-r.capturedAt<65*minute).map(r=>{
  const key=ident(r), lead=(r.startMs-r.capturedAt)/minute, q=key?quoteMap.get(key):null;
  const quotes=(q?.at??[]).filter(x=>x.at<=r.capturedAt);
  const early=quotes.some(x=>inWindow(r.startMs-x.at,65)),onlyLate=quotes.some(x=>inWindow(r.startMs-x.at,10));
  return {...detail(r),id:r.id,capturedAt:r.capturedAt,leadMinutes:lead,
   causeClass:early?'EARLIER_COMPLETE_QUOTE_OBSERVED_CAUSE_UNPROVEN':onlyLate?'ONLY_LATE_COMPLETE_QUOTE_OBSERVED_CAUSE_UNPROVEN':'NO_RETAINED_QUALIFYING_QUOTE_CAUSE_UNKNOWN'};
 });
 const timing=rows=>({n:rows.length,known:rows.filter(r=>F(r.startMs)&&F(r.capturedAt)).length,
  atLeast10:rows.filter(r=>F(r.startMs)&&F(r.capturedAt)&&r.startMs-r.capturedAt>=10*minute).length,
  atLeast65:rows.filter(r=>F(r.startMs)&&F(r.capturedAt)&&r.startMs-r.capturedAt>=65*minute).length,
  within10to180:rows.filter(r=>inWindow(r.startMs-r.capturedAt,10)).length,
  within65to180:rows.filter(r=>inWindow(r.startMs-r.capturedAt,65)).length});
 let live=null;
 if(feed&&Array.isArray(feed.games)){
  const f=focusFeed(feed),due=dueGames(f.games,history.records,now),keys=groups(f.games,ident);
  const strict=due.filter(r=>ident(r)&&keys.get(ident(r))?.length===1&& (preMap.get(ident(r))??[]).length===0&&r.markets.some(m=>usableMarket(m,sportName(r.sport))));
  live={returned:f.games.length,legacy10:due.length,legacy65:due.filter(g=>inWindow(start(g)-now,65)).length,
   strict10:strict.length,strict65:strict.filter(g=>inWindow(start(g)-now,65)).length,
   lostStrictBy65:strict.filter(g=>!inWindow(start(g)-now,65)).map(detail)};
 }
 return {observedAt:now,officialChanged:false,policyApplied:false,
  timing:{all:timing(history.records),focus:timing(official)},late,
  historical:{archivedCompleteQuoteFixtures:all.length,observed10:opportunity.length,observed65:opportunity.filter(r=>r.observed65).length,
   observed10Only:opportunity.filter(r=>!r.observed65).length,observed10NoPre:opportunity.filter(r=>r.preCount===0).length,
   observed65NoPre:opportunity.filter(r=>r.observed65&&r.preCount===0).length,
   ambiguousPre:opportunity.filter(r=>r.preCount>1).length},live,
  limitations:['Observed stored complete quotes only; rolling samples, unknown issuance and source outages prevent all-issued coverage.', 'Historical capture timing is not a counterfactual of actual 65-minute execution; an earlier quote does not prove readiness.', 'Form, model, batch latency, identity ambiguity and independently verified outcomes were not reconstructed. No historical PRE created.']};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const root=process.argv[2]??'automation-state',read=async n=>JSON.parse(await fs.readFile(path.join(root,n),'utf8'));
 const [h,r,c]=await Promise.all(['prior-public-history.json','research-state.json','collect-first-state.json'].map(read));
 let live=null,sourceError=null,at=Date.now();
 try{const f=await liveFeed('https://wisetoto-analyzer.vercel.app',{retries:2});live=f.payload;at=f.fetchedAt;}
 catch(e){sourceError=String(e);}
 const report=auditLockLead(h,r,c,live,at);
 console.log('PRE_LOCK_65_READONLY '+JSON.stringify({...report,sourceError}));
}
