// One-time, idempotent user-authorized NBA opt-out, executed AFTER restoring
// persistent state and BEFORE any new feed, PRE, public projection or audit.
// No non-NBA record or old frozen prediction is rewritten.
import fs from "node:fs/promises";
import {purgeNbaCollectionState,purgeNbaResearchState,
 purgeNbaTrackerStorage} from "../nba-policy.mjs";
import {focusLedger} from "../sport-focus.mjs";
import {buildPilotReport} from "./pilot-top1.mjs";
const root=process.env.WISETOTO_STATE_ROOT??"automation-state/";
const now=Date.now();
async function migrate(name,transform){
 const path=root+name;
 let original;
 try{original=JSON.parse(await fs.readFile(path,"utf8"))}
 catch(e){if(e.code==="ENOENT")return {name,status:"ABSENT"};throw e}
 const {state,removed,changed}=transform(original);
 if(!removed&&!changed)return {name,status:"ALREADY_CLEAN"};
 const temp=path+".nba-policy-next";
 await fs.writeFile(temp,JSON.stringify(state)+"\n","utf8");
 await fs.rename(temp,path);
 return {name,status:"PURGED",removed:removed??0};
}
const result=[];
result.push(await migrate("collect-first-state.json",s=>{const n=purgeNbaCollectionState(s,now),f=process.env.WISETOTO_SPORT_FOCUS==="1"||n.state.sportFocus?focusLedger(n.state,"records",now):{state:n.state,changed:false};return {state:f.state,removed:n.removed,changed:f.changed};}));
result.push(await migrate("research-state.json",s=>{const n=purgeNbaResearchState(s,now),f=process.env.WISETOTO_SPORT_FOCUS==="1"||n.state.sportFocus?focusLedger(n.state,"fixtures",now):{state:n.state,changed:false};if(f.changed)f.state.focusLegacy.pilotReport=buildPilotReport(n.state,now);return {state:f.state,removed:n.removed,changed:f.changed};}));
result.push(await migrate("state.json",s=>{
 if(!s||typeof s!=="object"||!s.localStorage||typeof s.localStorage!=="object")
  throw Error("NBA_TRACKER_STATE_INVALID");
 const done=purgeNbaTrackerStorage(s.localStorage);
 return {state:{...s,localStorage:done.storage},
  changed:done.changedKeys.length>0,removed:done.changedKeys.length};
}));
console.log("NBA_USER_OPT_OUT_APPLIED "+JSON.stringify(result));
