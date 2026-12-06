import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseCsv,matchNpbSchedule,matchPlayerRows,bullpenCoverage} from "./npb-player-identity.mjs";
const archive=JSON.parse(readFileSync(new URL("./history/npb-2025-season-review.json",import.meta.url),"utf8"));
const row=archive.rows[0],source={season:"2025",game_id:"test-id",game_date:row[2],home_team_name_en:archive.teams[row[3]],away_team_name_en:archive.teams[row[4]],home_team_id:"1",away_team_id:"2",home_score:String(row[5]),away_score:String(row[6])};
test("CSV supports quoted fields and rejects malformed width",()=>{
 assert.deepEqual(parseCsv('a,b\n"x,y",z\n'),[{a:"x,y",b:"z"}]);
 assert.throws(()=>parseCsv('a,b\nx\n'),/CSV_SHAPE/);
});
test("requires exact home/away, final score, date and nearby start; rejects duplicate source IDs",()=>{
 const m=matchNpbSchedule(archive,[source]);assert.equal(m.matches.length,1);assert.equal(m.matches[0].archive[0],row[0]);
 assert.equal(matchNpbSchedule(archive,[{...source,home_score:"99"}]).matches.length,0);
 assert.equal(matchNpbSchedule(archive,[{...source,game_date:"2025-01-01T00:00:00+09:00"}]).matches.length,0);
 assert.equal(matchNpbSchedule(archive,[source,source]).matches.length,0);
});
test("missing player boxscores are never zero bullpen usage",()=>{
 const a=bullpenCoverage(archive,[]);
 const affected=a.flatMap(x=>[x.home,x.away]).filter(x=>x.expectedGames>0);
 assert.ok(affected.length>0);assert.ok(affected.every(x=>x.complete===false&&x.reliefPitches===null));
 const m=matchNpbSchedule(archive,[source]).matches[0];
 assert.throws(()=>matchPlayerRows(m,[]),/PLAYER_GAME_IDENTITY/);
});
