// Independent source identity audit: never replace SportsAPI fixtureId.
import {espnLeague,espnTeamEq,espnReviewedTeamEq,parseEspnFinal} from "./espn-fast-final.mjs";
import {validReviewedOfficialFinal} from "../reviewed-official-final.mjs";
const H=3600000,D=24*H,scope=r=>["축구","야구"].includes(r?.sport);
const norm=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9가-힣]/g,"");
const id=x=>/^\d+$/.test(String(x??""))&&Number(x)>0?String(x):null;
const extra={"fifa인터컨티넨탈컵":"fifa.intercontinental_cup","uefa네이션스리그":"uefa.nations","남자축구국제친선경기":"fifa.friendly","concacaf네이션스리그":"concacaf.nations.league","이탈리아fa컵":"ita.coppa_italia","네덜란드fa컵":"ned.cup","독일fa컵":"ger.dfb_pokal","코파리베르타도레스":"conmebol.libertadores","여자축구국제친선경기":"fifa.friendly.w"};
export function directLeague(r){return r?.sport==="축구"?(extra[norm(r.league)]??espnLeague(r)):null;}
const nations={
 "프랑스":"France","튀르키예":"Turkey","터키":"Turkey","독일":"Germany","잉글랜드":"England","스페인":"Spain","포르투갈":"Portugal","이탈리아":"Italy","네덜란드":"Netherlands","벨기에":"Belgium","크로아티아":"Croatia","덴마크":"Denmark","스위스":"Switzerland","오스트리아":"Austria","폴란드":"Poland","스코틀랜드":"Scotland","아일랜드":"Republic of Ireland","북아일랜드":"Northern Ireland","웨일스":"Wales","노르웨이":"Norway","스웨덴":"Sweden","핀란드":"Finland","아이슬란드":"Iceland","체코":"Czechia","슬로바키아":"Slovakia","슬로베니아":"Slovenia","헝가리":"Hungary","루마니아":"Romania","불가리아":"Bulgaria","그리스":"Greece","세르비아":"Serbia","우크라이나":"Ukraine","이스라엘":"Israel","조지아":"Georgia","알바니아":"Albania","몬테네그로":"Montenegro","보스니아헤르체고비나":"Bosnia and Herzegovina","북마케도니아":"North Macedonia","코소보":"Kosovo","아르메니아":"Armenia","아제르바이잔":"Azerbaijan","카자흐스탄":"Kazakhstan","리투아니아":"Lithuania","라트비아":"Latvia","에스토니아":"Estonia","몰도바":"Moldova","벨라루스":"Belarus","룩셈부르크":"Luxembourg","몰타":"Malta","안도라":"Andorra","산마리노":"San Marino","리히텐슈타인":"Liechtenstein","지브롤터":"Gibraltar","페로제도":"Faroe Islands","키프로스":"Cyprus",
 "미국":"United States","캐나다":"Canada","멕시코":"Mexico","파나마":"Panama","코스타리카":"Costa Rica","온두라스":"Honduras","과테말라":"Guatemala","엘살바도르":"El Salvador","자메이카":"Jamaica","트리니다드토바고":"Trinidad and Tobago","아이티":"Haiti","쿠바":"Cuba","니카라과":"Nicaragua","퀴라소":"Curacao","수리남":"Suriname","가이아나":"Guyana","도미니카공화국":"Dominican Republic",
 "대한민국":"South Korea","한국":"South Korea","일본":"Japan","중국":"China","호주":"Australia","뉴질랜드":"New Zealand","인도":"India","카타르":"Qatar","사우디아라비아":"Saudi Arabia","이란":"Iran","이라크":"Iraq","요르단":"Jordan","아랍에미리트":"United Arab Emirates","오만":"Oman","바레인":"Bahrain","쿠웨이트":"Kuwait","우즈베키스탄":"Uzbekistan","베트남":"Vietnam","태국":"Thailand","인도네시아":"Indonesia","브라질":"Brazil","아르헨티나":"Argentina","우루과이":"Uruguay","콜롬비아":"Colombia","칠레":"Chile","페루":"Peru","에콰도르":"Ecuador","파라과이":"Paraguay","볼리비아":"Bolivia","베네수엘라":"Venezuela","모로코":"Morocco","이집트":"Egypt","튀니지":"Tunisia","알제리":"Algeria","세네갈":"Senegal","나이지리아":"Nigeria","가나":"Ghana","카메룬":"Cameroon","남아프리카공화국":"South Africa"};
