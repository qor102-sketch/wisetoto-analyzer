import test from "node:test";
import assert from "node:assert/strict";
import {parseCup,entry} from "./official-cup-recovery.mjs";
const startMs=Date.parse("2026-12-09T19:00:00+09:00"),now=startMs+4*3600000,r={sport:"축구",league:"일본 FA컵",home:"가시마 앤틀러스",away:"세레소 오사카",startMs};
const head="<title>鹿島 vs Ｃ大阪の試合結果・データ（天皇杯：2026年12月9日）</title><div>天皇杯 2026/12/9 (水) 19:00 KO ラウンド16 鹿島アントラーズ鹿島 試合終了 ";
const html=(score,tail)=>head+score+" セレッソ大阪Ｃ大阪 "+tail+" ".repeat(300)+"</div>";
test("official exact kickoff and explicit final score; extra time requires explicit regulation",()=>{
 assert.ok(entry(r));const a=parseCup(html("2 - 0","試合終了。２－０で鹿島が勝利"),r,now);
 assert.deepEqual(a.result,{homeScore:2,awayScore:0});
 assert.equal(parseCup(html("2 - 1","延長前半開始 試合終了。２－１で鹿島が勝利"),r,now).reason,"REGULATION_UNCONFIRMED");
 assert.deepEqual(parseCup(html("2 - 1","延長前半開始 後半終了。１－１ 試合終了。２－１で鹿島が勝利"),r,now).result,{homeScore:1,awayScore:1});
 assert.equal(parseCup(html("2 - 0","試合終了。２－０で鹿島が勝利"),{...r,startMs:startMs+3600000},now).reason,"INPUT");
});
