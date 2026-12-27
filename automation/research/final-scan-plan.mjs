// Fair postmatch retry selection. A likely-finished fixture is only an audit
// candidate; no clock-based result can become VERIFIED without provider proof.
import {dueResults} from "./collect-first.mjs";
import {espnLeague} from "./espn-fast-final.mjs";
import {isAuditedEmperorQuarter} from "./official-cup-recovery.mjs";
import {isJleagueJ2} from "./jleague-j2-final.mjs";
import {hasAuditedJleagueCupFixture,isJleagueCupExtraTimeUnsettleable} from "./jleague-cup-final.mjs";
import {hasAuditedWkblFixture} from "./wkbl-dual-final.mjs";
import {officialKLeagueId} from "./kleague-official-final.mjs";
import {isKboFixture} from "./kbo-official-final.mjs";
import {naverOutageGroup} from "./naver-outage-group.mjs";
import {isOfficialKblFixture} from "./kbl-official-final.mjs";
import {isOfficialKovoFixture} from "./kovo-official-final.mjs";
import {hasAuditedOfficialEaslFixture} from "./easl-official-final.mjs";
const H=3600000;

// Network-down source groups are sampled with two distinct fixtures per
// scan, rather than consuming the whole queue with identical Naver timeouts.
// Healthy group throughput is unchanged and ESPN-supported fixtures never
// inherit a Naver-only outage cap.
export function isNaverOnlyOutage(r){
 if(espnLeague(r)||isJleagueJ2(r)||(hasAuditedJleagueCupFixture(r)||isAuditedEmperorQuarter(r))||hasAuditedWkblFixture(r)||officialKLeagueId(r)||isKboFixture(r)||isOfficialKblFixture(r)||isOfficialKovoFixture(r)||hasAuditedOfficialEaslFixture(r)||!["축구","농구","야구"].includes(r.sport))return false;
 const reason=String(r.checkReason??"");
 const errors=Array.isArray(r.resultErrors)?r.resultErrors.at(-1)?.reasons??[]:[];
 return /NAVER_CIRCUIT_OPEN|NAVER_(?:FAST|DIRECT|SCHEDULE).*?(?:NETWORK|HTTP_50[24]|TIMEOUT)|NAVER_PROVIDER_NETWORK/.test(
  reason+" | "+errors.join(" | "));
}
export function limitFailingNaverGroups(rows,maxPerGroup=2){
 const selected=[],groups=new Map();
 for(const row of rows){
  if(isNaverOnlyOutage(row)){
   const group=naverOutageGroup(row);
   const seen=groups.get(group)??0;
   if(seen>=maxPerGroup)continue;
   groups.set(group,seen+1);
  }
  selected.push(row);
 }
 return selected;
}
export function interleaveRecentAndBacklog(rows,now){
 // >24h unresolved comes before 12-24h; recently finished fixtures still
 // take alternating turns so fresh verifications never starve.
 const recent=rows.filter(r=>now-r.startMs<=12*H);
 const overdue=rows.filter(r=>now-r.startMs>=24*H);
 const medium=rows.filter(r=>now-r.startMs>12*H&&now-r.startMs<24*H);
 const backlog=[...overdue,...medium];
 const merged=[];
 let i=0,j=0;
 while(i<recent.length||j<backlog.length){
  if(j<backlog.length)merged.push(backlog[j++]);
  if(i<recent.length)merged.push(recent[i++]);
 }
 return merged;
}
export function selectFinalAuditRows(state,now=Date.now(),limit=24,{naverEnabled=true}={}){
 if(!Number.isInteger(limit)||limit<=0)return [];
 // Explicitly source-observed AET: keep PENDING rather than waste an
 // official-source/Naver slot or accept a generic post-extra-time score.
 const pool=dueResults(state,now,Number.MAX_SAFE_INTEGER)
  .filter(r=>!isJleagueCupExtraTimeUnsettleable(r));
 const supported=interleaveRecentAndBacklog(pool.filter(row=>Boolean(espnLeague(row))||isJleagueJ2(row)||(hasAuditedJleagueCupFixture(row)||isAuditedEmperorQuarter(row))||hasAuditedWkblFixture(row)||Boolean(officialKLeagueId(row))||isKboFixture(row)||isOfficialKblFixture(row)||isOfficialKovoFixture(row)||hasAuditedOfficialEaslFixture(row)),now);
 const others=interleaveRecentAndBacklog(
  limitFailingNaverGroups(pool.filter(row=>!espnLeague(row)&&!isJleagueJ2(row)&&!hasAuditedJleagueCupFixture(row)&&!isAuditedEmperorQuarter(row)&&!hasAuditedWkblFixture(row)&&!officialKLeagueId(row)&&!isKboFixture(row)&&!isOfficialKblFixture(row)&&!isOfficialKovoFixture(row)&&!hasAuditedOfficialEaslFixture(row))),now);
 // Preserve provider-independent ESPN quota and healthy Naver-only access.
 const espnQuota=Math.floor(limit*2/3);
 const otherQuota=limit-espnQuota;
 // KBL has a now-proven independent provider, but the 52 ESPN backlog
 // entries are often older. Reserve at most four supported slots per scan
 // for official KBL so age-sorted ESPN rows cannot indefinitely starve it.
 // Remaining ESPN and other official providers still have 12+ slots.
 const kbl=supported.filter(isOfficialKblFixture);
 const kovo=supported.filter(isOfficialKovoFixture);
 const easl=supported.filter(hasAuditedOfficialEaslFixture);
 const cup=supported.filter(r=>hasAuditedJleagueCupFixture(r)||isAuditedEmperorQuarter(r));
 const wkbl=supported.filter(hasAuditedWkblFixture);
 const remainder=supported.filter(r=>!isOfficialKblFixture(r)&&
  !isOfficialKovoFixture(r)&&!hasAuditedOfficialEaslFixture(r)&&
  !hasAuditedJleagueCupFixture(r)&&!isAuditedEmperorQuarter(r)&&!hasAuditedWkblFixture(r));
 // Two source-audited WKBL dual-source slots and two Levain Cup slots
 // sit outside Naver's outage circuit. All quotas remain bounded;
 // ESPN gets leftover independent supported capacity, no NBA.
 const prioritized=[...cup.slice(0,2),...wkbl.slice(0,2),
  ...kbl.slice(0,4),...kovo.slice(0,2),...easl.slice(0,2),...remainder,
  ...cup.slice(2),...wkbl.slice(2),...kbl.slice(4),
  ...kovo.slice(2),...easl.slice(2)];
 // Production is Naver-free: do not waste eight audit slots selecting
 // unsupported Naver-only records. Reallocate them to verifiable independent
 // providers; unverified records stay PENDING with their original evidence.
 if(!naverEnabled)return prioritized.slice(0,limit);
 const selected=[...prioritized.slice(0,espnQuota),...others.slice(0,otherQuota)];
 if(selected.length<limit){
  const picked=new Set(selected.map(r=>r.key));
  const extra=[...prioritized.slice(espnQuota),...others.slice(otherQuota)]
   .filter(r=>!picked.has(r.key));
  selected.push(...extra.slice(0,limit-selected.length));
 }
 return selected;
}
