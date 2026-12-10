import {writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
const urls=["https://npb.jp/apbc/","https://www.japan-baseball.jp/en/team/topteam/2026/apbc/overview.html","https://www.koreabaseball.com/Schedule/International/APBC/Main2026.aspx"];
const strip=x=>x.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").normalize("NFKC").replace(/\s+/g," ").trim();
async function get(url){const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("HTTP_"+r.status);return await r.text();}
function rows(html){return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>({cells:[...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x=>strip(x[1])),links:[...m[1].matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map(x=>x[1])})).filter(x=>x.cells.length);}
const report=[];
for(const url of urls){try{const html=await get(url);const r=rows(html).filter(x=>x.cells.some(c=>/11[\/月]|2026\/11|試合結果|Tokyo Dome|東京ドーム|도쿄돔|도쿄 돔/.test(c)));report.push({url,sha256:createHash("sha256").update(html).digest("hex"),rows:r.slice(0,50)});}catch(e){report.push({url,error:String(e.message??e)});}}
const npb=report[0],links=[...new Set((npb.rows??[]).flatMap(r=>r.links).filter(l=>/\/scores\/2026\/11\d{2}\/[a-z]+-[a-z]+-\d+\/(?:index\.html)?$/.test(l)))];
const details=[];
for(const l of links.slice(0,8)){const url=new URL(l,urls[0]).href;try{const html=await get(url);const text=strip(html);const i=text.indexOf("試合終了");details.push({url,sha256:createHash("sha256").update(html).digest("hex"),header:i>=0?text.slice(Math.max(0,i-180),i+150):null,tables:rows(html).filter(r=>r.cells.length>=7).slice(0,6)});}catch(e){details.push({url,error:String(e.message??e)});}}
const out={report,details};writeFileSync(process.argv[2],JSON.stringify(out,null,2)+"\n");console.log("APBC_OFFICIAL_PROBE "+JSON.stringify(out));
