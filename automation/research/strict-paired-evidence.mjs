// Read-only shadow audit. Never creates, changes or promotes predictions.
import {selectLock} from "./unified-lock.mjs";
import {validProb} from "./prospective-accuracy.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
const M=60000,D=86400000,F=Number.isFinite,S=["축구","야구"];
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
const top=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const mix=(p,q,w)=>Object.fromEntries(Object.keys(p).map(k=>[k,(1-w)*p[k]+w*q[k]]));
const group=(rows,fn)=>{const m=new Map();for(const r of rows){const k=fn(r),a=m.get(k)??[];a.push(r);m.set(k,a);}return m;};
const loss=(p,y)=>-Math.log(p[y]);
const brier=(p,y)=>Object.keys(p).reduce((s,k)=>s+(p[k]-Number(k===y))**2,0);
export function exactPairedP(w,l){
 const n=w+l;if(!n)return 1;const k=Math.min(w,l);let log=-n*Math.LN2,sum=0;
 for(let i=0;i<=k;i++){if(i)log+=Math.log(n-i+1)-Math.log(i);sum+=Math.exp(log);}
 return Math.min(1,2*sum);
}
export function paired(rows,w){
 let both=0,wins=0,losses=0,neither=0,b=0,l=0,mb=0,ml=0;
 for(const {market:p,raw:q,y} of rows){
  const c=mix(p,q,w),a=top(c)===y,m=top(p)===y;
  if(a&&m)both++;else if(a)wins++;else if(m)losses++;else neither++;
  b+=brier(c,y);l+=loss(c,y);mb+=brier(p,y);ml+=loss(p,y);
 }
 const n=rows.length;
 return {n,both,wins,losses,neither,candidateHits:both+wins,marketHits:both+losses,
  accuracyDelta:n?(wins-losses)/n:null,brierDelta:n?(b-mb)/n:null,logLossDelta:n?(l-ml)/n:null,
  pairedP:n?exactPairedP(wins,losses):null,descriptiveOnly:true,autoPromote:false};
}
export function strictAudit(state,records,now){
 if(!F(now))throw Error("AUDIT_TIME");
 const fs=(state.fixtures??[]).filter(f=>S.includes(f.sport)&&F(f.startMs)&&F(f.firstSeenAt));
 const byKey=group(records.filter(r=>typeof r.key==="string"),r=>r.key);
 const ids=group(fs,f=>f.id),keys=group(fs,key),audit=identityAudit(records.filter(r=>typeof r.key==="string"),now);
 const bySport={},all=[];
 for(const s of S){
  const a=state.prospectiveV6StartedAt?.[s]??state.unifiedStartedAt?.[s];
  if(!F(a)){bySport[s]={status:"NOT_STARTED"};continue;}
  const due=fs.filter(f=>f.sport===s&&f.firstSeenAt<=f.startMs-65*M&&f.startMs-65*M>=a&&f.startMs-65*M<=now&&f.startMs<a+28*D);
  const reasons={},stages={},graded=[];let covered=0;
  const add=k=>{reasons[k]=(reasons[k]??0)+1;};
  for(const f of due){
   const k=key(f),rr=byKey.get(k)??[];
   if(ids.get(f.id).length!==1||keys.get(k).length!==1||rr.length>1||audit.blocked.has(k)){add("IDENTITY_QUARANTINE");continue;}
   const x=selectLock(f,state,now);
   if(!x){add("NO_VALID_LOCK");continue;}
   if(x.c.asOf<f.firstSeenAt||x.c.lockedAt<f.firstSeenAt){add("LOCK_BEFORE_FIRST_SEEN");continue;}
   covered++;stages[x.stage]=(stages[x.stage]??0)+1;
   const r=rr[0];
   const proof=r&&retainedIdentity(r,now).some(p=>p.provider!=="SPORTSAPI"&&p.evidence==="EXISTING_VERIFIED_FINAL");
   if(!r||!proof||r.verdict!=="VERIFIED"||r.sport!==s||r.league!==f.league||r.startMs!==f.startMs||r.home!==f.home||r.away!==f.away||
     !F(r.verifiedAt)||r.verifiedAt<=f.startMs||r.verifiedAt>now||![r.final?.homeScore,r.final?.awayScore].every(v=>Number.isInteger(v)&&v>=0)){
    add("RESULT_PENDING_OR_UNCONFIRMED");continue;
   }
   const y=r.final.homeScore>r.final.awayScore?"win":r.final.homeScore<r.final.awayScore?"lose":"draw";
   if((f.truth&&f.truth.winner!==y)||!Object.hasOwn(x.c.market,y)||x.c.market[y]<=0){add("RESULT_CONFLICT_OR_UNSUPPORTED");continue;}
   const raw=validProb(x.c.v5,s)?x.c.v5:validProb(x.c.sparse,s)?x.c.sparse:null;
   const row={id:f.id,sport:s,league:f.league,stage:x.stage,market:x.c.market,raw,y};graded.push(row);all.push(row);
  }
  const matched=graded.filter(r=>r.raw&&r.raw[r.y]>=0&&r.market[r.y]>0);
  bySport[s]={due:due.length,covered,notCovered:due.length-covered,stages,reasons,graded:graded.length,marketHits:graded.filter(r=>top(r.market)===r.y).length,matched:matched.length,
   comparisons:Object.fromEntries([.1,.2].map(w=>[String(w),paired(matched,w)]))};
 }
 return {schema:"strict-paired-evidence-v1",bySport,officialChanged:false,autoPromote:false,rows:all};
}
export function freshness(fixtures,archive,now){
 const targets=fixtures.filter(f=>f.sport==="축구"&&/^UEFA|^AFC/.test(f.league??"")&&F(f.startMs)&&f.startMs>=now-2*D&&f.startMs<=now+7*D);
 const past=archive.rows.filter(r=>r.regulationConfirmed&&r.knownAt<=now&&r.startMs+2*D<=now),byTeam=new Map();
 for(const r of past)for(const id of [r.home,r.away]){const g=byTeam.get(id)??[];g.push(r);byTeam.set(id,g);}
 const summary={};
 for(const f of targets){
  const g=summary[f.league]??={total:0,unresolved:0,staleOrSparse:0,recentBoth:0};g.total++;
  const h=archive.resolve(f.home),a=archive.resolve(f.away);
  if(!h||!a||h===a){g.unresolved++;continue;}
  const n=id=>(byTeam.get(id)??[]).filter(r=>r.startMs>=now-90*D).length;
  if(n(h)>=5&&n(a)>=5)g.recentBoth++;else g.staleOrSparse++;
 }
 return {asOf:now,diagnosticOnly:true,minimumRecentGamesPerTeam:5,windowDays:90,byLeague:summary};
}
