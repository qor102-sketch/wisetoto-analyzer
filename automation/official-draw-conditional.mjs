// Research only. Fixed probability strata, independent per market/absolute
// integer line. No fitting on the current fixture or on future results.
import {eligibleDrawHistory,freezeAdaptiveDraw,verifyAdaptiveDraw} from "./official-draw-adaptive.mjs";
export const CONDITIONAL_VERSION="official-draw-conditional-v1";
const band=p=>p<.20?"LOW":p<.30?"MID":"HIGH";
const validDraw=p=>Number.isFinite(p)&&p>0&&p<1;
export function freezeConditionalDraw(poisson,market,line,cutoff,history,excludeId){
 if(!validDraw(poisson?.["무"]))return null;
 // Deduplicate BEFORE stratification: do not choose a different handicap
 // market on the same fixture because it happens to match the target band.
 const stratum=band(poisson["무"]);
 const prior=eligibleDrawHistory(history,line,cutoff,excludeId).filter(r=>band(r.pDraw)===stratum);
 const forecast=freezeAdaptiveDraw(poisson,market,line,cutoff,prior,excludeId);
 return forecast?{version:CONDITIONAL_VERSION,stratum,forecast}:null;
}
export function verifyConditionalDraw(candidate,poisson,market,line,cutoff){
 return candidate?.version===CONDITIONAL_VERSION&&validDraw(poisson?.["무"])&&candidate.stratum===band(poisson["무"])&&verifyAdaptiveDraw(candidate.forecast,poisson,market,line,cutoff);
}