const special={"Turkey":["Türkiye","Turkiye"],"Czechia":["Czech Republic"],"United States":["USA","US"],"South Korea":["Korea Republic"],"Republic of Ireland":["Ireland"],"Curacao":["Curaçao"],"China":["China PR"]};
export function same(a,b,l,teamId){
 if(l==="fifa.intercontinental_cup"){const names={"se파우메이라스":["Palmeiras","SE Palmeiras"],"마멜로디선다운스":["Mamelodi Sundowns","Mamelodi Sundowns FC"],"톨루카fc":["Toluca","Toluca FC","Deportivo Toluca"],"데포르티보톨루카":["Toluca","Toluca FC","Deportivo Toluca"],"파리생제르맹":["Paris Saint-Germain","PSG"]};if((names[norm(a)]??[]).some(n=>norm(n)===norm(b)))return true;}
 if(l==="fifa.friendly.w")return ({"한국여자":["South Korea","Korea Republic"],"벨기에여자":["Belgium"]}[norm(a)]??[]).some(n=>norm(n)===norm(b));
 if(espnReviewedTeamEq(a,b,l,teamId))return true;
 if(espnTeamEq(a,b))return true;
 if(!["uefa.nations","fifa.friendly","concacaf.nations.league"].includes(l))return false;
 const n=nations[norm(a)];return !!n&&[n,...(special[n]??[])].some(x=>norm(x)===norm(b));
}
const proofSources={NPB_APBC:"NPB_APBC",ESPN:"ESPN",JLEAGUE:"JLEAGUE",KLEAGUE:"KLEAGUE",KBO:"KBO",API_FOOTBALL:"API_FOOTBALL",SPORTSAPI:"SPORTSAPI"};
const lineupSources={ESPN_MATCH_SUMMARY:"ESPN",JLEAGUE_OFFICIAL_MATCH_STARTERS:"JLEAGUE",JLEAGUE_OFFICIAL_STARTXI:"JLEAGUE",JLEAGUE_OFFICIAL_STARTING_XI:"JLEAGUE_DETAIL",API_FOOTBALL_MATCH_STARTERS:"API_FOOTBALL"};
export function retainedIdentity(r,at=Infinity){
 const out=[];
 const add=(provider,v,observedAt,evidence)=>{
  const value=String(v??"").trim();if(!provider||!value||value.length>100||!Number.isFinite(observedAt)||observedAt>at)return;
  if(provider==="ESPN"&&!id(value))return;
  out.push({provider,id:value,scope:provider==="ESPN"?r.sport+":"+(directLeague(r)??espnLeague(r)??norm(r.league)):r.sport+":"+norm(r.league),observedAt,evidence});
 };
 if(r.fixtureId!=null)add("SPORTSAPI",r.fixtureId,r.firstSeenAt,"ORIGINAL_FIXTURE_ID");
 if(r.verdict==="VERIFIED"&&r.finalEvidence)add(proofSources[r.resultSource],r.finalProviderGameId,r.verifiedAt,"EXISTING_VERIFIED_FINAL");
 // Not a general training/collection provider: exact reviewed historical
 // official-result-only row; never infer this source from a string label.
 if(r.verdict==="VERIFIED"&&r.historicalRecovery===true&&validReviewedOfficialFinal(r,r.resultSource,r.finalProviderGameId,r.finalEvidence,r.final,r.verifiedAt,at))add("MLS_OFFICIAL",r.finalProviderGameId,r.verifiedAt,"REVIEWED_OFFICIAL_FINAL");
 if(r.lineup?.status==="CONFIRMED"&&r.lineup.capturedAt<r.startMs)add(lineupSources[r.lineup.source],r.lineup.gameId,r.lineup.capturedAt,"EXISTING_PREGAME_LINEUP");
 for(const p of r.independentIdentity??[])if(p?.evidence==="DIRECT_ESPN_EXACT_IDENTITY"&&p.provider==="ESPN"&&p.scope===r.sport+":"+directLeague(r))add(p.provider,p.id,p.observedAt,p.evidence);
 return [...new Map(out.map(p=>[p.provider+":"+p.scope+":"+p.id,p])).values()];
}
export function identityAudit(rows,at=Infinity){
 const groups=new Map(),byRow=new Map();
 for(const r of rows.filter(scope)){const p=retainedIdentity(r,at);byRow.set(r.key,p);for(const x of p){const k=JSON.stringify([x.provider,x.scope,x.id]),a=groups.get(k)??new Set();a.add(r.key);groups.set(k,a);}}
 const duplicate=[...groups].filter(([,v])=>v.size>1),blocked=new Set(duplicate.flatMap(([,v])=>[...v]));
 // Conflicting IDs within the same provider scope also block the row.
 let conflict=0;for(const [key,p] of byRow){const g=new Map();for(const x of p){const k=x.provider+":"+x.scope,a=g.get(k)??new Set();a.add(x.id);g.set(k,a);}if([...g.values()].some(x=>x.size>1)){blocked.add(key);conflict++;}}
 // A changed source ID must not turn a near-identical schedule into a second match.
 // Only same normalized league, exact teams/orientation, and <=2h are grouped.
 // Preserve all rows; hold both until an independent schedule review resolves them.
 const sourceBlocked=new Set(blocked),seenKeys=new Map(),pairs=new Map();
 for(const r of rows.filter(scope)){
  if(typeof r.key!=="string"||Number.isFinite(r.firstSeenAt)&&r.firstSeenAt>at)continue;
  seenKeys.set(r.key,(seenKeys.get(r.key)??0)+1);
  if(r.sport!=="축구"||!Number.isFinite(r.startMs))continue;
  const league=norm(r.league),home=norm(r.home),away=norm(r.away);
  if(!league||!home||!away||home===away||[home,away].some(x=>["미정","tbd","tba","unknown","tobedetermined"].includes(x)))continue;
  const k=JSON.stringify([r.sport,league,home,away]),g=pairs.get(k)??[];
  g.push(r);pairs.set(k,g);
 }
 const duplicateLedgerKeys=[...seenKeys].filter(([,n])=>n>1).map(([key])=>key);
 const scheduleVariants=[],scheduleRows=new Set(duplicateLedgerKeys);
 for(const g of pairs.values()){
  g.sort((a,b)=>a.startMs-b.startMs);
  for(let i=0;i<g.length;i++)for(let j=i+1;j<g.length&&g[j].startMs-g[i].startMs<=2*H;j++){
   if(g[i].key===g[j].key)continue;
   scheduleVariants.push({keys:[g[i].key,g[j].key],deltaMinutes:(g[j].startMs-g[i].startMs)/60000});
   scheduleRows.add(g[i].key);scheduleRows.add(g[j].key);
  }
 }
 for(const k of scheduleRows)blocked.add(k);
 return {byRow,blocked,scheduleVariants,duplicateLedgerKeys,summary:{rows:byRow.size,withSourceId:[...byRow.values()].filter(p=>p.length).length,withoutSourceId:[...byRow.values()].filter(p=>!p.length).length,duplicateGroups:duplicate.length,duplicateRows:new Set(duplicate.flatMap(([,v])=>[...v])).size,conflictingRows:conflict,duplicateLedgerKeys:duplicateLedgerKeys.length,scheduleVariantPairs:scheduleVariants.length,scheduleVariantRows:scheduleRows.size,newScheduleQuarantinedRows:[...scheduleRows].filter(k=>!sourceBlocked.has(k)).length,quarantinedRows:blocked.size,uniqueLinkedRows:[...byRow].filter(([k,p])=>p.length&&!blocked.has(k)).length}};
}
// A quarantined research fixture retains all captured odds, locks and truth.
 // Never silently reinstate it if a duplicate later leaves the rolling ledger.
