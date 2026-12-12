// Independent read-only evidence quality audit; original prediction and result records untouched.
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {selectLock} from "./unified-lock.mjs";
const D=86400000,M=60000,F=Number.isFinite;
const group=(rows,fn)=>{const m=new Map();for(const r of rows){const k=fn(r),g=m.get(k)??[];g.push(r);m.set(k,g);}return m;};
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
export function auditPriority(state,records,now){
 const rs=records.filter(r=>["축구","야구"].includes(r.sport)),fs=(state.fixtures??[]).filter(f=>["축구","야구"].includes(f.sport)),ix=identityAudit(rs,now),groups=group(rs,r=>r.key),fixtureKeys=group(fs,key),ids=group(fs,f=>f.id);
 const stats={locked:0,verified:0,quarantined:0,pending:0,legacyEvidenceLabelLost:0,invalidTiming:0,playerAudit:{lockedSoccer:0,confirmedPregameXI:0,postLockXI:0,unconfirmedXI:0},missingIdentity:{total:0,byLeague:{}},overdue:{total:0,byReason:{}}};
 const add=(x,k)=>x[k]=(x[k]??0)+1;
 for(const r of rs){
  if(!retainedIdentity(r,now).length){stats.missingIdentity.total++;add(stats.missingIdentity.byLeague,r.league);}
  if(r.verdict!=="VERIFIED"&&F(r.startMs)&&r.startMs<now-D){stats.overdue.total++;add(stats.overdue.byReason,r.checkReason??"UNKNOWN");}
 }
 for(const f of fs){
  const x=selectLock(f,state,now);if(!x||f.startMs>now)continue;
  stats.locked++;
  const c=x.c,k=key(f),g=groups.get(k)??[],r=g[0];
  if(![f.firstSeenAt,c.asOf,c.lockedAt,f.startMs].every(F)||c.lockedAt<f.firstSeenAt||c.asOf>c.lockedAt||c.lockedAt-c.asOf>5*M||c.lockedAt>f.startMs-65*M){stats.invalidTiming++;continue;}
  if(!k||ids.get(f.id)?.length!==1||fixtureKeys.get(k)?.length!==1||g.length>1||ix.blocked.has(k)){stats.quarantined++;continue;}
  const y=finalProof(r,now);
  if(y&&r.sport===f.sport&&r.league===f.league&&r.startMs===f.startMs&&(!f.truth||f.truth.winner===y)){
   stats.verified++;
   if(!retainedIdentity(r,now).some(p=>p.provider!=="SPORTSAPI"&&p.evidence==="EXISTING_VERIFIED_FINAL"))stats.legacyEvidenceLabelLost++;
  }else stats.pending++;
  if(f.sport==="축구"){
   stats.playerAudit.lockedSoccer++;
   const l=r?.lineup;
   if(l?.status!=="CONFIRMED"||!F(l.capturedAt)||l.capturedAt>=f.startMs||!Array.isArray(l.home)||!Array.isArray(l.away)||l.home.length!==11||l.away.length!==11){stats.playerAudit.unconfirmedXI++;continue;}
   if(l.capturedAt>c.asOf){stats.playerAudit.postLockXI++;continue;}
   if(!retainedIdentity(r,c.asOf).some(p=>p.provider!=="SPORTSAPI"&&p.id===String(l.gameId))){stats.playerAudit.unconfirmedXI++;continue;}
   stats.playerAudit.confirmedPregameXI++;
  }
 }
 return {...stats,officialChanged:false,autoPromote:false,playerContributionModelImplemented:false};
}
