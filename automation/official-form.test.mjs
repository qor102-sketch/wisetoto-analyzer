import test from "node:test";
import assert from "node:assert/strict";
import {buildIndependentForm,prepareOfficialForm,fetchFormScoreboard,formDatePlan} from "./official-form.mjs";
const M=60000,D=86400000,now=Date.parse("2026-12-19T04:00:00Z"),start=now+30*M;
const game={sport:"축구",league:"호주 A리그",home:"멜버른 시티",away:"멜버른 빅토리",startMs:start};
const comp=(homeAway,name,teamId,score)=>({homeAway,name,shortName:name,teamId:String(teamId),score,linescores:[]});
const event=(id,t,h,a,hs=1,as=0,statusName="STATUS_FULL_TIME")=>({id:String(id),date:new Date(t).toISOString(),statusName,statusDescription:statusName==="STATUS_FULL_TIME"?"Full Time":"Scheduled",completed:statusName==="STATUS_FULL_TIME",competitors:[comp("home",h===1?"Melbourne City":h===2?"Melbourne Victory":"Opponent "+h,h,hs),comp("away",a===1?"Melbourne City":a===2?"Melbourne Victory":"Opponent "+a,a,as)]});
const target=event(100,start,1,2,0,0,"STATUS_SCHEDULED"),past=[];
for(let i=0;i<5;i++){past.push(event(200+i,now-(i+1)*D,1,30+i,2,1),event(300+i,now-(i+1)*D,40+i,2,0,1));}
test("exact provider team identity yields 5 real prior finals on both sides, no target score or provider ID pollution",()=>{
 const r=buildIndependentForm(game,[target,...past],now);
 assert.equal(r.reason,"FORM_READY");assert.equal(r.homeCount,5);assert.equal(r.awayCount,5);
 assert.equal(r.entry.recentSummary.home.form.scored,10);assert.equal(r.entry.recentSummary.away.form.scored,5);
 assert.equal(r.entry.recentSummary.home.form.wins,5);assert.equal(r.entry.recentSummary.away.fixtures[0].teamSide,"away");
 assert.ok([...r.entry.recentSummary.home.fixtures,...r.entry.recentSummary.away.fixtures].every(f=>f.id!=="100"&&Date.parse(f.startTime)<now));
 assert.equal(r.entry.recentSummary.home.teamId,undefined);
});
test("wrong kickoff, swapped teams, duplicate target event, less than five final results, extra time and hindsight fail closed",()=>{
 for(const [g,e] of [[{...game,startMs:start+M},[target,...past]],[{...game,home:game.away,away:game.home},[target,...past]],[game,[target,{...target,id:"999"},...past]],[game,[target,...past.slice(0,-1)]],[game,[target,...past.slice(0,-1),{...past.at(-1),statusName:"STATUS_FULL_TIME",statusDetail:"After penalties"}]]]){
  assert.equal(buildIndependentForm(g,e,now).entry,null);
 }
 assert.equal(buildIndependentForm(game,[target,...past],start+M).entry,null);
 assert.equal(buildIndependentForm(game,[target,...past],start+M,{diagnosticOnly:true,cutoff:now}).entry,null);
});
test("fetch validates exact league identity and rejects source truncation",async()=>{
 const raw={leagues:[{slug:"aus.1"}],events:[]};
 const f=async()=>({ok:true,json:async()=>raw});
 assert.deepEqual(await fetchFormScoreboard("aus.1",now-D,now,{fetchFn:f}),[]);
 await assert.rejects(()=>fetchFormScoreboard("jpn.1",now-D,now,{fetchFn:f}),/DIRECT_LEAGUE_UNCONFIRMED/);
 await assert.rejects(()=>fetchFormScoreboard("aus.1",now-100*D,now,{fetchFn:f}),/FORM_RANGE_OR_SCOPE/);
 const r=await prepareOfficialForm([game],[],{now:()=>now,fetchFn:async()=>({ok:false,status:503})});assert.equal(r.entries.length,0);assert.equal(r.report.results[0].reason,"FORM_HTTP_503");
});

test("provider 400 range fallback is bounded, uses exact dates and never invents a result",async()=>{
 const urls=[];
 const raw={leagues:[{slug:"aus.1"}],events:[]};
 const f=async url=>{urls.push(url);const date=new URL(url).searchParams.get("dates");return date.includes("-")?{ok:false,status:400}:{ok:true,json:async()=>raw};};
 const e=await fetchFormScoreboard("aus.1",now-90*D,now,{fetchFn:f,maxDays:8,knownDates:[now-2*D]});
 assert.deepEqual(e,[]);assert.equal(urls.length,9);
 assert.ok(urls.slice(1).every(u=>/^\d{8}$/.test(new URL(u).searchParams.get("dates"))));
 assert.equal(formDatePlan(now-90*D,now,[],8).length,8);
 await assert.rejects(()=>fetchFormScoreboard("aus.1",now-D,now,{fetchFn:async url=>({ok:false,status:new URL(url).searchParams.get("dates").includes("-")?400:429})}),/FORM_SOURCE_THROTTLED/);
});