export function markResearchIdentityQuarantine(fixtures,records,now){
 const audit=identityAudit(records,now);let changed=0;
 for(const f of fixtures){
  const k=[f.sport,f.startMs,norm(f.home),norm(f.away)].join("|");
  if(!f.identityQuarantine&&audit.blocked.has(k)){
   f.identityQuarantine={version:"identity-quarantine-v1",observedAt:now,reason:"FIXTURE_IDENTITY_COLLISION"};changed++;
  }
 }
 return changed;
}
export function normalizeDirect(payload,league){
 if(!payload||!Array.isArray(payload.events)||!Array.isArray(payload.leagues)||payload.leagues.length!==1||payload.leagues[0].slug!==league)throw Error("DIRECT_LEAGUE_UNCONFIRMED");
 return payload.events.map(e=>{
  if(!id(e.id)||!Number.isFinite(Date.parse(e.date))||!Array.isArray(e.competitions)||e.competitions.length!==1)return null;
  const c=e.competitions[0],st=c.status?.type??e.status?.type;
  if(!Array.isArray(c.competitors)||c.competitors.length!==2||new Set(c.competitors.map(x=>x.homeAway)).size!==2||!c.competitors.every(x=>["home","away"].includes(x.homeAway)&&id(x.team?.id)&&x.team?.displayName)||c.competitors[0].team.id===c.competitors[1].team.id)return null;
  return {id:String(e.id),date:e.date,statusName:st?.name,statusDescription:st?.description,statusDetail:st?.detail,statusShortDetail:st?.shortDetail,completed:st?.completed===true,competitors:c.competitors.map(x=>({homeAway:x.homeAway,name:x.team.displayName,shortName:x.team.shortDisplayName,teamId:String(x.team.id),score:x.score,shootoutScore:x.shootoutScore,linescores:x.linescores}))};
 }).filter(Boolean);
}
export function matchDirect(r,events,at){
 const league=directLeague(r);if(!league)return {reason:"UNSUPPORTED"};
 const matches=events.filter(e=>Math.abs(Date.parse(e.date)-r.startMs)<=2*H&&["home","away"].every(s=>{const c=e.competitors.find(x=>x.homeAway===s);return c&&[c.name,c.shortName].some(n=>same(r[s],n,league,c.teamId));}));
 const ids=new Map();for(const e of matches){if(ids.has(e.id)&&JSON.stringify(ids.get(e.id))!==JSON.stringify(e))return {reason:"CONFLICTING_ID"};ids.set(e.id,e);}
 if(ids.size!==1)return {reason:ids.size?"AMBIGUOUS":"NO_EXACT_MATCH"};
 const e=[...ids.values()][0],identity={provider:"ESPN",id:e.id,scope:r.sport+":"+league,observedAt:at,evidence:"DIRECT_ESPN_EXACT_IDENTITY",sourceKickoffAt:Date.parse(e.date)};
 // Rewrite names only after independently matching BOTH teams, same orientation,
 // league and unique event; retain original provider evidence in report.
 const normalized={...e,competitors:e.competitors.map(x=>({...x,name:r[x.homeAway],shortName:r[x.homeAway]}))};
 const final=["STATUS_FULL_TIME","STATUS_FINAL"].includes(e.statusName)?parseEspnFinal({ok:true,league,events:[normalized]},r,{now:at,league}):{ok:false,waitReason:"DIRECT_REGULATION_FINAL_UNCONFIRMED"};
 return {identity,final,reason:final.ok?"FINAL":final.waitReason};
}
const ymd=x=>new Date(x).toISOString().slice(0,10).replace(/-/g,"");
export async function fetchDirectRange(league,start,end,{fetchFn=fetch}={}){
 const date=ymd(start);
 if(date!==ymd(end))throw Error("DIRECT_SINGLE_DAY_REQUIRED");
 const url="https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/scoreboard?"+new URLSearchParams({dates:date});
 const res=await fetchFn(url,{signal:AbortSignal.timeout(12000),cache:"no-store"});if(!res.ok)throw Error("DIRECT_HTTP_"+res.status);
 const p=await res.json(),events=normalizeDirect(p,league);
 if(p.events.length>=1000)throw Error("DIRECT_TRUNCATION");
 return {events,url,rawCount:p.events.length};
}
export function applyIdentityAndFinalPlan(state,proposals,at,mergeFinal){
 const before=identityAudit(state.records,at);
 const pmap=new Map(proposals.filter(x=>x.identity).map(x=>[x.key,x]));
 let staged={...state,records:state.records.map(r=>{
  const p=pmap.get(r.key);if(!p)return r;
  const old=retainedIdentity(r,at).filter(x=>x.provider===p.identity.provider&&x.scope===p.identity.scope);
  if(old.some(x=>x.id!==p.identity.id))return r; // existing conflicting source never overwritten
  if(old.some(x=>x.id===p.identity.id))return r;
  return {...r,independentIdentity:[...(r.independentIdentity??[]),p.identity]};
 })};
 const audit=identityAudit(staged.records,at);
 let settled=0,blocked=0,alreadyVerified=0;
 for(const p of proposals){if(!p.final?.ok)continue;const r=staged.records.find(x=>x.key===p.key);
  if(r?.verdict==="VERIFIED"){alreadyVerified++;continue;}
  if(!r||r.verdict!=="PENDING"||at-r.startMs<150*60000||!p.identity||audit.blocked.has(r.key)||!retainedIdentity(r,at).some(x=>x.provider===p.identity.provider&&x.scope===p.identity.scope&&x.id===p.identity.id)){blocked++;continue;}
  staged=mergeFinal(staged,r.key,p.final,at);if(staged.records.find(x=>x.key===p.key)?.verdict==="VERIFIED")settled++;
 }
 return {state:staged,settled,blocked,alreadyVerified,before:before.summary,after:identityAudit(staged.records,at).summary};
}
export async function auditDirect(state,at,{fetchFn=fetch,maxGroups=60,live=false,reviewLookbackDays=42}={}){
 const rows=state.records.filter(scope),groups=new Map();
 // Live lane bounded to 4 provider requests; review uses whole league ranges.
 for(const r of rows){
  if(!directLeague(r)||r.verdict!=="PENDING"||r.startMs<at-(live?42:Math.min(90,Math.max(42,Number.isFinite(reviewLookbackDays)?reviewLookbackDays:42)))*D||r.startMs>at+3*D)continue;
  if(live&&r.startMs<at&&r.lastIndependentAuditAt&&at-r.lastIndependentAuditAt<6*H)continue;
  if(live&&r.startMs>at&&(r.startMs-at>24*H||retainedIdentity(r,at).length>0||r.lastIndependentAuditAt&&at-r.lastIndependentAuditAt<H))continue;
  const k=directLeague(r),g=groups.get(k)??[];g.push(r);groups.set(k,g);
 }
 const tasks=[];
 for(const [league,g] of groups){
  const days=new Map();
  for(const r of g){
   // Provider local calendar can differ from UTC. Discovery only: exact
   // competition, both teams, orientation and original 2h match bound stay.
   const offsets=live?[([0,-1,1][(Number.isInteger(r.independentAuditPhase)?r.independentAuditPhase:0)%3])]:[0,-1,1];
   for(const offset of offsets){const k=ymd(r.startMs+offset*D),a=days.get(k)??[];a.push(r);days.set(k,a);}
  }
  for(const [date,g] of days)tasks.push({league,date,g});
 }
 const ordered=tasks.sort((a,b)=>Number(b.g.some(r=>r.startMs>at))-Number(a.g.some(r=>r.startMs>at))||Math.min(...a.g.map(r=>r.lastIndependentAuditAt??0))-Math.min(...b.g.map(r=>r.lastIndependentAuditAt??0))||b.g.length-a.g.length);
 const proposals=[],sources=[],errors=[],reasons={},attempted=new Set(),diagnostics=[];
 const eventsByLeague=new Map();
 const future=ordered.filter(x=>x.g.some(r=>r.startMs>at)),past=ordered.filter(x=>!x.g.some(r=>r.startMs>at));
 const reserved=live?[...future.slice(0,Math.ceil(maxGroups/2)),...past.slice(0,Math.floor(maxGroups/2))]:[];
 const selected=live?[...reserved,...ordered.filter(x=>!reserved.includes(x))].slice(0,maxGroups):ordered.slice(0,maxGroups);
 // Bounded 4-way discovery; query one UTC day only.
 for(let i=0;i<selected.length;i+=4)await Promise.all(selected.slice(i,i+4).map(async({league,date,g})=>{
  const day=Date.parse(date.slice(0,4)+"-"+date.slice(4,6)+"-"+date.slice(6)+"T00:00:00Z");
  try{
   const data=await fetchDirectRange(league,day,day,{fetchFn});
   sources.push({league,url:data.url,events:data.events.length,rawCount:data.rawCount,candidates:g.length});
   const a=eventsByLeague.get(league)??[];a.push(...data.events);eventsByLeague.set(league,a);
  }catch(e){errors.push({league,date,reason:String(e.message??e).slice(0,100)});}
  for(const r of g)attempted.add(r.key);
 }));
 for(const r of rows){
  const events=eventsByLeague.get(directLeague(r));if(!events)continue;
  const x=matchDirect(r,events,at);
  if(attempted.has(r.key)){
   reasons[x.reason]=(reasons[x.reason]??0)+1;
   if(!x.identity){
    const near=events.filter(e=>Math.abs(Date.parse(e.date)-r.startMs)<=2*H);
    const describe=e=>({id:e.id,date:e.date,status:e.statusName,home:e.competitors.find(c=>c.homeAway==="home"),away:e.competitors.find(c=>c.homeAway==="away")});
    const side=(e,s)=>{const c=e.competitors.find(c=>c.homeAway===s);return c&&[c.name,c.shortName].some(n=>same(r[s],n,directLeague(r),c.teamId));};
    const one=near.filter(e=>side(e,"home")!==side(e,"away"));
    const time=events.filter(e=>side(e,"home")&&side(e,"away"));
    diagnostics.push({key:r.key,league:r.league,home:r.home,away:r.away,startMs:r.startMs,reason:x.reason,nearCount:near.length,oneSide:one.slice(0,8).map(describe),bothOutside:time.slice(0,6).map(describe),near:near.slice(0,6).map(describe)});
   }
  }
  if(x.identity)proposals.push({key:r.key,...x});
 }
 return {proposals,sources,errors,reasons,attempted:[...attempted],diagnostics};
}

