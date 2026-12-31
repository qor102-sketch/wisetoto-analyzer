// Read-only candidate report. Never imports a writer for archived state.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {gradeOfficialSoccerPick} from '../WisetotoAnalyzer-LiveFree/src/lib/official-soccer-settlement.mjs';
export const evidence=[
 {id:'live:betman:알라베스|말라가|1792782000000|축구:1792782000000',startMs:1792782000000,home:'알라베스',away:'말라가',league:'스페인 라리가',old:[0,1],official:[1,1],sources:['https://www.laliga.com/en-US/match/temporada-2026-2027-laliga-ea-sports-deportivo-alaves-malaga-cf-10','https://www.malagacf.com/partidos/temporada-2026-2027-laliga-ea-sports-10-deportivo-alaves-vs-malaga-cf-3011'],keys:[52,53,54,55]},
 {id:'live:betman:vfb슈투트가르트|묀헨글라트바흐|1792780200000|축구:1792780200000',startMs:1792780200000,home:'VfB슈투트가르트',away:'묀헨글라트바흐',league:'독일 분데스리가',old:[1,1],official:[2,3],sources:['https://www.bundesliga.com/en/bundesliga/matchday/2026-2027/7','https://www.vfb.de/de/vfb/profis/saison/bundesliga/2627/7-vfb-stuttgart----m-gladbach-/'],keys:[29,30,31,32,33,34]},
 {id:'live:betman:고어헤드이글스|텔스타|1792778400000|축구:1792778400000',startMs:1792778400000,home:'고어헤드 이글스',away:'텔스타',league:'네덜란드 에레디비시',old:[2,0],official:[3,2],sources:['https://www.ga-eagles.nl/driepunter-voor-go-ahead-eagles-na-3-2-thuiszege-op-telstar/','https://www.skysports.com/football/go-ahead-eagles-vs-telstar/live/556771'],keys:[25,26,27,28]}
];
const keyEq=(a,b)=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
const numeric=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v));
export function reviewLegacyScores(pub,rawRows=null){
 const matches=[],blocked=[];
 for(const e of evidence){
  const rs=pub?.records?.filter(r=>r.id===e.id)??[],r=rs[0];
  if(rs.length!==1||r.status!=='VERIFIED'||r.startMs!==e.startMs||r.home!==e.home||r.away!==e.away||r.league!==e.league||!Number.isFinite(r.capturedAt)||r.capturedAt>=r.startMs||r.result?.homeScore!==e.old[0]||r.result?.awayScore!==e.old[1]||!keyEq((r.markets??[]).map(m=>m.key),e.keys.map(k=>'seq:'+k))){blocked.push({id:e.id,reason:'PUBLIC_LOCK_MISMATCH'});continue;}
  const rawMatches=rawRows?.filter(x=>x.id===r.id)??[],raw=rawMatches[0];
  const rawIdentity=rawMatches.length===1&&raw.startMs===r.startMs&&raw.capturedAt===r.capturedAt&&raw.result?.homeScore===e.old[0]&&raw.result?.awayScore===e.old[1]&&keyEq((raw.marketResults??[]).map(m=>m.key),r.markets.map(m=>m.key));
  const markets=[];
  for(const m of r.markets){
   const rm=rawIdentity?raw.marketResults.find(x=>x.key===m.key):null;
   const line=m.market.match(/^(?:H|U\/O)\s+([+-]?\d+(?:\.\d+)?)$/)?.[1];
   const snapshot=rm?.marketSnapshot;
   const exact=!!(rm&&snapshot&&rm.market===m.market&&rm.pick===m.pick&&rm.resultStatus===m.resultStatus&&(!line||(numeric(snapshot.line)&&Number(snapshot.line)===Number(line))));
   // A label-only diagnostic must not be mistaken for an archive-verified correction.
   const inferredType=m.market==='승무패'?'moneyline':m.market==='SUM'?'sum':m.market.startsWith('H ')?'handicap':'total';
   const diagnostic={...m,marketSnapshot:{type:inferredType,line:line==null?null:Number(line)}};
   const truth={homeScore:e.official[0],awayScore:e.official[1]};
   const provisional=gradeOfficialSoccerPick(diagnostic,truth);
   const verified=exact?gradeOfficialSoccerPick(rm,truth):null;
   markets.push({key:m.key,market:m.market,pick:m.pick,probability:m.probability,odds:m.odds,before:{status:m.resultStatus,actual:m.actualLabel},after:provisional?{status:provisional.resultStatus,actual:provisional.actualLabel}:null,rawSnapshotConfirmed:!!verified&&verified.resultStatus===provisional?.resultStatus,rawSnapshot:snapshot??null});
  }
  matches.push({...e,oldSource:r.result.source,capturedAt:r.capturedAt,verifiedAt:r.verifiedAt,top1:r.top1,markets});
 }
 const all=matches.flatMap(r=>r.markets);
 const improved=all.filter(m=>m.before.status==='MISS'&&m.after?.status==='HIT').length;
 const worsened=all.filter(m=>m.before.status==='HIT'&&m.after?.status==='MISS').length;
 return {version:1,approval:'PENDING',approvalHistory:[],officialChanged:false,diagnosticOnly:true,sourceReviewedDate:'2026-12-27',matches,blocked,summary:{markets:all.length,rawConfirmed:all.filter(x=>x.rawSnapshotConfirmed).length,improved,worsened,net:improved-worsened}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const pub=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 let raw=null;
 if(process.argv[4]){const state=JSON.parse(fs.readFileSync(process.argv[4],'utf8'));const {assessTrackerRestore}=await import('./official-pre-audit.mjs');const {getRecords}=await import('./logic.mjs');if(!assessTrackerRestore(state,pub).ok)throw Error('RESTORE_INTEGRITY_FAILED');raw=getRecords(state);}
 const out=reviewLegacyScores(pub,raw);fs.writeFileSync(process.argv[3],JSON.stringify(out,null,2));console.log('LEGACY_SCORE_REVIEW',JSON.stringify(out.summary),JSON.stringify(out.blocked));if(out.blocked.length)process.exitCode=1;
}
