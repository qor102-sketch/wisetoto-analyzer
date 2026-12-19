import fs from "node:fs/promises";
import {officialPreGate,finishOfficialPre,assessTrackerRestore} from "./official-pre-audit.mjs";
const dir=process.env.WISETOTO_STATE_ROOT??"automation-state";
const read=async name=>{try{return JSON.parse(await fs.readFile(dir+"/"+name,"utf8"));}catch{return null;}};
const atomic=async(name,value)=>{const p=dir+"/"+name;await fs.writeFile(p+".tmp",JSON.stringify(value,null,2)+"\n");await fs.rename(p+".tmp",p);};
let health=await read("scan-health.json");
if(process.argv.includes("--tracker-integrity")){
 const tracker=await read("state.json"),pub=await read("prior-public-history.json");
 const restore=await read("tracker-restore-diagnostics.json"),checked=assessTrackerRestore(tracker,pub);
 const result=restore?.ok===true?{...checked,restore}:{...checked,ok:false,status:"TRACKER_RESTORE_UNCONFIRMED",restore:restore??{ok:false,status:"RESTORE_DIAGNOSTICS_MISSING"}};
 await atomic("official-tracker-integrity.json",result);
 if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,"tracker_ok="+result.ok+"\n");
 console.log("OFFICIAL_TRACKER_INTEGRITY "+JSON.stringify(result));
}else if(process.argv.includes("--gate")){
 const ledger=await read("collect-first-state.json");
 const gate=officialPreGate(ledger,health,Date.now(),{restartApproved:process.env.PREDICTION_RESTART_APPROVED==="true",verifyDue:process.env.VERIFY_DUE==="true",trackerIntegrity:await read("official-tracker-integrity.json")});
 if(health)await atomic("scan-health.json",{...health,officialPre:gate,officialPostmatch:await read("official-postmatch.json"),officialBacklogRecovery:await read("official-backlog-recovery.json")});
 if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,"prediction_ready="+gate.predictionReady+"\n"+"browser_needed="+gate.browserNeeded+"\n");
 console.log("COLLECT_FIRST_STAGE "+JSON.stringify(gate));
}else if(process.argv.includes("--finalize")){
 if(!health?.officialPre)throw Error("OFFICIAL_PRE_GATE_NOT_RECORDED");
 const run=await read("official-pre-run.json"),pub=await read("public-history.json");
 const next=finishOfficialPre(health.officialPre,run,process.env.PRE_OUTCOME,process.env.PUBLIC_OUTCOME,pub);
 const handicapReview=await read("official-handicap-review.json"),capture=run?.handicapCapture??null;
 const handicapCapture={status:next.status==="NO_DUE_GAMES"?"NO_DUE_GAMES":!capture?"NO_CAPTURE_REPORT":capture.newLocks>0?"SHADOW_LOCKED":capture.attemptedFixtures>0?"NO_SHADOW_LOCK":"NO_NEW_SOCCER_PRE",attemptedFixtures:capture?.attemptedFixtures??0,newLocks:capture?.newLocks??0,reasons:capture?.reasons??{}};
 await atomic("scan-health.json",{...health,officialPre:next,officialHandicapReview:handicapReview,officialHandicapCapture:handicapCapture});
 console.log("OFFICIAL_PRE_HEALTH "+JSON.stringify(next));
}
