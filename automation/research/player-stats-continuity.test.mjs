import test from "node:test";
import assert from "node:assert/strict";
import {clockMinute,substitutionEvidence} from "./player-identity-minutes.mjs";
import {adjust,fitContinuity} from "./lineup-continuity-replay.mjs";
const stats=[{name:"appearances",value:1},{name:"redCards",value:0}];
test("clock labels and normalized regulation estimates remain separate from exact minutes",()=>{
 assert.equal(clockMinute("45+3'"),48);assert.equal(clockMinute("90+5"),95);assert.equal(clockMinute("TBD"),null);
 const p={starter:true,subbedIn:false,subbedOut:true,stats,plays:[{substitution:true,clock:{displayValue:"65'"}}]};
 assert.deepEqual(substitutionEvidence(p),{enter:null,exit:65,regulationMinutesProxy:65});
 assert.equal(substitutionEvidence({...p,plays:[]}).regulationMinutesProxy,null);
 assert.equal(substitutionEvidence({...p,stats:[{name:"appearances",value:1}]}).regulationMinutesProxy,null);
 assert.equal(substitutionEvidence({...p,subbedOut:false,plays:[]}).regulationMinutesProxy,90);
});
test("continuity adjustment preserves normalization and rejects future training evidence",()=>{
 const market={win:.5,draw:.25,lose:.25},t=Date.UTC(2026,11,12),D=86400000,M=60000,r={market,x:[.2,.8,-.2],y:"win",startMs:t-4*D,asOf:t-4*D-100*M,verifiedAt:t-3*D};
 const f=fitContinuity([r,{...r,verifiedAt:t+1},{...r,asOf:r.startMs-64*M}],t,2);
 assert.equal(f.n,1);assert.equal(f.reason,"INSUFFICIENT_TRAIN");
 const p=adjust(market,r.x,[0,0,0]);assert.ok(Math.abs(p.win-market.win)<1e-12);
 const q=adjust(market,r.x,[.1,.3,-.1]);assert.ok(Math.abs(Object.values(q).reduce((a,b)=>a+b,0)-1)<1e-12);
});
