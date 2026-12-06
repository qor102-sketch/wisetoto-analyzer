import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {inningsToOuts,battingMetrics,pitchingMetrics,scheduleFeatures,parseMlbBox,priorSeasonAllowed} from "./baseball-player-evidence.mjs";

test("baseball innings are outs, not decimal innings; missing fields are not zero",()=>{
 assert.equal(inningsToOuts("5.2"),17);
 assert.equal(inningsToOuts("5.3"),null);
 assert.equal(inningsToOuts(null),null);
 assert.equal(pitchingMetrics({inningsPitched:"5.2",earnedRuns:2,hits:4,baseOnBalls:2,strikeOuts:7}).era,3.176471);
 assert.equal(pitchingMetrics({inningsPitched:"5.2",earnedRuns:2,hits:4,baseOnBalls:2,strikeOuts:7}).whip,1.058824);
 assert.equal(pitchingMetrics({outs:0,earnedRuns:1}).era,null);
 assert.equal(battingMetrics({atBats:4,hits:2}).ops,null);
 const b=battingMetrics({atBats:4,hits:2,baseOnBalls:1,hitByPitch:0,sacFlies:0,doubles:1,triples:0,homeRuns:1});
 assert.equal(b.totalBases,6);assert.equal(b.ops,2.1);
});

test("real KBO/NPB schedules cover four seasons, no future or same-day evidence",()=>{
 let n=0;
 for(const league of ["kbo","npb"])for(const year of [2025,2026]){
  const s=JSON.parse(readFileSync(new URL("./history/"+league+"-"+year+"-season-review.json",import.meta.url),"utf8"));
  const result=scheduleFeatures(s);n+=result.rows.length;
  assert.equal(result.trainingApproved,false);assert.equal(result.historicalPublicationVerified,false);
  for(const row of result.rows){
   assert.equal(row.asOfMs,Date.parse(row.reportedStart)-65*60000);
   for(const side of [row.home,row.away]){
    if(side.previousGameDate!==null)assert.ok(side.previousGameDate<row.date);
    else assert.equal(side.offDaysBetween,null);
    assert.ok(side.gamesPrevious3CalendarDays<=side.gamesPrevious7CalendarDays);
    assert.ok(side.gamesPrevious7CalendarDays<=side.priorGames);
   }
  }
 }
 assert.equal(n,3156);
 assert.equal(priorSeasonAllowed(2025,2026),true);
 assert.equal(priorSeasonAllowed(2026,2026),false);
 assert.equal(priorSeasonAllowed(2026,2025),false);
});

test("boxscore identity and final score must match; postgame evidence cannot claim pregame",()=>{
 const player=(id,started)=>({person:{id,fullName:"Test player"},stats:{pitching:{gamesStarted:started,inningsPitched:"1.0",earnedRuns:0,hits:0,baseOnBalls:0,strikeOuts:1,numberOfPitches:12}}});
 const team=(id,score,starter,relief)=>({team:{id},teamStats:{batting:{runs:score}},pitchers:[starter,relief],players:{["ID"+starter]:player(starter,1),["ID"+relief]:player(relief,0)}});
 const row=["1","2025-06-01","2025-06-01T19:00:00Z",10,20,2,1];
 const box={teams:{home:team(10,2,101,102),away:team(20,1,201,202)}};
 const when=Date.parse("2025-06-05T00:00:00Z");
 const result=parseMlbBox(box,row,when);
 assert.equal(result.home.actualStarter.id,101);assert.equal(result.home.relief.pitches,12);
 assert.equal(result.availability,"POSTGAME_ONLY");assert.equal(result.historicalPregameLineupProven,false);
 assert.throws(()=>parseMlbBox(box,[...row.slice(0,5),3,1],when),/BOX_IDENTITY_OR_SCORE/);
 assert.throws(()=>parseMlbBox(box,row,Date.parse(row[2])),/BOX_NOT_HISTORICAL/);
});
