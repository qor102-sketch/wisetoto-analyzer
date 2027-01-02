import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import * as guard from "../WisetotoAnalyzer-LiveFree/src/lib/market-input-guard.mjs";
import {rankFrozenVector} from "./pipeline-audit.mjs";
const root=new URL("../",import.meta.url);
const source=path=>fs.readFileSync(new URL(path,root),"utf8");
const page=source("WisetotoAnalyzer-LiveFree/src/app/page.tsx");
const api=source("WisetotoAnalyzer-LiveFree/src/app/api/betman/route.ts");
const fn=(s,name)=>{
 const start=s.indexOf("function "+name+"(");
 assert.ok(start>=0,name);
 const end=s.indexOf("\n}",start);
 assert.ok(end>start,name);
 return s.slice(start,end+2);
};
const extract=(s,names,extra="")=>new Function(...Object.keys(guard),stripTypeScriptTypes(extra+"\n"+names.map(n=>fn(s,n)).join("\n"))+"\nreturn {"+names.join(",")+"};")(...Object.values(guard));
const x=extract(page,["marketNumber","fixtureTimeMs","scoreNumber","selectionLabel","selectionIdentity","bestSelection","fairMarketProbabilities","poissonPmf","soccerScoreGrid","settleBetmanHomeHandicap","settleBetmanMoneyline","calibrateModelProbability","normalizedPickToken","validateBacktestMarket"],"const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));");
const y=extract(api,["text","num","rowMatchSeq","rowOdds","marketType","getMarketLine"]);
test("missing lines and aliases never become zero; explicit numeric zero preserved",()=>{
 for(const v of [null,undefined,"","  ",false,[],{}]){assert.equal(y.num(v),null);assert.equal(x.marketNumber({line:v}),null);}
 assert.equal(y.num(0),0);assert.equal(x.marketNumber({line:0}),0);
 assert.equal(x.marketNumber({line:null,handicap:-1}),-1);
 assert.equal(y.getMarketLine({betNm:"언더오버",winHandi:null,loseHandi:"2.5"}),2.5);
 assert.equal(y.getMarketLine({betNm:"핸디캡",winHandi:null}),null);
 assert.equal(y.rowMatchSeq({matchSeq:null,gameSeq:123}),123);
 assert.equal(y.rowOdds({winAllot:null,homeAllot:1.88},"win"),1.88);
});
test("unknown fixture time or blank score cannot masquerade as epoch/0-0",()=>{
 for(const v of [null,undefined,"","  ",false])assert.ok(Number.isNaN(x.fixtureTimeMs({date:v})));
 assert.equal(x.scoreNumber("","  ",null),null);
 assert.equal(x.scoreNumber("",0),0);
 assert.equal(x.fixtureTimeMs({timestamp:1798330000}),1798330000000);
});
test("raw argmax cannot select a suspended or invalid odds row",()=>{
 const market={selections:[{side:"home",odds:null},{side:"draw",odds:3.5},{side:"away",odds:2.8}]};
 assert.equal(x.bestSelection(market,{home:50,draw:30,away:20}).identity,"draw");
});
test("complete vector ranks all outcomes, not only raw argmax; incomplete quotes fail closed",()=>{
 const raw={home:.40,draw:.35,away:.25},market={home:.30,draw:.45,away:.25};
 const v=rankFrozenVector(raw,market,.5);assert.equal(v.rawPick,"home");assert.equal(v.calibratedPick,"draw");
 assert.ok(Math.abs(Object.values(v.calibrated).reduce((a,b)=>a+b,0)-1)<1e-12);
 assert.equal(rankFrozenVector(raw,{home:.5,away:.5},.5),null);
 assert.equal(rankFrozenVector(raw,market,NaN),null);
});
test("Poisson grid, 1X2, signed handicap, total and parity agree with independent analytic checks",()=>{
 for(const [h,a] of [[.45,.45],[1.4,1.4],[2.75,.45],[2.75,2.75]]){
  const rows=x.soccerScoreGrid(h,a);const sum=rows.reduce((s,r)=>s+r.p,0);assert.ok(Math.abs(sum-1)<1e-12);
  const even=rows.filter(r=>(r.home+r.away)%2===0).reduce((s,r)=>s+r.p,0);assert.ok(Math.abs(even-(1+Math.exp(-2*(h+a)))/2)<2e-5);
  const under=rows.filter(r=>r.home+r.away<2.5).reduce((s,r)=>s+r.p,0);assert.ok(Math.abs(under-Math.exp(-(h+a))*(1+h+a+(h+a)**2/2))<2e-5);
  for(const line of [-2,-1,0,1,2]){const totals={home:0,draw:0,away:0};for(const r of rows)totals[x.settleBetmanHomeHandicap(r.home,r.away,line)]+=r.p;assert.ok(Math.abs(Object.values(totals).reduce((s,v)=>s+v,0)-1)<1e-12);}
 }
 assert.equal(x.settleBetmanHomeHandicap(2,1,-1),"draw");assert.equal(x.settleBetmanHomeHandicap(1,2,1),"draw");
 assert.equal(x.settleBetmanMoneyline(1,1),"draw");
});

test("legacy generic settlement compares canonical labels, never differing handicap lines",()=>{
 const truth={homeScore:0,awayScore:1}, pick={key:"a",market:"H -1",pick:"패"};
 assert.equal(x.validateBacktestMarket({type:"handicap",line:-1,betName:"핸디캡"},pick,truth).status,"HIT");
 assert.equal(x.validateBacktestMarket({type:"handicap",line:-1,betName:"핸디캡"},{...pick,pick:"원정 +2"},truth).status,"PENDING");
 assert.equal(x.validateBacktestMarket({type:"total",line:2.5,betName:"언더오버"},{...pick,market:"U/O 2.5",pick:"언더"},truth).status,"HIT");
});
