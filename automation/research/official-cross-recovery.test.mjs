import test from "node:test";import assert from "node:assert/strict";
import {kPlayoff} from "./official-cross-recovery.mjs";
const startMs=Date.parse("2026-12-12T14:00:00+09:00"),now=startMs+4*3600000,r={sport:"축구",league:"K리그 승강플레이오프",home:"광주FC",away:"서울 이랜드",startMs};
const g={gameDate:"2026-12-12",gameTime:"14:00",year:2026,homeTeamName:"광주",awayTeamName:"서울E",gameStatus:"FE",endYn:"Y",leagueName:"승강 플레이오프",leagueId:3,meetSeq:2,gameId:4,homeGoal:2,awayGoal:1};
const h="승강 플레이오프 2차전 광주FC 2(0-0 1-1 &lt;연장&gt; 1-0 0-0)1 서울 이랜드";
test("official playoff identity and explicit regulation split, not extra-time winner",()=>{assert.deepEqual(kPlayoff(r,[g],h,now).result,{homeScore:1,awayScore:1});assert.equal(kPlayoff(r,[g],h.replace("1-1","2-1"),now),null);assert.equal(kPlayoff(r,[{...g,leagueName:"정규리그"}],h,now),null);assert.equal(kPlayoff(r,[g,{...g,gameId:5}],h,now),null);});
