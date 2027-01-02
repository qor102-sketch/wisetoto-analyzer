import test from "node:test";
import assert from "node:assert/strict";
import {LATE_EMPEROR,parseLateJfa,parseLateJleague,auditLateEmperor} from "./emperor-late-round-audit.mjs";
const games=LATE_EMPEROR.map(e=>({...e,sport:"축구",league:"일본 FA컵",id:"original-"+e.number,status:"PENDING"}));
function fixture(e){
 const [h1,a1,h2,a2]=e.number===85?[0,0,1,0]:e.number===86?[0,2,1,1]:[0,0,0,0],h=h1+h2,a=a1+a2;
 const [y,m,d]=e.day.split("-"),extra=e.number===87;
 const jfa="<title>"+e.jh+" vs "+e.ja+" 試合情報 天皇杯 JFA 第106回</title><div>["+e.number+"] "+e.stage+" "+y+"年"+m+"月"+d+"日 "+e.clock+" KickOff 会場 公式記録 "+e.jh+" "+h+" "+h1+" 前半 "+a1+" "+h2+" 後半 "+a2+" "+(extra?"0 延前 0 0 延後 0 4 PK 3 ":"")+a+" "+e.ja+" "+ " ".repeat(400)+"</div>";
 const jl="<title>試合結果（天皇杯："+y+"年"+Number(m)+"月"+Number(d)+"日）</title><div>"+y+"/"+Number(m)+"/"+Number(d)+" (日) "+(e.number===85?"15:07":e.clock)+" KO "+e.stage+" "+e.jh+" 試合終了 "+h+" - "+a+" "+(extra?"4 PK 3 ":"")+e.ja+" 試合終了。"+h+"－"+a+(extra?"（PK4－3） PK戦開始 延長前半開始 "+e.jh+" 0 - 0 "+e.ja+" 後半終了 後半終了。スコアレスで延長戦に突入する":"で終了")+" ".repeat(400)+"</div>";
 return {jfa,jl,score:[h,a]};
}
test("all three exact source identities; final halves and PK separated",()=>{
 for(const g of games){const f=fixture(g),p=parseLateJfa(f.jfa,g);assert.deepEqual(p.score,f.score);assert.deepEqual(parseLateJleague(f.jl,g,p).score,f.score);assert.equal(parseLateJfa(f.jfa,{...g,startMs:g.startMs+60000}),null);}
 const g=games[2],f=fixture(g),p=parseLateJfa(f.jfa,g);assert.deepEqual(p.pk,[4,3]);assert.deepEqual(p.extra,[0,0]);assert.equal(parseLateJleague(f.jl.replace("後半終了。スコアレス","不明"),g,p),null);assert.equal(parseLateJfa(f.jfa.replace("4 PK 3","4 PK 4"),g),null);
});
test("read-only audit rejects duplicates and returns no settlement",async()=>{
 const history={records:games},before=JSON.stringify(history),now=games[2].startMs+4*3600000;
 const fetchFn=async url=>{const g=games.find(e=>e.jfaUrl===url||e.jlUrl===url);const f=fixture(g);return{ok:true,text:async()=>url===g.jfaUrl?f.jfa:f.jl};};
 const out=await auditLateEmperor(history,{now,fetchFn});assert.equal(out.evidence.length,3);assert.equal(out.settled,0);assert.equal(JSON.stringify(history),before);
 await assert.rejects(()=>auditLateEmperor({records:[...games,games[0]]},{now,fetchFn}),/UNIQUE_PENDING/);
});
