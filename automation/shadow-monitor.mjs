// Research-only publication and coverage checks. No network or writes.
import fs from 'node:fs';
import path from 'node:path';
import {fixtureKey,hash,loadLedger,verifyAppendPlan} from './shadow-ledger.mjs';
export const MIN_LEAD_MS=65*60_000, MAX_QUOTE_AGE_MS=5*60_000;
const need=(ok,why)=>{if(!ok)throw Error(why)};
export function auditLedger(root){
 const x=loadLedger(root),actual=fs.readdirSync(path.join(root,'events')).sort(),expected=x.index.entries.map(i=>path.basename(i.path)).sort();
 need(JSON.stringify(actual)===JSON.stringify(expected),'LEDGER_ORPHAN_OR_MISSING_EVENT');
 return x;
}
export function prospectiveClock(c,artifactTime=undefined){
 const r=c.record,d=c.lock.data;
 need(r.startMs-d.lockedAt>=MIN_LEAD_MS,'LOCK_LEAD_LT65');
 need(r.capturedAt-c.quoteObservedAt<=MAX_QUOTE_AGE_MS&&d.lockedAt-c.quoteObservedAt<=MAX_QUOTE_AGE_MS,'STALE_QUOTE_AT_LOCK');
 need(d.lockedAt-d.source.observedAt<=MAX_QUOTE_AGE_MS,'STALE_FORM_AT_LOCK');
 if(artifactTime!==undefined)need(r.startMs-artifactTime>=MIN_LEAD_MS,'ARTIFACT_LEAD_LT65');
}
export function reconcile(selected,events,held){
 const ids=selected.map(x=>x.official.id),selectedSet=new Set(ids);
 need(ids.length===selectedSet.size,'SELECTED_DUPLICATE_ID');
 const captures=events.filter(e=>e.kind==='capture').map(e=>e.payload.capture.record.id);
 const good=new Set(captures),bad=new Map();
 for(const e of held)if(selectedSet.has(e.id)&&!good.has(e.id)&&!bad.has(e.id))bad.set(e.id,e.reason);
 need(captures.length===good.size&&captures.every(id=>selectedSet.has(id)),'UNEXPECTED_CAPTURE');
 const missing=ids.filter(id=>!good.has(id)&&!bad.has(id));
 return {selected:ids.length,locked:captures.length,held:bad.size,missing:missing.length,capturedIds:captures,unexplained:[...bad.values()].filter(x=>x==='NO_VALIDATED_CANDIDATE_LOCK').length,heldIds:[...bad].map(([id,reason])=>({id,reason})),missingIds:missing,selectedIds:ids};
}
export function verifyMonitoredPlan(old,plan,opts){
 const checked=verifyAppendPlan(old,plan,opts),events=Object.values(checked.files),s=events.find(x=>x.kind==='scan')?.payload?.summary;
 need(s&&hash(s)===hash(plan.summary),'SCAN_SUMMARY_MISMATCH');
 const cap=events.filter(e=>e.kind==='capture'),res=events.filter(e=>e.kind==='verified');
 need(s.newCaptures===cap.length&&s.newVerified===res.length&&s.totalCaptures===checked.captures.size&&s.verified===checked.results.size&&s.pending===checked.captures.size-checked.results.size,'SCAN_COUNT_MISMATCH');
 need(s.reconciliation&&s.reconciliation.missing===0,'CAPTURE_ACCOUNTING_MISSING');
 const r=s.reconciliation;
 need(Array.isArray(r.selectedIds)&&Array.isArray(r.capturedIds)&&Array.isArray(r.heldIds)&&r.selected===r.selectedIds.length&&r.selected===s.selection.selected&&r.locked===cap.length&&r.held===r.heldIds.length&&r.selected===r.locked+r.held,'CAPTURE_ACCOUNTING_COUNT');
 const allocated=[...r.capturedIds,...r.heldIds.map(x=>x.id)];
 need(new Set(allocated).size===allocated.length&&hash(allocated.sort())===hash([...r.selectedIds].sort())&&hash([...r.capturedIds].sort())===hash(cap.map(e=>e.payload.capture.record.id).sort()),'CAPTURE_ACCOUNTING_IDS');
 for(const e of cap){
  const c=e.payload.capture,p=e.payload.provenance;
  prospectiveClock(c,opts.artifactCreatedAt);
  if(opts.modelCommit)need(c.modelCommit===opts.modelCommit,'UNAPPROVED_MODEL_COMMIT');
  need(p.officialPre?.id===c.record.id&&p.officialPre?.capturedAt===p.officialCapturedAt&&hash(p.officialPre)===p.officialPreDigest,'OFFICIAL_PRE_PROOF');
  need(p.officialArchiveHashes&&Object.values(p.officialArchiveHashes).length===3&&Object.values(p.officialArchiveHashes).every(h=>/^[a-f0-9]{64}$/.test(h)),'OFFICIAL_ARCHIVE_PROOF');
  const age=c.quoteObservedAt-Date.parse(p.officialPublishedAt);
  need(Number.isFinite(age)&&age>=0&&age<=2*3600000,'STALE_OFFICIAL_PRE_PROOF');
 }
 for(const e of res){
  const p=e.payload,c=checked.captures.get(p.recordId),s=c.lock.data.source;
  need(p.fixtureKey===fixtureKey(c.record)&&p.source.provider==='ESPN'&&String(p.source.providerGameId)===String(s.id)&&String(p.source.providerHomeId)===String(s.homeId)&&String(p.source.providerAwayId)===String(s.awayId)&&p.source.url.startsWith('https://site.api.espn.com/apis/site/v2/sports/soccer/'+s.league+'/scoreboard?dates='),'RESULT_PROVIDER_PROOF');
 }
 return checked;
}
export function wilson(hits,n){
 if(!Number.isInteger(n)||n<=0||!Number.isInteger(hits)||hits<0||hits>n)return null;
 const z=1.959963984540054,p=hits/n,d=1+z*z/n,mid=(p+z*z/(2*n))/d,r=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;
 return [Math.max(0,mid-r),Math.min(1,mid+r)];
}

export function completeSoccerQuote(g){
 const flagged=v=>v===true||v===1||typeof v==='string'&&/^(1|y|yes|true|closed|suspended|stopped|cancelled|판매중지|판매마감)$/i.test(v.trim());
 const suspended=m=>[m.suspended,m.closed,m.gameReject,m.buyReject,m.status?.gameReject,m.status?.buyReject,m.status?.live,m.status?.protoStatus,m.status?.matchState].some(flagged);
 return Array.isArray(g.markets)&&g.markets.length>0&&g.markets.every(m=>{
  if(suspended(m))return false;
  const expected=m.type==='moneyline'?['승','무','패']:m.type==='handicap'&&Number.isFinite(m.line)&&Number.isInteger(m.line)?['승','무','패']:m.type==='handicap'&&Number.isFinite(m.line)&&Number.isInteger(m.line*2)?['승','패']:m.type==='total'&&Number.isFinite(m.line)&&m.line>=0&&Number.isInteger(m.line*2)?['언더','오버']:m.type==='other'&&/SUM|홀짝|홀\/짝/i.test([m.betName,m.betTypeName,m.displayName].join(' '))?['홀','짝']:null;
  return expected&&Array.isArray(m.selections)&&m.selections.length===expected.length&&expected.every(k=>m.selections.filter(q=>String(q.label).trim()===k&&Number.isFinite(q.odds)&&q.odds>1&&!suspended(q)).length===1);
 });
}
