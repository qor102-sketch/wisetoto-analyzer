import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {auditLocal,validateSeason,fetchMlbSeason} from "./baseball-season-archive.mjs";
test("four complete actual KBO and NPB archives, including ties",()=>{
 const a=auditLocal();
 assert.deepEqual(a.map(x=>[x.league,x.season,x.rows,x.ties]),[["KBO",2025,720,22],["KBO",2026,720,17],["NPB",2025,858,23],["NPB",2026,858,16]]);
 assert.equal(a.reduce((n,x)=>n+x.rows,0),3156);
 assert.ok(a.every(x=>!x.trainingApproved));
});
test("reject duplicate, invalid score, and approval flag",()=>{
 const s=JSON.parse(readFileSync(new URL("./history/kbo-2025-season-review.json",import.meta.url),"utf8"));
 assert.throws(()=>validateSeason({...s,rows:[s.rows[0],s.rows[0],...s.rows.slice(2)]}),/ROW_IDENTITY/);
 assert.throws(()=>validateSeason({...s,rows:[[...s.rows[0].slice(0,5),-1,0],...s.rows.slice(1)]}),/ROW_IDENTITY/);
 assert.throws(()=>validateSeason({...s,trainingApproved:true}),/SEASON_METADATA/);
});
test("reject open or failed MLB source without fabricating rows",async()=>{
 await assert.rejects(fetchMlbSeason(2026,async()=>{throw Error("unexpected request")},()=>Date.parse("2026-04-01")),/CLOSED_SEASON_REQUIRED/);
 await assert.rejects(fetchMlbSeason(2025,async()=>({ok:false,status:429}),()=>Date.parse("2026-12-06")),/MLB_HTTP_429/);
 await assert.rejects(fetchMlbSeason(2025,async()=>({ok:true,json:async()=>({dates:[]})}),()=>Date.parse("2026-12-06")),/SEASON_METADATA/);
});
