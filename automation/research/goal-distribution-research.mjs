// Score-only research; explicit simulated availability. Never writes live predictions.
import {teamStrength,metric,validProb} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const weighted=(g,w,f,p=0,n=0)=> (g.reduce((s,r)=>s+w(r)*f(r),p))/(g.reduce((s,r)=>s+w(r),n));
const win=(h,a)=>h>a?"win":h===a?"draw":"lose";
export const DATES={validation:Date.parse("2026-01-01T00:00:00Z"),test:Date.parse("2026-04-01T00:00:00Z"),end:Date.parse("2026-10-01T00:00:00Z")};
export function scoreProb(lh,la,rho=0){
 if(![lh,la,rho].every(F)||lh<=0||la<=0||lh>5||la>5)throw Error("INVALID_RATE");
 const po=l=>{const a=[Math.exp(-l)];for(let i=1;i<=30;i++)a.push(a[i-1]*l/i);return a;};
 const h=po(lh),a=po(la),p={win:0,draw:0,lose:0};let z=0;
 for(let i=0;i<h.length;i++)for(let j=0;j<a.length;j++){
  const t=i===0&&j===0?1-lh*la*rho:i===0&&j===1?1+lh*rho:i===1&&j===0?1+la*rho:i===1&&j===1?1-rho:1;
  if(t<=0)throw Error("INVALID_LOW_SCORE_FACTOR");
  const v=h[i]*a[j]*t;p[win(i,j)]+=v;z+=v;
 }
 return Object.fromEntries(S.map(k=>[k,p[k]/z]));
}
const historical=(r,t,simulated)=>r.regulationConfirmed===true&&F(r.startMs)&&F(r.knownAt)&&r.startMs+2*D<=t&&r.startMs>=t-730*D&&(simulated||r.knownAt<=t)&&r.home!==r.away&&[r.hs,r.as].every(x=>Number.isInteger(x)&&x>=0&&x<=30);
export function predict(target,rows,asOf,{simulated=false}={}){
 if(!F(asOf)||asOf>target.startMs-65*M)return null;
 const hist=rows.filter(r=>r.id!==target.id&&r.competition===target.competition&&historical(r,asOf,simulated));
 const teamRows=id=>hist.filter(r=>r.home===id||r.away===id);
 if(hist.length<30||teamRows(target.home).length<5||teamRows(target.away).length<5)return null;
 const base=Object.fromEntries(S.map(k=>[k,(hist.filter(r=>win(r.hs,r.as)===k).length+2)/(hist.length+6)]));
 function rates(half){
  const w=r=>2**(-(asOf-r.startMs)/(D*half));
  const bh=weighted(hist,w,r=>r.hs,8*1.45,8),ba=weighted(hist,w,r=>r.as,8*1.15,8);
  const groups=new Map();
  for(const r of hist)for(const [t,o,sc,al,h] of [[r.home,r.away,r.hs,r.as,true],[r.away,r.home,r.as,r.hs,false]]){
   const g=groups.get(t)??[];g.push({o,sc:sc/(h?bh:ba),al:al/(h?ba:bh),w:w(r)});groups.set(t,g);
  }
  let f=new Map([...groups.keys()].map(t=>[t,{atk:1,def:1}]));
  for(let i=0;i<4;i++){
   const next=new Map();
   for(const [t,g] of groups){
    let n=0,x=0,y=0;
    for(const r of g){const o=f.get(r.o);n+=r.w;x+=r.w*r.sc/o.def;y+=r.w*r.al/o.atk;}
    next.set(t,{atk:clamp((x+8)/(n+8),.4,2.5),def:clamp((y+8)/(n+8),.4,2.5)});
   }f=next;
  }
  const h=f.get(target.home),a=f.get(target.away);
  return [clamp(bh*h.atk*a.def,.15,5),clamp(ba*a.atk*h.def,.15,5)];
 }
 // Simultaneous updates per calendar day prevent arbitrary same-day order.
 const elo=new Map(),days=new Map();
 for(const r of hist){const day=Math.floor(r.startMs/D),g=days.get(day)??[];g.push(r);days.set(day,g);}
 for(const day of [...days.keys()].sort((a,b)=>a-b)){
  const changes=new Map();
  for(const r of days.get(day)){const h=elo.get(r.home)??1500,a=elo.get(r.away)??1500,e=1/(1+10**((a-h-65)/400));
   const d=24*((r.hs>r.as?1:r.hs===r.as?.5:0)-e);
   changes.set(r.home,(changes.get(r.home)??0)+d);changes.set(r.away,(changes.get(r.away)??0)-d);}
  for(const [t,d] of changes)elo.set(t,(elo.get(t)??1500)+d);
 }
 const delta=(elo.get(target.home)??1500)-(elo.get(target.away)??1500)+65;
 const strength=10**(clamp(delta,-800,800)/400),drawK=2*base.draw/(1-base.draw),z=strength+1+drawK*Math.sqrt(strength);
 const eloP={win:strength/z,draw:drawK*Math.sqrt(strength)/z,lose:1/z};
 const slow=rates(120),fast=rates(60);
 const p120=scoreProb(...slow),p60=scoreProb(...fast);
 const rho=-.08; // Prespecified illustrative correction, not fitted Dixon-Coles MLE.
 const dc120=scoreProb(...slow,rho),dc60=scoreProb(...fast,rho);
 const cross=teamStrength(target,rows,asOf,{simulated,cross:true,historyDays:730,pooledBase:true})?.prob??null;
 return {base,p120,p60,dc120,dc60,elo:eloP,cross,meanHome:slow[0],meanAway:slow[1],simulated};
}
export const ARMS=["base","p120","p60","dc120","dc60","elo"];
const rank=(rows,arms)=>Object.fromEntries(arms.map(k=>[k,metric(rows,k)]));
export function replay(rows){
 const seen=new Set();for(const r of rows){if(seen.has(r.id))throw Error("DUPLICATE_ARCHIVE_ID");seen.add(r.id);}
 const validation=[],test=[],all=[];
 for(const r of rows.filter(r=>r.regulationConfirmed===true&&r.startMs>=DATES.validation&&r.startMs<DATES.end).sort((a,b)=>a.startMs-b.startMs||String(a.id).localeCompare(String(b.id)))){
  const t=r.startMs-65*M,p=predict(r,rows,t,{simulated:true});if(!p||!ARMS.every(k=>validProb(p[k])))continue;
  const row={id:r.id,competition:r.competition,startMs:r.startMs,y:win(r.hs,r.as),...p};
  if(r.startMs<DATES.test&&r.startMs+2*D<DATES.test)validation.push(row);
  else if(r.startMs>=DATES.test)test.push(row);
  all.push(row);
 }
 // Selection sees only validation rows whose simulated result is available before test.
 const v=rank(validation,ARMS);
 const selected=validation.length>=100?ARMS.slice(1).sort((a,b)=>v[a].logLoss-v[b].logLoss||a.localeCompare(b))[0]:null;
 const per={};for(const c of new Set(test.map(r=>r.competition))){const g=test.filter(r=>r.competition===c);per[c]=rank(g,ARMS);}
 const cross=test.filter(r=>validProb(r.cross));
 return {schema:"goal-distribution-research-v1",dates:DATES,simulated48h:true,actualHistoricalAvailabilityProven:false,previouslyExaminedArchive:true,marketComparisonAvailable:false,autoPromote:false,officialChanged:false,
  archiveN:rows.length,validationN:validation.length,testN:test.length,excludedTargetN:rows.filter(r=>r.regulationConfirmed===true&&r.startMs>=DATES.validation&&r.startMs<DATES.end).length-all.length,selectedByValidationLogLoss:selected,
  validation:v,test:rank(test,ARMS),perCompetition:per,crossMatched:rank(cross,[...ARMS,"cross"]),validationIds:validation.map(r=>r.id),testRows:test};
}
