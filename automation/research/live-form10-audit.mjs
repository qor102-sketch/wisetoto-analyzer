import fs from "node:fs";
import assert from "node:assert/strict";
import {liveFeed} from "../feed.mjs";
import {prepareResearchForm} from "../official-form.mjs";
import {sportName} from "../logic.mjs";
import {directLeague} from "./fixture-integrity.mjs";
const M=60000,raw=fs.readFileSync(process.argv[2],"utf8"),ledger=JSON.parse(raw);
const feed=await liveFeed("https://wisetoto-analyzer.vercel.app");
const observedAt=Date.now();
const candidates=feed.payload.games.map(g=>({...g,sport:sportName(g.sport),startMs:Number(g.startMs??g.gameDateMs??Date.parse(g.gameDate))}))
 .filter(g=>g.sport==="축구"&&g.startMs-observedAt>=75*M&&g.startMs-observedAt<=48*60*M&&directLeague(g))
 .sort((a,b)=>a.startMs-b.startMs);
const chosen=candidates.slice(0,1),out=await prepareResearchForm(chosen,ledger.records);
assert.equal(out.entries.length,0);assert.equal(fs.readFileSync(process.argv[2],"utf8"),raw);
const results=out.report.results.map(r=>({home:r.home,away:r.away,league:r.league,homeCount:r.homeCount,awayCount:r.awayCount,expansionStatus:r.expansionStatus,
 reason:r.reason,extraHistoryDaysAttempted:r.extraHistoryDaysAttempted,observedAt:r.research?.observedAt,startMs:r.research?.startMs,
 both5:!!(r.research?.home.last5&&r.research?.away.last5),both10:!!(r.research?.home.last10&&r.research?.away.last10)}));
assert.ok(results.every(r=>!r.observedAt||r.startMs-r.observedAt>=65*M));
console.log("LIVE_FORM10_RESEARCH_READONLY",JSON.stringify({eligible:candidates.length,selected:chosen.length,results,officialChanged:false,saved:0}));
