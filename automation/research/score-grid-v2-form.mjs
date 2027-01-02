// Research-only date windows. Never changes the v1 official source path.
// A compact weekly range avoids the provider's large-range response cap.
// Each failed range is reported; bounded fallback never claims full coverage.
import {normalizeDirect,fetchDirectRange,directLeague} from "./fixture-integrity.mjs";
import {parseEspnFinal} from "./espn-fast-final.mjs";
import {buildIndependentForm} from "../official-form.mjs";
const D=86400000,M=60000,day=t=>new Date(t).toISOString().slice(0,10).replaceAll("-","");
export function weeklyWindows(from,to){
 const a=Math.floor(from/D)*D,b=Math.floor(to/D)*D,rows=[];
 for(let t=a;t<=b;t+=7*D)rows.push([t,Math.min(t+6*D,b)]);
 return rows;
}
export async function fetchV2Window(league,from,to,{fetchFn=fetch}={}){
 const windows=weeklyWindows(from,to),events=[],coverage=[],budget=110;let requests=0,halt=false;
 const range=async ([a,b])=>{
   requests++;const url="https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/scoreboard?"+new URLSearchParams({dates:day(a)+"-"+day(b)});
   try{const res=await fetchFn(url,{cache:"no-store",signal:AbortSignal.timeout(3500)});
    if(!res.ok)return {a,b,ok:false,reason:"HTTP_"+res.status};
    const raw=await res.json();if(!Array.isArray(raw.events)||raw.events.length>=100)return {a,b,ok:false,reason:"RANGE_CAP_OR_MALFORMED"};
    const normalized=normalizeDirect(raw,league);if(normalized.length!==raw.events.length)return {a,b,ok:false,reason:"RANGE_IDENTITY_FILTER"};
    return {a,b,ok:true,events:normalized,url,rawCount:raw.events.length};
   }catch(e){return {a,b,ok:false,reason:e.name==="TimeoutError"?"TIMEOUT":"NETWORK_OR_VALIDATION"};}
 };
 const record=(r,method)=>{const {events:e,...meta}=r;coverage.push({...meta,method});if(r.ok)events.push(...e);if(/HTTP_(403|429)/.test(r.reason??""))halt=true;};
 // Probe one weekly range. A provider explicitly rejecting the range format
 // gets a single-day plan rather than 13 identical unsupported requests.
 const first=await range(windows[0]);record(first,"WEEK_RANGE");
 if(!halt&&["HTTP_400","HTTP_404","HTTP_422"].includes(first.reason)){
  for(const [a,b] of windows.slice(1))coverage.push({a,b,ok:false,reason:"RANGE_UNSUPPORTED_AFTER_PROBE",method:"WEEK_RANGE_SKIPPED"});
 }else if(!halt){
  for(let i=1;i<windows.length&&!halt;i+=3)for(const r of await Promise.all(windows.slice(i,i+3).map(range)))record(r,"WEEK_RANGE");
 }
 const covered=new Set();for(const c of coverage.filter(x=>x.ok))for(let t=c.a;t<=c.b;t+=D)covered.add(t);
 const low=Math.floor(from/D)*D,high=Math.floor(to/D)*D;
 const missing=Array.from({length:(high-low)/D+1},(_,i)=>high-i*D).filter(t=>!covered.has(t));
 // All missing dates in bounded 90-day calendar, no weekday assumptions.
 // Stop after rate limit/denial; do not switch providers to escape controls.
 for(let i=0;i<missing.length&&requests<budget&&!halt;){
  const batch=missing.slice(i,i+Math.min(6,budget-requests));if(!batch.length)break;i+=batch.length;
  const results=await Promise.all(batch.map(async t=>{requests++;try{const r=await fetchDirectRange(league,t,t,{fetchFn:(u,o)=>fetchFn(u,{...o,signal:AbortSignal.timeout(3500)})});return {a:t,b:t,ok:true,events:r.events,url:r.url,rawCount:r.rawCount};}catch(e){return {a:t,b:t,ok:false,reason:String(e.message).slice(0,80)};}}));
  for(const r of results)record(r,"SINGLE_DAY");
 }
 const ids=new Map(),bad=new Set();for(const e of events){if(ids.has(e.id)&&JSON.stringify(ids.get(e.id))!==JSON.stringify(e))bad.add(e.id);ids.set(e.id,e);}
 const coveredDays=new Set();for(const c of coverage.filter(x=>x.ok))for(let t=c.a;t<=c.b;t+=D)coveredDays.add(t);
 return {events:[...ids.values()].filter(e=>!bad.has(e.id)),coverage,requests,requestedDays:Math.floor(to/D)-Math.floor(from/D)+1,coveredDays:coveredDays.size,conflicts:bad.size};
}
const side=(e,p)=>e.competitors.find(c=>c.homeAway===p);
function finalEvidence(e,league,observedAt){
 if(Date.parse(e.date)>observedAt-120*M||!e.completed)return null;
 const h=side(e,"home"),a=side(e,"away");
 const p=parseEspnFinal({ok:true,league,events:[e]},{sport:"축구",league,startMs:Date.parse(e.date),home:h.name,away:a.name},{now:observedAt,league});
 if(!p.ok||p.gameId!==e.id)return null;
 return {id:e.id,startMs:Date.parse(e.date),homeId:h.teamId,awayId:a.teamId,homeScore:p.result.homeScore,awayScore:p.result.awayScore,league};
}
// Opponent priors are strictly earlier than each historical match, never the
// match being adjusted or the target. At least three actual finals required.
export function opponentEvidence(form,events,observedAt,league){
 const finals=events.map(e=>finalEvidence(e,league,observedAt)).filter(Boolean),by=new Map(finals.map(x=>[x.id,x])),out={};
 for(const pos of ["home","away"]){
  out[pos]=form[pos].fixtures.map(f=>{
   const row=by.get(f.id);if(!row)return {fixtureId:f.id,prior:[]};
   const opp=f.teamSide==="home"?row.awayId:row.homeId;
   return {fixtureId:f.id,opponentId:opp,prior:finals.filter(x=>x.startMs<row.startMs&&x.startMs>=row.startMs-90*D&&(x.homeId===opp||x.awayId===opp)).sort((a,b)=>b.startMs-a.startMs).slice(0,5)};
  });
 }
 return out;
}
export async function acquireV2Forms(games,ledgerRows,{now=()=>Date.now(),fetchFn=fetch,cache=new Map(),horizonMs=null}={}){
 const began=now(),groups=new Map();for(const g of games){const l=directLeague(g),a=groups.get(l)??[];a.push(g);groups.set(l,a);}
 return (await Promise.all([...groups].map(async ([league,rows])=>{
  try{
   const finish=(horizonMs??Math.max(...rows.map(g=>g.startMs)))+D;
   // One scoped source acquisition per league per execution, with original receipt time.
   let q=cache.get(league);if(!q){q=fetchV2Window(league,began-90*D,finish,{fetchFn}).then(fetched=>({fetched,at:now()}));cache.set(league,q);}
   const {fetched,at}=await q;
   return rows.map(g=>{const row=buildIndependentForm(g,fetched.events,at,{ledgerRows,diagnosticOnly:true,researchOnly:true,cutoff:at});
    return {...row,game:g,sourceCoverage:{requestedDays:fetched.requestedDays,coveredDays:fetched.coveredDays,requests:fetched.requests,conflicts:fetched.conflicts,windows:fetched.coverage},
     competitionScope:league,competitionType:/cup|copa|uefa|afc|fifa/.test(league)?"CUP":"LEAGUE",
     opponents:row.research?opponentEvidence(row.research,fetched.events,at,league):null};});
  }catch(e){return rows.map(g=>({game:g,reason:"FORM_SOURCE_FAILURE",detail:String(e.message).slice(0,120)}));}
 }))).flat();
}
