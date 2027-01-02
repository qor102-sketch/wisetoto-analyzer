// Collection scheduling only; v1 candidate math and locked records are unchanged.
import {directLeague} from "./fixture-integrity.mjs";
import {marketSnapshot} from "./score-grid-ledger.mjs";
import {sportName} from "../logic.mjs";
const M=60000;
export const MAX_FIXTURES=18, BATCH_SIZE=3, CAPTURE_BUDGET_MS=7*M;
export const normalizeGame=g=>({...g,sport:sportName(g.sport),startMs:Number(g.gameDateMs??Date.parse(g.gameDate))});
export function planScan(games,locks,now,{max=MAX_FIXTURES}={}){
 const rows=games.map(normalizeGame).filter(g=>g.sport==="축구"&&Number.isSafeInteger(g.startMs)&&g.startMs>now&&g.startMs-now<=6*60*M);
 const counts=new Map();for(const g of rows)counts.set(g.key,(counts.get(g.key)??0)+1);
 const observations=rows.map(g=>({g,reason:typeof g.key!=="string"||!g.key||counts.get(g.key)>1?"DUPLICATE_OR_INVALID_FEED_KEY":
  locks.some(l=>l.sourceFixtureId===g.key||l.startMs===g.startMs&&l.home===g.home&&l.away===g.away&&l.league===g.league)?"ALREADY_LOCKED":
  !directLeague(g)?"UNSUPPORTED_LEAGUE":g.startMs-now<65*M?"CUTOFF_ALREADY_PASSED":"ELIGIBLE"}));
 const ordered=observations.filter(x=>x.reason==="ELIGIBLE").sort((a,b)=>a.g.startMs-b.g.startMs||String(a.g.key).localeCompare(String(b.g.key)));
 for(const x of ordered.slice(max))x.reason="DEFERRED_RUN_CAP";
 const chosen=ordered.slice(0,max);
 return {observations,eligible:ordered.length,batches:Array.from({length:Math.ceil(chosen.length/BATCH_SIZE)},(_,i)=>chosen.slice(i*BATCH_SIZE,(i+1)*BATCH_SIZE))};
}
export function marketAudit(game,round){
 const supported=(game.markets??[]).filter(m=>m?.type==="moneyline"||m?.type==="handicap"&&m.homeBased===true&&Number.isInteger(m.line)&&m.line!==0&&Math.abs(m.line)<=5||
 m?.type==="total"&&Number.isFinite(m.line)&&m.line>=.5&&m.line<=9.5&&Number.isInteger(m.line-.5));
 const valid=supported.map(m=>marketSnapshot(m,round)).filter(Boolean),ids=(game.markets??[]).map(m=>m?.matchSeq).filter(Number.isSafeInteger);
 const conflict=new Set(ids).size!==ids.length||new Set(valid.map(m=>m.marketId)).size!==valid.length||new Set(valid.map(m=>m.sourceMarketId)).size!==valid.length;
 return {supported: supported.length,normal:valid.length,invalid:supported.length-valid.length,conflict};
}
export function formFailure(reason){
 const s=String(reason??"FORM_IDENTITY_MISSING");
 if(/TIMEOUT|TIME_LIMIT|ABORT/i.test(s))return "FORM_TIME_LIMIT";
 if(/HTTP|SOURCE|NETWORK|FETCH|THROTTLE|TRUNCATED/i.test(s))return "FORM_SOURCE_FAILURE";
 if(/LT5|INSUFFICIENT|SAMPLE/i.test(s))return "FORM_INSUFFICIENT";
 return s.includes("CUTOFF")?"CUTOFF_DURING_FORM":"FORM_IDENTITY_OR_SCOPE";
}
