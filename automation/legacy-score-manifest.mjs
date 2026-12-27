// Immutable approval candidate only. No record application, no writer.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {reviewLegacyScores,evidence} from './legacy-score-review.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const stripResult=x=>{if(!x)return null;const {resultStatus,actualLabel,resultNote,...frozen}=x;return frozen;};
const sourceIds=['BHzoVaLD2A7ZRw2','xbvurMf3DG1Rpo6','60HrNW34stFuDdj'];
const sourceDate='2026-10-23';
const reviewSources=[
 'https://www.malagacf.com/noticias/reparto-de-puntos-en-mendizorroza-1-1',
 'https://www.bundesliga.com/en/bundesliga/matchday/2026-2027/7',
 'https://www.ga-eagles.nl/driepunter-voor-go-ahead-eagles-na-3-2-thuiszege-op-telstar/'
];
export function createCorrectionManifest(pub,rawRows,{alreadyReviewed=[]}={}){
 const report=reviewLegacyScores(pub,rawRows),blocked=[...report.blocked],candidates=[];
 const seen=new Set();
 for(const m of report.matches){
  const r=rawRows.find(x=>x.id===m.id),p=pub.records.find(x=>x.id===m.id),i=evidence.findIndex(x=>x.id===m.id),providerGameId=sourceIds[i];
  const fail=reason=>blocked.push({id:m.id,reason});
  if(!r||!p||i<0||m.markets.some(x=>!x.rawSnapshotConfirmed)||!String(p.result?.source??'').includes('gameId '+providerGameId)){fail('RAW_ID_OR_MARKET_UNCONFIRMED');continue;}
  if(r.home!==m.home||r.away!==m.away||r.league!==m.league||r.sport!=='축구'||r.startMs!==m.startMs||r.capturedAt!==m.capturedAt||!Array.isArray(r.marketResults)){fail('RAW_FIXTURE_MISMATCH');continue;}
  const original=r.marketResults;
  if(original.some(x=>{const q=p.markets.find(y=>x.key===y.key),s=x.marketSnapshot;return !q||!s||String(s.matchSeq)!==x.key.slice(4)||x.pick!==q.pick||x.market!==q.market||x.probability!==q.probability||x.odds!==q.odds||x.resultStatus!==q.resultStatus;})){fail('RAW_MARKET_ID_OR_PRE_MISMATCH');continue;}
  // Stable per-fixture correction ID; the source facts are fixed independent
  // of later publication, so repeated audits cannot create a second candidate.
  const correctionId=hash(['LEGACY_REGULATION_SCORE_V1',m.id,m.old,m.official]);
  if(seen.has(correctionId)||alreadyReviewed.includes(correctionId)){fail('DUPLICATE_OR_ALREADY_REVIEWED');continue;}seen.add(correctionId);
  const pre={id:r.id,fixtureId:r.fixtureId??null,betmanIdentity:r.betmanIdentity??null,home:r.home,away:r.away,league:r.league,sport:r.sport,startMs:r.startMs,capturedAt:r.capturedAt,footballPre:r.footballPre,picks:(r.picks??[]).map(stripResult),markets:original.map(stripResult)};
  candidates.push({correctionId,recordId:r.id,originalFixtureId:r.fixtureId??null,betmanIdentity:r.betmanIdentity??null,oldProvider:'Naver',oldProviderGameId:providerGameId,officialLocalDate:sourceDate,kickoffUtc:new Date(r.startMs).toISOString(),home:r.home,away:r.away,league:r.league,reason:'INDEPENDENT_OFFICIAL_REGULATION_SCORE_CONFLICT',officialSources:[...new Set([...m.sources,reviewSources[i]])],beforeScore:m.old,proposedScore:m.official,preHash:hash(pre),beforeResultHash:hash({result:r.result,markets:original.map(x=>[x.key,x.resultStatus,x.actualLabel])}),markets:m.markets.map(x=>({key:x.key,market:x.market,line:x.rawSnapshot.line??null,pick:x.pick,probability:x.probability,odds:x.odds,before:x.before,after:x.after})),approval:{status:'PENDING',history:[]},officialChanged:false});
 }
 const all=candidates.flatMap(x=>x.markets),improved=all.filter(x=>x.before.status==='MISS'&&x.after.status==='HIT').length,worsened=all.filter(x=>x.before.status==='HIT'&&x.after.status==='MISS').length;
 const official=pub.records.filter(r=>r.status==='VERIFIED').flatMap(r=>r.markets??[]),hit=official.filter(m=>m.resultStatus==='HIT').length,miss=official.filter(m=>m.resultStatus==='MISS').length;
 if(hit!==pub.counts.marketHit||miss!==pub.counts.marketMiss)throw Error('PUBLIC_COUNTER_MISMATCH');
 const fmt=(n,d)=>d?100*n/d:null;
 return {version:1,publishedAt:pub.publishedAt,officialChanged:false,approvalRequired:true,candidates,blocked,summary:{fixtures:candidates.length,markets:all.length,improved,worsened,net:improved-worsened,priorReference:{hit:225,total:442,conditionalHit:225+improved-worsened,conditionalAccuracy:fmt(225+improved-worsened,442)},current:{hit,total:hit+miss,accuracy:fmt(hit,hit+miss)},conditional:{hit:hit+improved-worsened,total:hit+miss,accuracy:fmt(hit+improved-worsened,hit+miss)}}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [statePath,pubPath,out]=process.argv.slice(2);
 const s=JSON.parse(fs.readFileSync(statePath,'utf8')),p=JSON.parse(fs.readFileSync(pubPath,'utf8'));
 const {assessTrackerRestore}=await import('./official-pre-audit.mjs'),{getRecords}=await import('./logic.mjs');
 const integrity=assessTrackerRestore(s,p);if(!integrity.ok)throw Error('RESTORE_INTEGRITY_FAILED');
 const raw=getRecords(s),r=createCorrectionManifest(p,raw),repeat=createCorrectionManifest(p,raw),duplicate=createCorrectionManifest(p,raw,{alreadyReviewed:r.candidates.map(x=>x.correctionId)});
 if(JSON.stringify(r)!==JSON.stringify(repeat)||duplicate.candidates.length!==0||duplicate.blocked.length!==3||r.blocked.length||r.summary.fixtures!==3||r.summary.markets!==14||r.summary.improved!==6||r.summary.worsened!==2)throw Error('CORRECTION_MANIFEST_INCOMPLETE '+JSON.stringify(r.blocked));
 fs.writeFileSync(out,JSON.stringify({...r,integrity,repeatStable:true,duplicateBlocked:duplicate.blocked.length},null,2));
 console.log('LEGACY_CORRECTION_MANIFEST',JSON.stringify({summary:r.summary,integrity,repeatStable:true,duplicateBlocked:duplicate.blocked.length,markets:r.candidates.map(c=>({id:c.recordId,originalFixtureId:c.originalFixtureId,betmanIdentity:c.betmanIdentity,oldProviderGameId:c.oldProviderGameId,correctionId:c.correctionId,rows:c.markets.map(m=>[m.key,m.market,m.pick,m.probability,m.before.status,m.after.status])}))}));
}
