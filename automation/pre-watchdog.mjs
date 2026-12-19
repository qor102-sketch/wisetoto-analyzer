// A slow second/third fixture must not inherit an exhausted 240s batch timer.
// Extend only for real processing progress, not arbitrary UI status changes.
export const PRE_IDLE_MS=180_000;
export const PRE_BATCH_MAX_MS=480_000;
export const PRE_JOB_ANALYSIS_BUDGET_MS=15*60_000; // reserve 5m of the 20m job for final checks, publication and archive
const count=(v,max)=>Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;

export function preBatchBudget(now,jobStartedAt){
 const jobStart=Number(jobStartedAt);
 if(!Number.isFinite(jobStart)||jobStart<=0||jobStart>now)return PRE_BATCH_MAX_MS;
 return Math.max(0,Math.min(PRE_BATCH_MAX_MS,jobStart+PRE_JOB_ANALYSIS_BUDGET_MS-now));
}

export function createPreWatchdog({startedAt,selected,jobStartedAt}){
 if(!Number.isFinite(startedAt)||!Number.isInteger(selected)||selected<1||selected>3)throw Error("INVALID_PRE_WATCHDOG_PLAN");
 const budgetMs=preBatchBudget(startedAt,jobStartedAt);
 const hardDeadline=startedAt+budgetMs;
 let lastTime=startedAt,lastProgressAt=startedAt,highWater=0,savedHigh=0,completedHigh=0,failedHigh=0;
 const events=[];
 return {observe({now,batchRunning,completed=0,failed=0,saved=0}){
  // Clamp clock regressions; a reset or repeated counter may not extend the timer.
  lastTime=Math.max(lastTime,Number.isFinite(now)?now:lastTime);
  completedHigh=Math.max(completedHigh,count(completed,selected));
  failedHigh=Math.max(failedHigh,count(failed,selected-completedHigh));
  savedHigh=Math.max(savedHigh,count(saved,selected));
  const processed=Math.min(selected,completedHigh+failedHigh);
  const progress=Math.max(processed,savedHigh);
  const progressed=progress>highWater;
  if(progressed){highWater=progress;lastProgressAt=lastTime;events.push({atMs:lastTime-startedAt,processed,saved:savedHigh});}
  const elapsedMs=lastTime-startedAt,idleMs=lastTime-lastProgressAt;
  const reason=batchRunning===false?"BATCH_FINISHED":lastTime>=hardDeadline?"BATCH_BUDGET_EXHAUSTED":idleMs>=PRE_IDLE_MS?"FIXTURE_PROGRESS_TIMEOUT":"RUNNING";
  return {reason,stop:reason!=="RUNNING",progressed,elapsedMs,idleMs,budgetMs,idleLimitMs:PRE_IDLE_MS,processed,saved:savedHigh,events:events.slice()};
 }};
}

// Retry evidence is reporting only; subsequent scans must recheck fresh offers,
// exact identity and the original 10-minute eligibility window before analysis.
export function unresolvedPreFixtures(selected,accepted,now){
 const resolved=new Set(accepted.map(r=>JSON.stringify([r.betmanIdentity,r.startMs,r.sport])));
 return selected.filter(s=>!resolved.has(JSON.stringify([s.betmanIdentity,s.startMs,s.sport]))).map(s=>({
  betmanIdentity:s.betmanIdentity,startMs:s.startMs,sport:s.sport,
  retryStatus:s.startMs-now>=10*60_000?"RETRY_ELIGIBLE_AT_FINISH":s.startMs>now?"NEAR_KICKOFF":"KICKOFF_PASSED"
 }));
}
