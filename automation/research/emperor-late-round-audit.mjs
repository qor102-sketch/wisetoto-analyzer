// Read-only evidence audit for Emperor Cup #85-87. No ledger/settlement mutation.
import {createHash} from "node:crypto";
import fs from "node:fs";
import {pathToFileURL} from "node:url";
const M=60000;
const clean=s=>String(s).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").normalize("NFKC").replace(/\s+/g," ").trim();
const norm=s=>clean(s).replace(/[^a-zA-Z0-9가-힣一-龯ぁ-んァ-ヶ]/g,"").toLowerCase();
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const hash=s=>createHash("sha256").update(s).digest("hex");
export const LATE_EMPEROR=[
 [85,"2026-12-27","15:05","2026/122701","準決勝","가시마 앤틀러스","요코하마FC","鹿島アントラーズ","横浜FC"],
 [86,"2026-12-27","13:10","2026/122702","準決勝","가시와 레이솔","감바 오사카","柏レイソル","ガンバ大阪"],
 [87,"2027-01-01","13:45","2027/010101","決勝戦","가시마 앤틀러스","감바 오사카","鹿島アントラーズ","ガンバ大阪"]
].map(([number,day,clock,leagueId,stage,home,away,jh,ja])=>({number,day,clock,leagueId,stage,home,away,jh,ja,startMs:Date.parse(day+"T"+clock+":00+09:00"),
 jfaUrl:"https://www.jfa.jp/match/emperorscup_2026/match_page/m"+number+".html",
 jlUrl:"https://www.jleague.jp/match/emperor/"+leagueId+"/live-commentary/"}));
