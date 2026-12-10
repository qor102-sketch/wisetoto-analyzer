// Source inspection only. JFA match pages are a separate identity namespace.
// No finals or cross-provider team IDs inferred from aggregate or extra-time scores.
import {writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
const root="https://www.jfa.jp/match/emperorscup_2026/match_page/";
const strip=s=>s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").normalize("NFKC").replace(/\s+/g," ").trim();
const rows=[];
for(let n=73;n<=80;n++){
 const url=root+"m"+n+".html";
 try{
  const r=await fetch(url,{signal:AbortSignal.timeout(15000),cache:"no-store"});if(!r.ok)throw Error("HTTP_"+r.status);const h=await r.text(),s=strip(h),i=s.indexOf("［"+n+"］"),j=s.indexOf("["+n+"]"),k=Math.max(i,j);
  const tables=[...h.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x=>strip(x[1]))).filter(x=>x.length&&x.some(t=>/前半|後半|延長|PK|試合終了|合計/.test(t))).slice(0,12);
  const scoreBlocks=[...h.matchAll(/<[^>]+class=["'][^"']*(?:score|team_name|team-name|match_status|match-status)[^"']*["'][^>]*>[\s\S]{0,500}?<\//gi)].map(x=>strip(x[0])).filter(Boolean).slice(0,30);
  rows.push({n,url,sha256:createHash("sha256").update(h).digest("hex"),excerpt:k>=0?s.slice(k,k+1200):null,tables,scoreBlocks});
 }catch(e){rows.push({n,url,error:String(e.message??e)});}
}
writeFileSync(process.argv[2],JSON.stringify({schema:"jfa-source-probe-v1",retrievedAt:new Date().toISOString(),rows},null,2)+"\n");console.log("JFA_SOURCE_PROBE "+JSON.stringify(rows.map(r=>({n:r.n,error:r.error,sha256:r.sha256,excerpt:r.excerpt?.slice(0,400),tables:r.tables?.slice(0,5),scoreBlocks:r.scoreBlocks?.slice(0,10)}))));
