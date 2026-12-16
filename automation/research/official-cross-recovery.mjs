// Narrow reviewed cross-source proofs; no fabricated or backdated identity.
import {directLeague,same,identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {mergeProviderFinal} from "./collect-first.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
import {createHash} from "node:crypto";
const M=60000,hash=s=>createHash("sha256").update(s).digest("hex");
const clean=s=>String(s).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&lt;/g,"<").replace(/&gt;/g,">").normalize("NFKC").replace(/\s+/g," ").trim(),norm=s=>clean(s).replace(/[^a-z0-9가-힣]/gi,"").toLowerCase();
const fifaUrl="https://www.fifa.com/en/tournaments/mens/intercontinentalcup/2026/articles/mamelodi-sundowns-palmeiras-reaction";
const kl1="https://www.kleague.com/news_view.do?orderBy=seq&page=2&seq=97022&viewOption=album",kl2="https://www.yna.co.kr/view/AKR20261212039400007";
export function fifaZero(r,p,html,now){
 if(r.sport!=="축구"||directLeague(r)!=="fifa.intercontinental_cup"||norm(r.home)!=="se파우메이라스"||norm(r.away)!=="마멜로디선다운스"||r.startMs!==Date.parse("2026-12-12T17:00:00Z")||now<r.startMs+150*M)return null;
 const h=p?.header,c=h?.competitions?.[0],id=String(h?.id??""),cs=c?.competitors;
 if(!/^\d+$/.test(id)||h?.competitions?.length!==1||Math.abs(Date.parse(c.date)-r.startMs)>120*M||!Number.isFinite(Date.parse(c.date))||!c.status?.type?.completed||!/PEN/i.test(c.status.type.name??"")||!Array.isArray(cs)||cs.length!==2||!["home","away"].every(side=>cs.filter(x=>x.homeAway===side&&[x.team?.displayName,x.team?.shortDisplayName].some(n=>same(r[side],n,directLeague(r),x.team?.id))).length===1))return null;
 if(!retainedIdentity(r,now).some(x=>x.provider==="ESPN"&&x.id===id))return null;
 const s=clean(html);
 if(!/FIFA Challenger Cup/i.test(s)||!/Mamelodi Sundowns/i.test(s)||!/Palmeiras/i.test(s)||!/0\s*[-−–]\s*0 draw that went the full 120 minutes/i.test(s)||!/Saturday 12 December at 20:00/i.test(s))return null;
 return {ok:true,finalConfirmed:true,source:"ESPN",gameId:id,sourceEvidence:"ESPN_ID_FIFA_OFFICIAL_ZERO_AFTER_120",result:{homeScore:0,awayScore:0},proof:{url:fifaUrl,sha256:hash(html)}};
}
const clubs=s=>({"광주":"g","광주fc":"g","서울e":"s","서울이랜드":"s","서울이랜드fc":"s"})[norm(s)];
export function kPlayoff(r,rows,html,now){
 const t1=Date.parse("2026-12-09T19:00:00+09:00"),t2=Date.parse("2026-12-12T14:00:00+09:00"),first=r.startMs===t1;
 if(r.sport!=="축구"||r.league!=="K리그 승강플레이오프"||![t1,t2].includes(r.startMs)||now<r.startMs+150*M||clubs(r.home)!==(first?"s":"g")||clubs(r.away)!==(first?"g":"s"))return null;
 const found=new Map();
 for(const g of rows){
  const day=String(g.gameDate??"").replaceAll(".","-"),clock=String(g.gameTime??""),t=Date.parse(day+"T"+clock+":00+09:00");
  if(!Number.isFinite(t)||Math.abs(t-r.startMs)>20*M||Number(g.year)!==2026||clubs(g.homeTeamName)!==clubs(r.home)||clubs(g.awayTeamName)!==clubs(r.away)||g.gameStatus!=="FE"||g.endYn!=="Y"||!["leagueName","leagueNm","meetName","meetNm","roundName","roundNm","gameTypeName","meetTypeName","leagueTypeName"].some(k=>/승강|promotion.*relegation/i.test(String(g[k]??"")))||![g.leagueId,g.meetSeq,g.gameId].every(v=>Number.isSafeInteger(Number(v))&&Number(v)>0))continue;
  if(g.homeGoal==null||g.awayGoal==null||Number(g.homeGoal)!==(first?1:2)||Number(g.awayGoal)!==1)continue;
  const id=[2026,g.leagueId,g.meetSeq,g.gameId].join("/");if(found.has(id)&&JSON.stringify(found.get(id))!==JSON.stringify(g))return null;found.set(id,g);
 }
 if(found.size!==1)return null;
 const text=clean(html);
 if(first?!(/지난 9일/.test(text)&&/1-1로 비기며/.test(text)&&/광주FC/.test(text)&&/서울 이랜드/.test(text)):!(/승강 플레이오프/.test(text)&&/2차전/.test(text)&&/광주FC\s*2\s*\(\s*0-0\s+1-1\s*<?연장>?\s*1-0\s+0-0\s*\)\s*1\s*서울 이랜드/.test(text)))return null;
 return {ok:true,finalConfirmed:true,source:"KLEAGUE",gameId:[...found.keys()][0],sourceEvidence:"KLEAGUE_PLAYOFF_REGULATION_CROSSCHECK",result:{homeScore:1,awayScore:1},proof:{url:first?kl1:kl2,sha256:hash(html)}};
}
async function fetchText(url,fetchFn){const r=await fetchFn(url,{signal:AbortSignal.timeout(12000),cache:"no-store"});if(!r.ok)throw Error("HTTP_"+r.status);return r.text();}
export async function recoverCross(state,now,{fetchFn=fetch}={}){
 let next=state;const audit=[],changes=[],a=identityAudit(state.records,now),candidates=state.records.filter(r=>r.verdict==="PENDING"&&!a.blocked.has(r.key)&&(r.league==="K리그 승강플레이오프"||r.league==="FIFA 인터컨티넨탈컵"&&r.startMs===Date.parse("2026-12-12T17:00:00Z")));
 let kRows=null;
 for(const r of candidates){let p=null;
  try{if(r.league==="FIFA 인터컨티넨탈컵"){
   const ids=retainedIdentity(r,now).filter(x=>x.provider==="ESPN");if(ids.length!==1){audit.push({key:r.key,reason:"ESPN_ID_UNCONFIRMED"});continue;}
   const s=await fetchFn("https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.intercontinental_cup/summary?event="+ids[0].id,{signal:AbortSignal.timeout(10000),cache:"no-store"});
   if(s.ok)p=fifaZero(r,await s.json(),await fetchText(fifaUrl,fetchFn),now);
  }else{
   if(!kRows){kRows=[];for(const leagueId of [1,2,3])try{const s=await fetchFn("https://www.kleague.com/getScheduleList.do",{method:"POST",headers:{"content-type":"application/json; charset=utf-8",accept:"application/json"},body:JSON.stringify({year:"2026",month:"12",leagueId}),signal:AbortSignal.timeout(9000)});if(s.ok){const v=await s.json(),g=v?.data??v;if(Array.isArray(g.scheduleList))kRows.push(...g.scheduleList);}}catch{}}
   p=kPlayoff(r,kRows,await fetchText(r.startMs===Date.parse("2026-12-09T19:00:00+09:00")?kl1:kl2,fetchFn),now);
  }}catch(e){audit.push({key:r.key,reason:String(e.message??e).slice(0,100)});continue;}
  audit.push({key:r.key,reason:p?"FINAL":"CROSS_PROOF_UNCONFIRMED",proof:p?.proof});
  if(!p)continue;
  const c=mergeProviderFinal(next,r.key,p,now),z=c.records.find(x=>x.key===r.key),b=identityAudit(c.records,now);
  if(!finalProof(z,now)||[...b.blocked].some(k=>!a.blocked.has(k)))continue;
  next=c;changes.push({key:r.key,league:r.league,home:r.home,away:r.away,source:p.source,gameId:p.gameId,newIdentity:!retainedIdentity(r,now).length&&!!retainedIdentity(z,now).length,newFinal:true,score:z.final,proof:p.proof});
 }
 return {state:next,changes,audit};
}