export function lateEntry(r){
 const a=LATE_EMPEROR.filter(e=>r.sport==="축구"&&r.league==="일본 FA컵"&&r.startMs===e.startMs&&norm(r.home)===norm(e.home)&&norm(r.away)===norm(e.away));
 return a.length===1?a[0]:null;
}
const reasonable=s=>typeof s==="string"&&s.length>=300&&s.length<=3000000;
const valid=s=>s.every(n=>Number.isInteger(n)&&n>=0&&n<=20);
export function parseLateJfa(html,r){
 const e=lateEntry(r);if(!e||!reasonable(html))return null;
 const title=clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]??"");
 if(!title.includes("天皇杯")||!title.includes("第106回")||!title.includes("試合情報")||!norm(title).includes(norm(e.jh+"vs"+e.ja)))return null;
 const [year,month,day]=e.day.split("-"),s=clean(html);
 const header=new RegExp("\\["+e.number+"\\]\\s*"+e.stage+"\\s*"+year+"年0?"+Number(month)+"月0?"+Number(day)+"日\\s*"+e.clock+"\\s*KickOff\\s+.{1,180}?\\s+公式記録\\s+","g");
 const matched=[...s.matchAll(header)];if(matched.length!==1)return null;
 const t=s.slice(matched[0].index+matched[0][0].length),j=esc(e.jh),a=esc(e.ja);
 const end=e.number===87?"(\\d{1,2})\\s+延前\\s+(\\d{1,2})\\s+(\\d{1,2})\\s+延後\\s+(\\d{1,2})\\s+(\\d{1,2})\\s+PK\\s+(\\d{1,2})\\s+":"";
 const re=new RegExp("^"+j+"\\s+(\\d{1,2})\\s+(\\d{1,2})\\s+前半\\s+(\\d{1,2})\\s+(\\d{1,2})\\s+後半\\s+(\\d{1,2})\\s+"+end+"(\\d{1,2})\\s+"+a+"(?=\\s|$)");
 const m=re.exec(t);if(!m)return null;
 const v=m.slice(1).map(Number);if(!valid(v))return null;
 const [ht,h1,a1,h2,a2]=v,at=v.at(-1),score=[h1+h2,a1+a2],extra=e.number===87?[v[5]+v[7],v[6]+v[8]]:null,pk=e.number===87?[v[9],v[10]]:null;
 if(ht!==score[0]+(extra?.[0]??0)||at!==score[1]+(extra?.[1]??0)||(!extra&&score[0]===score[1])||
    (extra&&(score[0]!==score[1]||ht!==at||pk[0]===pk[1])))return null;
 return {score,total:[ht,at],extra,pk,halves:[[h1,a1],[h2,a2]],sha256:hash(html)};
}
export function parseLateJleague(html,r,jfa){
 const e=lateEntry(r);if(!e||!jfa||!reasonable(html))return null;
 const title=clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]??""),[Y,m,d]=e.day.split("-").map(Number);
 if(!title.includes("天皇杯")||!title.includes("試合結果")||!title.includes(Y+"年"+m+"月"+d+"日"))return null;
 const s=clean(html),dates=[...s.matchAll(new RegExp(Y+"/"+m+"/"+d+"\\s*\\([^)]{1,8}\\)\\s*(\\d{1,2}:\\d{2})\\s*KO","g"))];
 const heroes=[];
 for(const match of dates){
  const actual=Date.parse(e.day+"T"+match[1].padStart(5,"0")+":00+09:00");
  if(Math.abs(actual-e.startMs)>20*M)continue;
  const head=s.slice(match.index+match[0].length,match.index+match[0].length+350),i=head.indexOf("試合終了");
  if(i<0||i>160||!norm(head.slice(0,i)).includes(norm(e.jh)))continue;
  const q=head.slice(i+4).match(/^\s*(\d{1,2})\s*[-−–]\s*(\d{1,2})\s*(.{0,150})/);
  if(!q||Number(q[1])!==jfa.total[0]||Number(q[2])!==jfa.total[1])continue;
  const tail=q[3],a=norm(tail),idx=a.indexOf(norm(e.ja));
  if(idx<0||idx>40)continue;
  if(jfa.pk&&!new RegExp(jfa.pk[0]+"\\s*PK\\s*"+jfa.pk[1]).test(tail.slice(0,Math.max(0,tail.indexOf(e.ja)))))continue;
  heroes.push({actual,offset:match.index});
 }
 if(heroes.length!==1)return null;
 const body=s.slice(heroes[0].offset),finals=[...body.matchAll(/試合終了[。．]\s*(\d{1,2})\s*[-−–]\s*(\d{1,2})/g)];
 if(!finals.some(x=>Number(x[1])===jfa.total[0]&&Number(x[2])===jfa.total[1]))return null;
 if(jfa.extra){
  // Explicit 90-minute scoreboard and commentary; never use shootout as goals.
  const z=new RegExp(esc(e.jh)+"\\s+"+jfa.score[0]+"\\s*[-−–]\\s*"+jfa.score[1]+"\\s+"+esc(e.ja)+"\\s+後半終了[。．]?\\s+後半終了[。．]");
  if(!z.test(body)||!body.includes("延長前半開始")||!body.includes("PK戦開始"))return null;
 }else if(/延長(?:前半|後半)(?:開始|終了)|PK戦開始/.test(body))return null;
 return {score:jfa.score,actualKickoff:heroes[0].actual,sha256:hash(html)};
}
export async function auditLateEmperor(history,{fetchFn=fetch,now=Date.now()}={}){
 const evidence=[];
 for(const e of LATE_EMPEROR){
  const rows=history.records.filter(r=>lateEntry(r)?.number===e.number);
  if(rows.length!==1||rows[0].status!=="PENDING"||now<e.startMs+180*M)throw Error("UNIQUE_PENDING_FIXTURE_REQUIRED_"+e.number);
  const r=rows[0],get=async url=>{const z=await fetchFn(url,{signal:AbortSignal.timeout(15000),cache:"no-store",redirect:"error"});if(!z.ok)throw Error("HTTP_"+z.status);return z.text();};
  const [jfaHtml,jlHtml]=await Promise.all([get(e.jfaUrl),get(e.jlUrl)]);
  const jfa=parseLateJfa(jfaHtml,r);if(!jfa)throw Error("JFA_PROOF_MISSING_"+e.number);
  const jl=parseLateJleague(jlHtml,r,jfa);if(!jl)throw Error("JLEAGUE_PROOF_MISSING_"+e.number);
  evidence.push({id:r.id,sourceGameId:"emperor/"+e.leagueId,matchNumber:e.number,startMs:r.startMs,home:r.home,away:r.away,score:jfa.score,
    extra:jfa.extra,pk:jfa.pk,jfa:{...jfa,url:e.jfaUrl},jl:{...jl,url:e.jlUrl},observedAt:Date.now(),readOnly:true});
 }
 return {evidence,settled:0,officialChanged:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const history=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
 console.log("EMPEROR_LATE_ROUNDS_READONLY",JSON.stringify(await auditLateEmperor(history)));
}
