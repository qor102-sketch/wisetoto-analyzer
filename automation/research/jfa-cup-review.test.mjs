import test from "node:test";
import assert from "node:assert/strict";
import {parseOfficialCup,linkCup} from "./jfa-cup-review.mjs";
const knownAt=Date.parse("2026-12-10T08:41:35Z");
const row={n:73,url:"https://www.jfa.jp/match/emperorscup_2026/match_page/m73.html",sha256:"a".repeat(64),excerpt:"[73]ラウンド16 2026年12月09日 19:00 KickOff ノエビアスタジアム神戸 公式記録 ヴィッセル神戸 1 1 前半 1 0 後半 0 0 延前 0 0 延後 0 2 PK 3 1 清水エスパルス (J1) ヴィッセル神戸 (J1) 清水エスパルス"};
const archive=[{competition:"jpn.1",home:"7477",homeName:"Vissel Kobe",away:"7104",awayName:"Shimizu S-Pulse"}];
test("regulation tie not penalty winner; independently witnessed team IDs",()=>{
 const p=parseOfficialCup(row,archive,knownAt);assert.equal(p.hs,1);assert.equal(p.as,1);assert.equal(p.homeId,"7477");assert.deepEqual(p.penalties,{home:2,away:3});
 assert.equal(parseOfficialCup(row,[],knownAt).homeId,null);
 assert.equal(linkCup(p,[{key:"a",sport:"축구",league:"일본 FA컵",startMs:p.startMs,home:"비셀 고베",away:"시미즈 에스펄스",verdict:"PENDING"}]).status,"PENDING_REGULATION_EVIDENCE");
 assert.equal(linkCup(p,[{key:"a",sport:"축구",league:"일본 FA컵",startMs:p.startMs,home:"비셀 고베",away:"시미즈 에스펄스",verdict:"VERIFIED",final:{homeScore:2,awayScore:3}}]).status,"EXISTING_RESULT_CONFLICT");
});
test("reject conflicting score sums, early timestamp or source path",()=>{
 assert.throws(()=>parseOfficialCup({...row,excerpt:row.excerpt.replace("1 1 前半","3 1 前半")},archive,knownAt),/SUM/);
 assert.throws(()=>parseOfficialCup(row,archive,Date.parse("2026-12-09T10:00Z")),/WINDOW/);
 assert.throws(()=>parseOfficialCup({...row,url:"https://example.com"},archive,knownAt),/PROVENANCE/);
});
