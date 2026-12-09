import test from "node:test";
import assert from "node:assert/strict";
import {parseApbcSchedule,parseApbcDetail,isApbcFixture} from "./apbc-official-final.mjs";
const table=a=>"<table>"+a.map(r=>"<tr>"+r.map(c=>"<td>"+c+"</td>").join("")+"</tr>").join("")+"</table>";
const entries=[["12","12:00","Korea 7 - 8 Australia"],["12","19:00","Chinese Taipei 0 - 5 Japan"],["13","12:00","Australia 4 - 6 Chinese Taipei"],["13","19:00","Japan 9 - 5 Korea"],["14","12:00","Australia 1 - 16 Japan"],["14","19:00","Korea 6 - 4 Chinese Taipei"],["15","11:00","Chinese Taipei 4 - 6 Australia"],["15","19:00","Japan 5 - 1 Korea"]];
const sched="Asia Professional Baseball Championship 2026"+table(entries.map(([d,t,s])=>["11/"+d+"/2026 "+t,"Tokyo Dome",s]));
test("official schedule must contain exactly eight unique events",()=>{
 const a=parseApbcSchedule(sched);assert.equal(a.length,8);assert.equal(a[0].gameId,"1112/kor-aus-80");
 assert.throws(()=>parseApbcSchedule(sched.replace("Korea 7 - 8 Australia","Korea vs Australia")),/INCOMPLETE/);
 assert.throws(()=>parseApbcSchedule(sched.replace("Japan 5 - 1 Korea","Japan 5 - 5 Korea")),/SCORE_OR_ID/);
});
test("away-first official inning table reconciles the home-away schedule and explicit final",()=>{
 const e=parseApbcSchedule(sched)[0],header="2026年11月12日 東京ドーム アジアプロ野球チャンピオンシップ2026 韓国 vs オーストラリア 〖試合終了〗 ◇開始 12:00 ◇終了 15:37 ";
 const data=table([["","1","2","3","4","5","6","7","8","9","計","H","E"],["オーストラリア","8","0","0","0","0","0","0","0","0","8","9","0"],["韓国","7","0","0","0","0","0","0","0","0","7","8","0"]]);
 assert.deepEqual(parseApbcDetail(header+data,e).result,{homeScore:7,awayScore:8});
 assert.throws(()=>parseApbcDetail(header.replace("試合終了","試合中")+data,e),/FINAL_UNCONFIRMED/);
 assert.throws(()=>parseApbcDetail(header+data.replace("<td>オーストラリア</td><td>8</td>","<td>オーストラリア</td><td>9</td>"),e),/SUM_OR_SOURCE_CONFLICT/);
 assert.throws(()=>parseApbcDetail(header.replace("韓国 vs オーストラリア","オーストラリア vs 韓国")+data,e),/IDENTITY/);
 assert.equal(isApbcFixture({sport:"야구",league:"아시아 프로야구챔피언십",home:"한국",away:"호주",startMs:e.start}),true);
});
