import test from "node:test";import assert from "node:assert/strict";
import {parseMlbSchedule,fetchMlbHistory} from "./mlb-history-review.mjs";
const start="2026-05-01",end="2026-05-31",retrievedAt=Date.parse("2026-12-06T00:00:00Z");
const game={gamePk:1,gameType:"R",officialDate:"2026-05-05",gameDate:"2026-05-05T23:00:00Z",status:{abstractGameState:"Final",codedGameState:"F",detailedState:"Final"},teams:{home:{team:{id:1,name:"A"},score:5},away:{team:{id:2,name:"B"},score:2}}};
const payload=games=>({dates:[{games}]});
test("only unique decisive regular-season finals; exclude live and tied games",()=>{
 const a=parseMlbSchedule(payload([game,{...game,gamePk:2,status:{...game.status,detailedState:"In Progress"}},{...game,gamePk:3,gameType:"S"},{...game,gamePk:4,teams:{...game.teams,away:{...game.teams.away,score:5}}}]),{start,end,retrievedAt});
 assert.equal(a.rows.length,1);assert.equal(a.rejected,3);
 assert.equal(parseMlbSchedule(payload([game,game]),{start,end,retrievedAt}).rows.length,0);
});
test("bounded historic query produces review-only snapshot and fails on provider errors",async()=>{
 const a=await fetchMlbHistory({start,end,now:()=>retrievedAt,fetchFn:async u=>({ok:u.includes("sportId=1"),json:async()=>payload([game])})});
 assert.equal(a.rows.length,1);assert.equal(a.trainingApproved,false);assert.match(a.sha256,/^[a-f0-9]{64}$/);
 await assert.rejects(fetchMlbHistory({start,end,now:()=>retrievedAt,fetchFn:async()=>({ok:false,status:429})}),/MLB_HTTP_429/);
 await assert.rejects(fetchMlbHistory({start:"2026-01-01",end,now:()=>retrievedAt,fetchFn:async()=>{throw Error("no request")}}),/WINDOW_REQUIRED/);
});
