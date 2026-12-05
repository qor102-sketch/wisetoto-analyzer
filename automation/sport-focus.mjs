// User-directed future scope; historical records remain immutable.
export const FOCUS_SPORTS=Object.freeze(["축구","야구"]);
export const TOP1_LANES=Object.freeze(["sportShadowV3","earlyShadowV1","advancedEarlyV2","resilienceV3","precisionV4"]);
export function reservedFocusDays(pilot,lane){return pilot?.focusExcludedTop1Days?.[lane]??[];}
export const isFocusSport=r=>["축구","야구","soccer","football","baseball"].includes(String(r?.sport??"").normalize("NFKC").trim().toLowerCase());
export const focusRows=rows=>(Array.isArray(rows)?rows:[]).filter(isFocusSport);
export function focusFeed(p){
 if(!p||!Array.isArray(p.games))return p;
 const games=focusRows(p.games);
 return games.length===p.games.length?p:{...p,games,scopeExcluded:true,scopeOriginalGameCount:p.games.length,scopeExcludedCount:p.games.length-games.length};
}
export function focusLedger(state,key,now=Date.now()){
 if(!Array.isArray(state?.[key]))throw Error("FOCUS_INVALID_LEDGER");
 const excluded=state[key].filter(r=>!isFocusSport(r));
 if(state.sportFocus?.version===1){
  if(excluded.length)throw Error("FOCUS_UNEXPECTED_OUT_OF_SCOPE_RECORD");
  return {state,changed:false};
 }
 const next={...state,[key]:focusRows(state[key]),sportFocus:{version:1,sports:[...FOCUS_SPORTS],appliedAt:now,excludedActive:excluded.length,historicalRowsPreserved:true},
 focusLegacy:{rows:excluded,archiveCounts:state.archiveCounts??null,archivedFixtures:state.archivedFixtures??0}};
 if(key==="records"){next.archiveCounts={};next.operationalEffect=null;}
 if(key==="fixtures"){
  next.archivedFixtures=0;next.resilienceBasketball={};
  const blocked=new Set(state.pilot?.nbaExcludedShadowDates??[]);
  for(const r of excluded)if(r.frozenCandidate&&Number.isFinite(r.startMs))blocked.add(new Date(r.startMs+9*3600000).toISOString().slice(0,10));
  if(state.pilot){
   const reserved=Object.fromEntries(TOP1_LANES.map(lane=>[lane,[...new Set([...(state.pilot.focusExcludedTop1Days?.[lane]??[]),...excluded.filter(r=>r[lane]?.top1===true&&Number.isFinite(r.startMs)).map(r=>new Date(r.startMs+9*3600000).toISOString().slice(0,10))])].sort()]));
   next.pilot={...state.pilot,nbaExcludedShadowDates:[...blocked].sort(),focusExcludedTop1Days:reserved};
  }
 }
 return {state:next,changed:true};
}
const trackerKey=k=>/^wisetoto_v13_8_(1_live_tracker|66_live_tracker_append_only|65_live_tracker_shadow)/.test(k);
export function splitFocusStorage(storage){
 const active={...storage},legacy={};
 for(const [k,v] of Object.entries(storage??{})){
  if(!trackerKey(k)||typeof v!=="string")continue;
  const x=JSON.parse(v),rows=Array.isArray(x)?x:x?.records;
  if(!Array.isArray(rows))throw Error("FOCUS_TRACKER_UNKNOWN_FORMAT");
  legacy[k]={original:x,rows:rows.filter(r=>!isFocusSport(r))};
  const a=focusRows(rows);active[k]=JSON.stringify(Array.isArray(x)?a:{...x,records:a});
 }
 return {active,legacy};
}
export function restoreFocusStorage(active,legacy){
 const out={...active};
 for(const [k,v] of Object.entries(legacy)){
  const x=out[k]===undefined?v.original:JSON.parse(out[k]),rows=Array.isArray(x)?x:x?.records;
  if(!Array.isArray(rows))throw Error("FOCUS_TRACKER_UNKNOWN_FORMAT");
  const combined=[...focusRows(rows),...v.rows];
  out[k]=JSON.stringify(Array.isArray(v.original)?combined:{...v.original,...(Array.isArray(x)?{}:x),records:combined});
 }
 return out;
}
