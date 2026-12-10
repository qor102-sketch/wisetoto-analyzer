// Official APBC 2026, source schedule plus individual NPB boxscore.
import {createHash} from "node:crypto";
import {scorePlausibility} from "../../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs";
const scheduleUrl="https://www.japan-baseball.jp/en/team/topteam/2026/apbc/overview.html";
const npb="https://npb.jp/scores/2026/";
const paths=["1112/kor-aus-80","1112/tpe-jpn-80","1113/aus-tpe-80","1113/jpn-kor-80","1114/aus-jpn-80","1114/kor-tpe-80","1115/tpe-aus-93","1115/jpn-kor-95"];
const codes={Korea:"kor",Australia:"aus","Chinese Taipei":"tpe",Japan:"jpn"};
const ko={"한국":"kor","일본":"jpn","대만":"tpe","호주":"aus"};
const jp={"韓国":"kor","韓国韓国":"kor","日本":"jpn","日本日本":"jpn","オーストラリア":"aus","オーストラリアオーストラリア":"aus","チャイニーズ・タイペイ":"tpe","チャイニーズ・タイペイC.タイペイ":"tpe","C.タイペイ":"tpe"};
const clean=x=>x.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").normalize("NFKC").replace(/\s+/g," ").trim();
const rows=html=>[...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x=>clean(x[1])));
const hash=s=>createHash("sha256").update(s).digest("hex");
export function isApbcFixture(r){return r.sport==="야구"&&r.league==="아시아 프로야구챔피언십"&&!!ko[r.home]&&!!ko[r.away]&&Number.isFinite(r.startMs)&&new Date(r.startMs+9*3600000).toISOString().slice(0,10)>="2026-11-12"&&new Date(r.startMs+9*3600000).toISOString().slice(0,10)<="2026-11-15";}
export function parseApbcSchedule(html){
 if(!clean(html).includes("Asia Professional Baseball Championship 2026"))throw Error("APBC_COMPETITION_UNCONFIRMED");
 const out=[];
 for(const r of rows(html)){
  if(r.length!==3||r[1]!=="Tokyo Dome")continue;
  const t=/^11\/(1[2-5])\/2026 (\d{2}:\d{2})$/.exec(r[0]),m=/^(Korea|Japan|Australia|Chinese Taipei) (\d+) - (\d+) (Korea|Japan|Australia|Chinese Taipei)$/.exec(r[2]);
  if(!t||!m)continue;
  const h=codes[m[1]],a=codes[m[4]],path=paths.find(p=>p.startsWith("11"+t[1]+"/"+h+"-"+a+"-"));
  if(!path||!scorePlausibility("야구",Number(m[2]),Number(m[3])).ok||m[2]===m[3])throw Error("APBC_SCHEDULE_SCORE_OR_ID");
  out.push({gameId:path,home:h,away:a,homeScore:Number(m[2]),awayScore:Number(m[3]),start:Date.parse("2026-11-"+t[1]+"T"+t[2]+":00+09:00"),day:t[1],url:npb+path+"/index.html"});
 }
 if(out.length!==8||new Set(out.map(x=>x.gameId)).size!==8)throw Error("APBC_INCOMPLETE_SCHEDULE");
 return out;
}
export function parseApbcDetail(html,e){
 const text=clean(html),name=Object.keys(jp).filter(x=>["韓国","日本","オーストラリア","チャイニーズ・タイペイ"].includes(x)),h=name.find(x=>jp[x]===e.home),a=name.find(x=>jp[x]===e.away);
 if(!text.includes("アジアプロ野球チャンピオンシップ2026")||!text.includes("2026年11月"+e.day+"日")||!text.includes(h+" vs "+a)||!text.includes("東京ドーム"))throw Error("APBC_DETAIL_IDENTITY");
 const t=/(?:試合終了|規定によりコールドゲーム)\s*\S?\s*◇?\s*開始\s*(\d{1,2}:\d{2})\s*◇?\s*終了\s*(\d{1,2}:\d{2})/.exec(text);
 if(!t)throw Error("APBC_FINAL_UNCONFIRMED");
 const actual=Date.parse("2026-11-"+e.day+"T"+t[1].padStart(5,"0")+":00+09:00");
 if(!Number.isFinite(actual)||Math.abs(actual-e.start)>15*60000)throw Error("APBC_ACTUAL_START_UNCONFIRMED");
 const rs=rows(html),matches=[];
 for(let i=0;i<rs.length-2;i++){
  const head=rs[i],total=head.indexOf("計");if(total<8||head[total+1]!=="H"||head[total+2]!=="E")continue;
  const pair=rs.slice(i+1,i+3);if(pair.length!==2||pair[0].length!==head.length||pair[1].length!==head.length)continue;
  if(jp[pair[0][0].replace(/\s/g,"")]!==e.away||jp[pair[1][0].replace(/\s/g,"")]!==e.home)continue;
  const sum=row=>{const cells=row.slice(1,total);if(cells.some(x=>!/^\d+$|^x$|^X$|^$/.test(x))||!/^\d+$/.test(row[total]))return null;const n=cells.reduce((s,x)=>s+(/^\d+$/.test(x)?Number(x):0),0);return n===Number(row[total])?n:null;};
  matches.push({awayScore:sum(pair[0]),homeScore:sum(pair[1])});
 }
 if(matches.length!==1||matches[0].homeScore!==e.homeScore||matches[0].awayScore!==e.awayScore)throw Error("APBC_INNING_SUM_OR_SOURCE_CONFLICT");
 return {ok:true,finalConfirmed:true,source:"NPB_APBC",gameId:e.gameId,sourceEvidence:text.includes("規定によりコールドゲーム")?"NPB_APBC_OFFICIAL_MERCY_FINAL":"NPB_APBC_OFFICIAL_BOX_FINAL",result:{homeScore:e.homeScore,awayScore:e.awayScore},proof:{scheduleUrl,detailUrl:e.url,detailSha256:hash(html),actualStart:actual,scheduledStart:e.start}};
}
async function get(url,fetchFn){const r=await fetchFn(url,{signal:AbortSignal.timeout(15000),cache:"no-store"});if(!r.ok)throw Error("APBC_HTTP_"+r.status);return await r.text();}
export async function reviewApbc(state,now,{fetchFn=fetch,max=8}={}){
 const rows=state.records.filter(r=>isApbcFixture(r)&&r.verdict==="PENDING"&&now-r.startMs>=240*60000);
 if(!rows.length)return {proposals:[],errors:[],requests:0};
 let requests=1,events;try{events=parseApbcSchedule(await get(scheduleUrl,fetchFn));}catch(e){return {proposals:[],errors:[String(e.message??e)],requests};}
 const proposals=[],errors=[];
 for(const r of rows.slice(0,max)){
  const match=events.filter(e=>e.home===ko[r.home]&&e.away===ko[r.away]&&e.start===r.startMs);
  if(match.length!==1||state.records.filter(x=>isApbcFixture(x)&&x.startMs===r.startMs&&x.home===r.home&&x.away===r.away).length!==1){errors.push({key:r.key,reason:"APBC_LEDGER_IDENTITY_UNCONFIRMED"});continue;}
  try{requests++;const p=parseApbcDetail(await get(match[0].url,fetchFn),match[0]);proposals.push({key:r.key,final:p});}catch(e){errors.push({key:r.key,reason:String(e.message??e)});}
 }
 return {proposals,errors,requests};
}
