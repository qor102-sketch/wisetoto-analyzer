// Read-only diagnostics. Stored quotes never become retroactive predictions.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const M=60000,D=86400000,F=Number.isFinite;
const validMarket=(m,s)=>{const sides=s==="축구"?["win","draw","lose"]:["win","lose"],c=m?.choices;return Array.isArray(c)&&c.length===sides.length&&new Set(c.map(x=>x.side)).size===sides.length&&c.every(x=>sides.includes(x.side)&&F(x.p)&&x.p>0&&x.p<1&&F(x.odds)&&x.odds>1)&&Math.abs(c.reduce((a,x)=>a+x.p,0)-1)<1e-5;};
export function lockGapAudit(state,now){
 const a=state.specificStartedAt,rows=[];
 if(!F(a))return {due:0,locked:0,missed:0,reasons:{},rows};
 for(const f of state.fixtures??[]){
  if(!["축구","야구"].includes(f.sport)||!F(f.startMs)||!F(f.firstSeenAt)||f.firstSeenAt>f.startMs-65*M||f.startMs-65*M<a||f.startMs-65*M>now||f.startMs>=a+28*D)continue;
  const c=f.specificV5,valid=c?.version==="sport-specific-v5"&&F(c.asOf)&&F(c.lockedAt)&&c.asOf>=a&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=f.startMs-65*M&&c.lockedAt<=now;
  const quotes=(f.snapshots??[]).filter(x=>F(x.at)&&x.at>=a&&x.at<=now&&validMarket(x.market,f.sport));
  const inWindow=quotes.filter(x=>f.startMs-x.at>=65*M&&f.startMs-x.at<=120*M),early=quotes.filter(x=>f.startMs-x.at>120*M&&f.startMs-x.at<=180*M);
  const reason=valid?"LOCKED":inWindow.length?"STORED_QUOTE_IN_STANDARD_WINDOW":early.length?"STORED_QUOTE_IN_EARLY_WINDOW_ONLY":quotes.some(x=>x.at<=f.startMs-65*M)?"NO_RETAINED_QUOTE_IN_65_180_WINDOW":"NO_RETAINED_VALID_PRE_CUTOFF_QUOTE";
  rows.push({id:f.id,sport:f.sport,league:f.league,home:f.home,away:f.away,startMs:f.startMs,firstSeenAt:f.firstSeenAt,reason,standardQuoteTimes:inWindow.map(x=>x.at),earlyQuoteTimes:early.map(x=>x.at),locked:!!valid});
 }
 const reasons={};for(const r of rows)reasons[r.reason]=(reasons[r.reason]??0)+1;
 return {cutoffMinutes:65,due:rows.length,locked:rows.filter(r=>r.locked).length,missed:rows.filter(r=>!r.locked).length,reasons,rows,note:"Stored odds have a 30-minute cadence and bounded retention. Missing quotes do not prove a feed outage; available quotes do not prove a runner completed before deadline. No lock is created."};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const raw=readFileSync(process.argv[2]),s=JSON.parse(raw),a=lockGapAudit(s,Date.now());writeFileSync(process.argv[3],JSON.stringify({inputSha256:createHash("sha256").update(raw).digest("hex"),...a},null,2)+"\n");console.log("LOCK_GAP_REVIEW "+JSON.stringify({...a,rows:undefined}));}
