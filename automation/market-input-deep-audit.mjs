// Read-only independent specification comparison of known pre-kickoff quotes.
// Historic three-way quotes are reconstructed only from archived complete odds,
// not from final scores or invented odds. Mutation tests are labelled separately.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {quoteReady,uniqueQuote,consistentNumber,marketSequence,timestamp,quoteSuspended} from '../WisetotoAnalyzer-LiveFree/src/lib/market-input-guard.mjs';
import {scorePlausibility} from '../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs';
const names=m=>[m.betName,m.displayName,m.betTypeName].join(' '),lineValues=m=>[m.line,m.handicap,m.baseValue,m.value,m.standard,m.criterion,m.point];
const identity=x=>{const l=String(x?.label??'').trim().toLowerCase(),s=String(x?.side??'').toLowerCase();if(/오버|over/.test(l))return 'over';if(/언더|under/.test(l))return 'under';if(/^(홀|odd)$/.test(l)||l.includes('홀'))return 'odd';if(/^(짝|even)$/.test(l)||l.includes('짝'))return 'even';if(/^(승|홈|home)$/.test(l)||l.includes('home'))return 'home';if(/^(무|draw|①|1)$/.test(l)||l.includes('draw'))return 'draw';if(/^(패|원정|away)$/.test(l)||l.includes('away'))return 'away';return ({win:'home',lose:'away',home:'home',away:'away',draw:'draw',over:'over',under:'under',odd:'odd',even:'even'})[s]??null;};
const candidate=(m,s,ms)=>uniqueQuote(m,ms)&&quoteReady(m,s,identity,consistentNumber(lineValues(m)));
const decimalSpec=v=>typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim())&&Number.isFinite(+v);
const present=v=>v!==null&&v!==undefined&&!(typeof v==='string'&&!v.trim());
function spec(m,s,ms){
 const n=names(m),soccer=/soccer|football|축구/i.test(s),ls=lineValues(m).filter(present),seq=[m.matchSeq,m.gameSeq,m.scheduleSeq,m.seqNo].filter(present);
 if(!seq.length||!seq.every(v=>decimalSpec(v)&&+v===+seq[0])||!Number.isSafeInteger(+seq[0])||+seq[0]<=0)return 'INVALID';
 if(ms.filter(x=>[x.matchSeq,x.gameSeq,x.scheduleSeq,x.seqNo].some(v=>decimalSpec(v)&&+v===+seq[0])).length!==1)return 'INVALID';
 if(m.inputHoldReason||quoteSuspended(m))return 'INVALID'; // stop flag semantics are shared source contract
 if(!['moneyline','handicap','total','other'].includes(m.type))return 'UNSUPPORTED';
 if(/승[0-9nＮ]+패/i.test(n))return 'UNSUPPORTED';
 if([[/언더오버|under|over|u\/o/i,'total'],[/핸디캡|handicap/i,'handicap'],[/sum|홀짝|홀\/짝/i,'other']].some(([pattern,t])=>pattern.test(n)&&t!==m.type))return 'INVALID';
 let expected;
 if(m.type==='handicap'||m.type==='total'){
  if(m.type==='handicap'&&m.homeBased===false)return 'INVALID';
  if(!ls.length||!ls.every(v=>decimalSpec(v)&&+v===+ls[0])||!Number.isInteger(+ls[0]*2)||m.type==='total'&&+ls[0]<0)return 'INVALID';
  expected=m.type==='total'?['under','over']:soccer&&Number.isInteger(+ls[0])||!soccer&&/승무패|3.?way/i.test(n)?['home','draw','away']:['home','away'];
 }else if(m.type==='moneyline'){
  if(/승1패|승5패|승n패/i.test(n))return 'UNSUPPORTED';
  expected=soccer&&!/승패/.test(n)||/승무패|3.?way/i.test(n)?['home','draw','away']:['home','away'];
 }else if(/sum|홀짝|홀\/짝/i.test(n))expected=['odd','even'];else return 'UNSUPPORTED';
 const q=m.selections??[];
 if(!Array.isArray(q)||q.length!==expected.length||q.some(x=>!decimalSpec(x.odds)||+x.odds<=1||quoteSuspended(x)))return 'INVALID';
 const outcomes=q.map(identity);
 for(let i=0;i<q.length;i++){
  const side=String(q[i].side??'').trim().toLowerCase(),key=outcomes[i];
  const sideExpected=({win:expected[0],lose:expected.at(-1),draw:'draw'})[side]??side;
  if(side&&sideExpected!==key)return 'INVALID';
  if(present(q[i].line)&&['handicap','total'].includes(m.type)){
   if(!decimalSpec(q[i].line))return 'INVALID';
   const v=+q[i].line,l=+ls[0];
   if(m.type==='total'?v!==l:key==='home'?v!==l:key==='away'?v!==-l:Math.abs(v)!==Math.abs(l))return 'INVALID';
  }
 }
 return expected.every(k=>outcomes.filter(x=>x===k).length===1)?'NORMAL':'INVALID';
}
const total=()=>({normal:0,normalPassed:0,invalid:0,invalidBlocked:0,unsupported:0,unsupportedPassed:0,mutations:0,mutationsBlocked:0});
function add(b,expected,got){if(expected==='NORMAL'){b.normal++;if(got)b.normalPassed++;}else if(expected==='INVALID'){b.invalid++;if(!got)b.invalidBlocked++;}else{b.unsupported++;if(got)b.unsupportedPassed++;}}
function mutations(m){
 const results=[];
 for(let i=0;i<m.selections.length;i++){
  for(const value of [null,'',false,'0x2',0,1,[]]){const c=structuredClone(m);c.selections[i].odds=value;results.push([c,[c],'ODDS']);}
  const c=structuredClone(m);c.selections.splice(i,1);results.push([c,[c],'PARTIAL']);
 }
 const c=structuredClone(m),d=structuredClone(m);c.status={...c.status,buyReject:'Y'};results.push([c,[c],'SUSPENDED']);
 const missing={...m,matchSeq:null,gameSeq:null,scheduleSeq:null,seqNo:null};results.push([missing,[missing],'ID']);
 const conflicting={...m,gameSeq:marketSequence(m)+1};results.push([conflicting,[conflicting],'ID_CONFLICT']);
 results.push([d,[d,{...d}],'DUPLICATE']);
 results.push([d,[d,{...d,matchSeq:marketSequence(m)+1,gameSeq:marketSequence(m)}],'DUPLICATE_CONFLICT_ALIAS']);
 const mixed=structuredClone(m);mixed.selections[0].side='draw';results.push([mixed,[mixed],'SIDE_CONFLICT']);
 const held={...m,inputHoldReason:'DUPLICATE_MARKET_ID'};results.push([held,[held],'SOURCE_ID_CONFLICT']);
 if(['handicap','total'].includes(m.type)){
  const noLine={...m};for(const k of ['line','handicap','baseValue','value','standard','criterion','point'])noLine[k]=null;
  results.push([noLine,[noLine],'LINE_MISSING']);
  const conflict={...m,handicap:Number(m.line)+1};results.push([conflict,[conflict],'LINE_CONFLICT']);
  const wrong=structuredClone(m);wrong.selections[0].line=Number(m.line)+3;results.push([wrong,[wrong],'SELECTION_LINE_CONFLICT']);
 }
 return results;
}
export function auditQuotes(games){
 const summary=total(),bySport={},byLeague={},byMarket={},reasons={},disagreements=[];
 for(const g of games){
  const ms=g.markets??[];
  for(const m of ms){
   const expected=spec(m,g.sport,ms),got=candidate(m,g.sport,ms);
   const buckets=[summary,bySport[g.sport]??=total(),byLeague[g.league??'unknown']??=total(),byMarket[m.type]??=total()];
   for(const b of buckets)add(b,expected,got);
   if(expected==='NORMAL'&&!got||expected==='INVALID'&&got||expected==='UNSUPPORTED'&&got)disagreements.push({league:g.league,sport:g.sport,home:g.home,away:g.away,seq:m.matchSeq,type:m.type,name:names(m),expected,got});
   if(expected==='NORMAL'){
    for(const [v,vs,kind] of mutations(m)){
     const blocked=!candidate(v,g.sport,vs);
     for(const b of buckets){b.mutations++;if(blocked)b.mutationsBlocked++;}
     const x=reasons[kind]??={tested:0,blocked:0};x.tested++;if(blocked)x.blocked++;
    }
   }
  }
 }
 return {summary,bySport,byLeague,byMarket,reasons,disagreements};
}
export function archiveQuotes(state,records){
 const byId=new Map(records.map(r=>[r.id,r])),groups=new Map();let unavailable=0;
 for(const l of state.meta?.officialHandicapShadow?.locks??[]){
  const r=byId.get(l.recordId),p=r?.marketResults?.find(m=>m.key===l.marketKey),s=p?.marketSnapshot;
  if(!r||!s||!l.odds||l.capturedAt!==r.capturedAt||l.lockedAt>=r.startMs||l.observedAt>r.capturedAt||!['승','무','패'].every(k=>Number.isFinite(l.odds[k])&&l.odds[k]>1)||p.odds!==l.odds[p.pick]||p.probability/100!==l.officialProbability){unavailable++;continue;}
  const g=groups.get(r.id)??{sport:r.sport,league:r.league,home:r.home,away:r.away,markets:[]};
  g.markets.push({...s,selections:['승','무','패'].map((label,i)=>({label,side:['win','draw','lose'][i],odds:l.odds[label]}))});groups.set(r.id,g);
 }
 return {games:[...groups.values()],unavailable};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [statePath,pubPath,outPath]=process.argv.slice(2);
 const state=JSON.parse(fs.readFileSync(statePath,'utf8')),pub=JSON.parse(fs.readFileSync(pubPath,'utf8'));
 const {assessTrackerRestore}=await import('./official-pre-audit.mjs'),{getRecords}=await import('./logic.mjs'),{liveFeed}=await import('./feed.mjs');
 const integrity=assessTrackerRestore(state,pub);if(!integrity.ok)throw Error('RESTORE_INTEGRITY_FAILED');
 const raw=getRecords(state),archive=archiveQuotes(state,raw),historic=auditQuotes(archive.games),observations=[],seen=new Map();
 for(let i=0;i<2;i++)try{
  const f=await liveFeed('https://wisetoto-analyzer.vercel.app',{retries:1});const games=f.payload.games.filter(g=>['축구','야구','soccer','football','baseball'].includes(g.sport)&&timestamp(g.gameDateMs??g.gameDate)>f.fetchedAt);
  const a=auditQuotes(games);observations.push({at:f.fetchedAt,fixtures:games.length,...a});
  for(const g of games)for(const m of g.markets??[]){const key=JSON.stringify([g.sport,g.league,g.home,g.away,g.gameDateMs??g.gameDate,m.matchSeq,m.type,m.line]);const q=JSON.stringify(m),got=candidate(m,g.sport,g.markets);const v=seen.get(key)??[];v.push({q,got});seen.set(key,v);}
 }catch(e){observations.push({reason:String(e.message).slice(0,160)});}
 let comparable=0,inconsistent=0,changed=0;for(const v of seen.values())if(v.length>1){if(v[0].q===v[1].q){comparable++;if(v[0].got!==v[1].got)inconsistent++;}else changed++;}
 const meta={archivedFixtures:archive.games.length,archiveMissingCompleteQuote:archive.unavailable,allFrozenMarketRows:raw.reduce((n,r)=>n+(r.marketResults??[]).length,0),invalidPregame:raw.filter(r=>!Number.isFinite(r.startMs)||!Number.isFinite(r.capturedAt)||r.capturedAt>=r.startMs).length,invalidFinalScore:raw.filter(r=>r.verificationStatus==='VERIFIED'&&!scorePlausibility(r.sport,r.result?.homeScore,r.result?.awayScore).ok).length};
 const report={integrity,meta,historic,observations,recollection:{comparable,inconsistent,changed},officialChanged:false,mutationTestsAreSynthetic:true};
 fs.writeFileSync(outPath,JSON.stringify(report,null,2));
 console.log('DEEP_INPUT_AUDIT',JSON.stringify({integrity,meta,historic:{summary:historic.summary,bySport:historic.bySport,byMarket:historic.byMarket,leagueCount:Object.keys(historic.byLeague).length,disagreements:historic.disagreements.slice(0,12)},observations:observations.map(x=>({at:x.at,fixtures:x.fixtures,summary:x.summary,bySport:x.bySport,byMarket:x.byMarket,leagueCount:Object.keys(x.byLeague??{}).length,reason:x.reason,disagreements:x.disagreements?.slice(0,12)})),recollection:report.recollection}));
}
