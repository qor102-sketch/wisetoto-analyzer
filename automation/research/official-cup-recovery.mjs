// Source-owned, explicitly reviewed J.LEAGUE cup match URLs. No date-derived IDs.
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {mergeProviderFinal} from "./collect-first.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
import {createHash} from "node:crypto";
const M=60000,clean=s=>String(s).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").normalize("NFKC").replace(/\s+/g," ").trim(),norm=s=>clean(s).replace(/[^a-zA-Z0-9가-힣一-龯ぁ-んァ-ヶ]/g,"").toLowerCase();
const entries=[
 ["emperor","120901","2026-12-09","19:00","비셀 고베","시미즈 에스펄스","ヴィッセル神戸","清水エスパルス"],
 ["emperor","120902","2026-12-09","19:00","가시마 앤틀러스","세레소 오사카","鹿島アントラーズ","セレッソ大阪"],
 ["emperor","120903","2026-12-09","19:00","요코하마FC","FC도쿄","横浜FC","FC東京"],
 ["emperor","120904","2026-12-09","19:00","가와사키 프론탈레","요코하마 F마리노스","川崎フロンターレ","横浜F・マリノス"],
 ["emperor","120905","2026-12-09","18:30","FC마치다 젤비아","도쿄 베르디","FC町田ゼルビア","東京ヴェルディ"],
 ["emperor","120906","2026-12-09","19:00","가시와 레이솔","파지아노 오카야마","柏レイソル","ファジアーノ岡山"],
 ["emperor","120907","2026-12-09","19:00","교토 상가FC","산프레체 히로시마","京都サンガF.C.","サンフレッチェ広島"],
 ["emperor","120908","2026-12-09","18:00","감바 오사카","우라와 레드","ガンバ大阪","浦和レッズ"],
 ["leaguecup","111501","2026-11-15","14:00","FC마치다 젤비아","비셀 고베","FC町田ゼルビア","ヴィッセル神戸"],
 ["leaguecup","111502","2026-11-15","15:00","세레소 오사카","우라와 레드","セレッソ大阪","浦和レッズ"],
 ["leaguecup","111503","2026-11-15","15:00","가시마 앤틀러스","요코하마 F마리노스","鹿島アントラーズ","横浜F・マリノス"],
 ["leaguecup","111504","2026-11-15","17:00","가시와 레이솔","가와사키 프론탈레","柏レイソル","川崎フロンターレ"],
 ["leaguecup","102802","2026-10-28","19:00","나고야 그램퍼스","우라와 레드","名古屋グランパス","浦和レッズ"]
].map(([cup,id,day,clock,home,away,jh,ja])=>({cup,id,day,clock,home,away,jh,ja,url:"https://www.jleague.jp/match/"+cup+"/2026/"+id+"/live-commentary/"}));
export function entry(r){const g=entries.filter(e=>r.sport==="축구"&&r.league===(e.cup==="emperor"?"일본 FA컵":"일본 리그컵")&&norm(r.home)===norm(e.home)&&norm(r.away)===norm(e.away)&&Math.abs(r.startMs-Date.parse(e.day+"T"+e.clock+":00+09:00"))<=20*M);return g.length===1?g[0]:null;}
export function parseCup(html,r,now){
 const e=entry(r);if(!e||now<r.startMs+150*M||typeof html!=="string"||html.length<300||html.length>3000000)return {reason:"INPUT"};
 const title=clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]??""),competition=e.cup==="emperor"?"天皇杯":"ルヴァンカップ";
 if(!title.includes(competition)||!title.includes("試合結果")||!title.includes("2026年"+Number(e.day.slice(5,7))+"月"+Number(e.day.slice(8))+"日"))return {reason:"TITLE"};
 const s=clean(html),day=e.day.split("-").map(Number).join("/"),date=new RegExp(day.replaceAll("/","\\/")+"\\s*\\([^)]{1,8}\\)\\s*(\\d{1,2}:\\d{2})\\s*KO","g");
 const found=[...s.matchAll(date)];
 const heroes=[];
 for(const m of found){
  const actual=Date.parse(e.day+"T"+m[1].padStart(5,"0")+":00+09:00");
  if(!Number.isFinite(actual)||Math.abs(actual-r.startMs)>20*M)continue;
  const head=s.slice(m.index+m[0].length,m.index+m[0].length+420),i=head.indexOf("試合終了");
  if(i<0||i>180||!norm(head.slice(0,i)).includes(norm(e.jh)))continue;
  const q=head.slice(i+4).match(/^\s*(\d{1,2})\s*[-−–]\s*(\d{1,2})\s*(.{0,180})/);
  if(!q||Number(q[1])>20||Number(q[2])>20)continue;
  const tail=q[3],a=norm(tail),j=a.indexOf(norm(e.ja));
  if(j<0||j>30)continue;
  heroes.push({score:[Number(q[1]),Number(q[2])],extra:/延長|PK|AET|PEN/i.test(tail.slice(0,Math.max(0,tail.indexOf(e.ja)))),actual,offset:m.index});
 }
 if(heroes.length!==1)return {reason:"HERO",heroCount:heroes.length,head:found.length?s.slice(found[0].index,found[0].index+250):""};
 const h=heroes[0],body=s.slice(h.offset);
 // The commentary must contain explicit final and its score. Do not use
 // aggregate scores or the shootout as regulation.
 const finals=[...body.matchAll(/試合終了[。．]\s*(\d{1,2})\s*[-−–]\s*(\d{1,2})/g)].map(m=>[Number(m[1]),Number(m[2])]);
 if(!finals.some(v=>v[0]===h.score[0]&&v[1]===h.score[1]))return {reason:"COMMENTARY_FINAL",hero:h.score};
 const extra=h.extra||/延長(?:前半|後半)(?:開始|終了)|PK戦開始/.test(body);
 let score=h.score;
 if(extra){
  const reg=[...body.matchAll(/(?:^|[^長])後半終了[。．]\s*(\d{1,2})\s*[-−–]\s*(\d{1,2})/g)].map(m=>[Number(m[1]),Number(m[2])]);
  if(reg.length!==1||reg[0].some((v,i)=>v>h.score[i]))return {reason:"REGULATION_UNCONFIRMED",hero:h.score};
  score=reg[0];
 }
 return {ok:true,finalConfirmed:true,source:"JLEAGUE",gameId:e.cup==="emperor"?"emperor/2026/"+e.id:e.id,sourceEvidence:extra?"JLEAGUE_CUP_EXPLICIT_REGULATION_FINAL":"JLEAGUE_CUP_OFFICIAL_90MIN_FINAL",result:{homeScore:score[0],awayScore:score[1]},proof:{url:e.url,sha256:createHash("sha256").update(html).digest("hex"),actualKickoff:h.actual}};
}
export async function recoverCups(state,now,{fetchFn=fetch}={}){
 const before=identityAudit(state.records,now),targets=state.records.filter(r=>r.verdict==="PENDING"&&!before.blocked.has(r.key)&&entry(r)&&now>=r.startMs+150*M),changes=[],audit=[];
 let next=state;
 for(const r of targets){
  let p;try{const e=entry(r),res=await fetchFn(e.url,{signal:AbortSignal.timeout(12000),cache:"no-store",redirect:"error"});p=res.ok?parseCup(await res.text(),r,now):{reason:"HTTP_"+res.status};}catch(err){p={reason:"NETWORK"};}
  audit.push({key:r.key,reason:p.ok?"FINAL":p.reason,hero:p.hero,head:p.head,proof:p.proof});
  if(!p.ok)continue;
  const candidate=mergeProviderFinal(next,r.key,p,now),a=identityAudit(candidate.records,now),z=candidate.records.find(x=>x.key===r.key);
  if(!finalProof(z,now)||[...a.blocked].some(k=>!before.blocked.has(k)))continue;
  next=candidate;changes.push({key:r.key,league:r.league,home:r.home,away:r.away,source:p.source,gameId:p.gameId,newIdentity:!retainedIdentity(r,now).length&&!!retainedIdentity(z,now).length,newFinal:true,score:z.final,proof:p.proof});
 }
 return {state:next,changes,audit};
}
