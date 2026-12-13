// Read-only timestamped player-information and market baseline audit.
import {fixtureKey} from "./collect-first.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
import {validProb,metric} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"];
const norm=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim();
const group=(rows,key)=>{const m=new Map();for(const r of rows){const k=key(r),g=m.get(k)??[];g.push(r);m.set(k,g);}return m;};
const key=f=>fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
export function lineupProof(r,t){
 const l=r?.lineup;
 if(!F(t)||!F(r?.startMs)||l?.status!=="CONFIRMED"||!F(l.capturedAt)||l.capturedAt>t||l.capturedAt>=r.startMs||!l.gameId||l.source!=="ESPN_MATCH_SUMMARY")return null;
 // Exclude lineup-derived identity itself; require separate exact evidence.
 const proof=retainedIdentity({...r,lineup:null},t).filter(p=>p.provider==="ESPN");
 if(!proof.length||proof.some(p=>p.id!==String(l.gameId)))return null;
 const names=g=>Array.isArray(g)&&g.length===11&&g.every(x=>typeof x==="string"&&norm(x))&&new Set(g.map(norm)).size===11?g.map(norm):null;
 const h=names(l.home),a=names(l.away);if(!h||!a||h.some(x=>a.includes(x)))return null;
 return {home:h,away:a,capturedAt:l.capturedAt,gameId:String(l.gameId)};
}
export function priorLineups(target,records,t){
 if(!F(t)||t>target.startMs-65*M)return null;
 const ix=identityAudit(records,t),groups=group(records,r=>r.key),teams=[target.home,target.away].map(norm);
 const history=teams.map(team=>{
  const g=records.filter(r=>r.sport===target.sport&&r.league===target.league&&r.key===key(r)&&groups.get(r.key)?.length===1&&!ix.blocked.has(r.key)&&F(r.startMs)&&r.startMs+2*D<=t&&r.startMs>=t-90*D&&finalProof(r,t)&&[norm(r.home),norm(r.away)].includes(team)).map(r=>({r,l:lineupProof(r,t)})).filter(x=>x.l).sort((a,b)=>b.r.startMs-a.r.startMs).slice(0,5);
  const counts=new Map();for(const {r,l} of g)for(const name of norm(r.home)===team?l.home:l.away)counts.set(name,(counts.get(name)??0)+1);
  // Names are team-scoped labels only, not stable player IDs. No inferred injury.
  return {matches:g.length,labels:counts.size,repeated:[...counts.values()].filter(n=>n>=3).length,latest:g[0]?.r.startMs??null};
 });
 return {home:history[0],away:history[1],bothAtLeast3:history.every(x=>x.matches>=3),playerIdsVerified:false,injuryStatusKnown:false};
}
function pick(f,a,now){
 if(f.poisson120V1?.version!=="poisson120-prospective-v1"||!F(a))return null;
 for(const stage of ["standard","early"]){const c=f.poisson120V1[stage],lead=(f.startMs-c?.lockedAt)/M;if(c&&[c.asOf,c.lockedAt,f.startMs,f.firstSeenAt].every(F)&&c.asOf>=a&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt>=f.firstSeenAt&&c.lockedAt<=now&&f.startMs<a+28*D&&(stage==="standard"?lead>=65&&lead<=120:lead>120&&lead<=180)&&validProb(c.market))return c;}
 return null;
}
export function auditLive(state,records,now){
 const rs=records.filter(r=>r.sport==="축구"),ix=identityAudit(rs,now),groups=group(rs,r=>r.key),fs=state.fixtures.filter(f=>f.sport==="축구"),fk=group(fs,key),ids=group(fs,f=>f.id),rows=[],audit={locks:0,verified:0,quarantined:0,pending:0,confirmedAtLock:0,afterLock:0,unconfirmed:0,priorBoth3:0,france:{locks:0,confirmedAtLock:0,priorBoth3:0}};
 for(const f of fs){
  const c=pick(f,state.poisson120StartedAt,now);if(!c||f.startMs>now)continue;audit.locks++;
  const k=key(f),g=groups.get(k)??[],r=g[0],fr=f.league==="프랑스 리그1";
  if(fr)audit.france.locks++;
  if(!k||fk.get(k)?.length!==1||ids.get(f.id)?.length!==1||g.length>1||ix.blocked.has(k)){audit.quarantined++;continue;}
  const l=lineupProof(r,c.asOf);if(l){audit.confirmedAtLock++;if(fr)audit.france.confirmedAtLock++;}
  else if(lineupProof(r,now)&&r.lineup.capturedAt>c.asOf)audit.afterLock++;else audit.unconfirmed++;
  const h=priorLineups(f,rs,c.asOf);if(h?.bothAtLeast3){audit.priorBoth3++;if(fr)audit.france.priorBoth3++;}
  const y=finalProof(r,now);if(!y||r.league!==f.league||r.startMs!==f.startMs||f.poisson120Evaluation?.status!=="VERIFIED"||f.poisson120Evaluation.y!==y||f.truth&&f.truth.winner!==y){audit.pending++;continue;}
  audit.verified++;rows.push({league:f.league,y,market:c.market,poisson:c.poisson,v5:c.v5,mix10:c.mix10,mix20:c.mix20});
 }
 const arms=["market","poisson","mix10","mix20"],g=rows.filter(r=>arms.every(k=>validProb(r[k]))),triple=g.filter(r=>validProb(r.v5));
 const summarize=(x,ks)=>Object.fromEntries(ks.map(k=>[k,metric(x,k)]));
 return {audit,marketMatched:summarize(g,arms),triple:summarize(triple,[...arms,"v5"]),france:summarize(g.filter(r=>r.league==="프랑스 리그1"),arms),draws:g.filter(r=>r.y==="draw").length,drawCalls:g.filter(r=>r.poisson.draw>Math.max(r.poisson.win,r.poisson.lose)).length,officialChanged:false,playerContributionModelImplemented:false,injuryFeedVerified:false,expectedLineupFeedVerified:false,newLocks:0};
}
