// Read-only replay of retained schedule identity and a strictly verified French cup result.
import {identityAudit,markResearchIdentityQuarantine,directLeague,fetchDirectRange,matchDirect,applyIdentityAndFinalPlan} from "./fixture-integrity.mjs";
import {lookupCupFinal} from "./espn-cup-regulation.mjs";
import {mergeProviderFinal} from "./collect-first.mjs";
const D=86400000;
export async function auditScheduleIdentity(ledger,research,at,{fetchFn=fetch}={}){
 const before=JSON.stringify([ledger,research]),audit=identityAudit(ledger.records,at),fixtures=structuredClone(research.fixtures);
 const newlyMarked=markResearchIdentityQuarantine(fixtures,ledger.records,at);
 const held=fixtures.filter(f=>f.identityQuarantine);
 // Check every original research field, including all frozen locks, not just a sample.
 for(let i=0;i<fixtures.length;i++){
  const {identityQuarantine,...rest}=fixtures[i],{identityQuarantine:prior,...original}=research.fixtures[i];
  if(JSON.stringify(rest)!==JSON.stringify(original))throw Error("RESEARCH_EVIDENCE_MUTATED");
 }
 const target=ledger.records.find(r=>r.key==="축구|1797613200000|ogc니스|툴루즈");
 let cup={status:"TARGET_NOT_PRESENT"};
 if(target){
  const league=directLeague(target),events=[],errors=[];
  for(const offset of [-1,0,1]){
   const day=target.startMs+offset*D;
   try{events.push(...(await fetchDirectRange(league,day,day,{fetchFn})).events);}
   catch(e){errors.push(String(e.message??e).slice(0,120));}
  }
  cup={status:"DIRECT_MATCH_UNCONFIRMED",league,errors,ledgerVerdict:target.verdict};
  // A partial calendar cannot certify uniqueness across the permitted window.
  if(!errors.length){
   const match=matchDirect(target,events,at);
   cup={...cup,status:match.reason};
   if(match.identity){
    const stage=applyIdentityAndFinalPlan(ledger,[{key:target.key,identity:match.identity,final:null}],at,mergeProviderFinal);
    const r=stage.state.records.find(x=>x.key===target.key);
    const result=await lookupCupFinal(r,stage.state.records,at,{fetchFn});
    cup={...cup,eventId:match.identity.id,status:result.ok?"REGULATION_CONFIRMED":result.waitReason,proof:result.sourceEvidence??null,regulation:result.result??null};
    if(result.ok){
     const simulated=mergeProviderFinal(stage.state,r.key,result,at);
     cup.simulatedVerdict=simulated.records.find(x=>x.key===target.key).verdict;
    }
   }
  }
 }
 if(before!==JSON.stringify([ledger,research]))throw Error("INPUT_MUTATED");
 return {identity:audit.summary,scheduleVariants:audit.scheduleVariants,newlyMarked,held:held.length,heldWithTruth:held.filter(f=>f.truth).length,originalEvidencePreserved:true,cup,actualLedgerWrites:0,officialChanged:false};
}