test("sparse league expands nonrepeated historical days only after exact target matches; diagnostic never writes PRE",async()=>{
 const {expandedFormDatePlan}=await import("./official-form.mjs");
 const from=now-90*D,to=start+D,first=formDatePlan(from,to),extra=expandedFormDatePlan("aus.1",from,to,first);
 assert.equal(extra.length,36);assert.equal(new Set([...first,...extra]).size,60);
 const rawEvent=e=>({id:e.id,date:e.date,competitions:[{status:{type:{name:e.statusName,description:e.statusDescription,completed:e.completed}},competitors:e.competitors.map(c=>({homeAway:c.homeAway,team:{id:c.teamId,displayName:c.name},score:String(c.score)}))}]});
 const recent=extra.slice(0,5).map((t,i)=>[event(500+i,t+3600000,1,30+i),event(600+i,t+3600000,40+i,2)]).flat();
 const events=[target,...recent],urls=[];
 const f=async url=>{const d=new URL(url).searchParams.get("dates");urls.push(d);return d.includes("-")?{ok:false,status:400}:{ok:true,json:async()=>({leagues:[{slug:"aus.1"}],events:events.filter(e=>e.date.slice(0,10).replace(/-/g,"")===d).map(rawEvent)})};};
 const out=await prepareOfficialForm([game],[],{now:()=>now,fetchFn:f});
 assert.equal(out.report.results[0].expansionStatus,"EXPANDED");assert.equal(out.report.results[0].extraHistoryDaysAttempted,36);
 assert.equal(out.report.ready,1);assert.equal(out.entries.length,1);assert.equal(new Set(urls).size,urls.length);
 const replay=await prepareOfficialForm([game],[],{now:()=>start+M,fetchFn:f,diagnosticOnly:true});
 assert.equal(replay.entries.length,0);
});


test("research form expands five to ten without returning official entries, respects live cutoff",async()=>{
 const {prepareResearchForm,expandedFormDatePlan}=await import("./official-form.mjs");
 const live={...game,startMs:now+120*M},liveTarget=event(100,live.startMs,1,2,0,0,"STATUS_SCHEDULED");
 const from=now-90*D,to=live.startMs+D,first=formDatePlan(from,to),extra=expandedFormDatePlan("aus.1",from,to,first,[],36,true);
 const rawEvent=e=>({id:e.id,date:e.date,competitions:[{status:{type:{name:e.statusName,description:e.statusDescription,completed:e.completed}},competitors:e.competitors.map(c=>({homeAway:c.homeAway,team:{id:c.teamId,displayName:c.name},score:String(c.score)}))}]});
 const days=first.filter(t=>t<now-D).slice(0,5).concat(extra.filter(t=>t<now-D).slice(0,5));
 const more=days.flatMap((t,i)=>[event(700+i,t+3600000,i%2?30+i:1,i%2?1:30+i,2,1),event(800+i,t+3600000,i%2?2:50+i,i%2?50+i:2,1,0)]);
 const events=[liveTarget,...more],urls=[];
 const f=async url=>{const d=new URL(url).searchParams.get("dates");urls.push(d);return d.includes("-")?{ok:false,status:400}:{ok:true,json:async()=>({leagues:[{slug:"aus.1"}],events:events.filter(e=>e.date.slice(0,10).replace(/-/g,"")===d).map(rawEvent)})};};
 const res=await prepareResearchForm([live],[],{now:()=>now,fetchFn:f});
 assert.equal(res.entries.length,0);
 const x=res.report.results[0];assert.equal(x.expansionStatus,"EXPANDED");
 assert.equal(x.homeCount,10);assert.equal(x.awayCount,10);
 assert.equal(x.research.home.last5.played,5);assert.equal(x.research.home.last10.played,10);
 assert.equal(x.research.home.home.played,5);assert.equal(x.research.home.away.played,5);
 assert.equal(x.research.home.fixtures.every(r=>Date.parse(r.startTime)<=now-2*60*M),true);
 assert.equal(new Set(urls).size,urls.length);
 const late=await prepareResearchForm([live],[],{now:()=>live.startMs-64*M,fetchFn:()=>{throw Error("must not fetch");}});
 assert.equal(late.report.eligible,0);assert.equal(late.entries.length,0);
 assert.equal(buildIndependentForm(live,[liveTarget,...more],now,{researchOnly:true}).reason,"RESEARCH_CUTOFF_OR_MODE");
 assert.equal(buildIndependentForm(live,[liveTarget,...more],now,{researchOnly:true,diagnosticOnly:true,cutoff:now-M}).reason,"RESEARCH_CUTOFF_OR_MODE");
 assert.equal(buildIndependentForm(live,[{...liveTarget,completed:true},...more],now,{researchOnly:true,diagnosticOnly:true}).reason,"RESEARCH_TARGET_NOT_SCHEDULED");
 assert.equal(buildIndependentForm(live,[liveTarget,...more],live.startMs-64*M,{researchOnly:true,diagnosticOnly:true}).research,undefined);
 assert.equal(buildIndependentForm(live,[liveTarget,...more.slice(0,2)],now,{researchOnly:true,diagnosticOnly:true}).research.home.last5,null);
});
