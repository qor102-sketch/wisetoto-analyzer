// Isolated score research. No official predictions, locks or market records changed.
import {predict,scoreProb} from "./goal-distribution-research.mjs";
import {validProb,metric,blend} from "./competition-strength.mjs";
import {score} from "./draw-calibration-audit.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"],clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const domestic=new Set(["eng.1","esp.1","ita.1","ger.1","fra.1","ned.1","por.1"]);
export function venueRates(target,rows,t,{simulated=false,half=120}={}){
 if(!F(t)||!F(target.startMs)||t>target.startMs-65*M||!F(half)||half<=0)return null;
 const hist=rows.filter(r=>r.id!==target.id&&r.competition===target.competition&&r.regulationConfirmed===true&&F(r.startMs)&&F(r.knownAt)&&r.startMs+2*D<=t&&r.startMs>=t-730*D&&(simulated||r.knownAt<=t)&&r.home!==r.away&&[r.hs,r.as].every(x=>Number.isInteger(x)&&x>=0&&x<=30));
 const w=r=>2**(-(t-r.startMs)/(D*half)),sw=hist.reduce((s,r)=>s+w(r),0);
 const bh=(hist.reduce((s,r)=>s+w(r)*r.hs,0)+8*1.45)/(sw+8),ba=(hist.reduce((s,r)=>s+w(r)*r.as,0)+8*1.15)/(sw+8);
 const groups=new Map();for(const r of hist)for(const [id,opp,sc,al,h] of [[r.home,r.away,r.hs/bh,r.as/ba,true],[r.away,r.home,r.as/ba,r.hs/bh,false]]){
  const g=groups.get(id)??[];g.push({opp,sc,al,h,w:w(r)});groups.set(id,g);}
 if(hist.length<30||(groups.get(target.home)?.length??0)<5||(groups.get(target.away)?.length??0)<5)return null;
 const neutral={atk:1,def:1},init=()=>({all:neutral,h:neutral,a:neutral});let factors=new Map([...groups.keys()].map(k=>[k,init()]));
 for(let i=0;i<4;i++){
  const next=new Map();for(const [id,g] of groups){
   const stats={all:{n:0,x:0,y:0},h:{n:0,x:0,y:0},a:{n:0,x:0,y:0}};
   for(const r of g){const o=factors.get(r.opp)[r.h?"a":"h"],side=r.h?"h":"a";for(const k of ["all",side]){const z=stats[k];z.n+=r.w;z.x+=r.w*r.sc/o.def;z.y+=r.w*r.al/o.atk;}}
   const fit=(z,p,k)=>({atk:clamp((z.x+k*p.atk)/(z.n+k),.4,2.5),def:clamp((z.y+k*p.def)/(z.n+k),.4,2.5)});
   const all=fit(stats.all,neutral,8);next.set(id,{all,h:fit(stats.h,all,10),a:fit(stats.a,all,10)});
  }factors=next;
 }
 const h=factors.get(target.home).h,a=factors.get(target.away).a;
 return {lh:clamp(bh*h.atk*a.def,.15,5),la:clamp(ba*a.atk*h.def,.15,5),homeVenueN:groups.get(target.home).filter(r=>r.h).length,awayVenueN:groups.get(target.away).filter(r=>!r.h).length,leagueN:hist.length};
}
// Shared Poisson score component cancels in score difference. Positive correlation
// increases draws in balanced matches without changing marginal expected goals.
export function sharedDraw(lh,la,fraction){
 if(!F(fraction)||fraction<0||fraction>.6)throw Error("BAD_SHARED_FRACTION");
 const shared=Math.min(lh,la)*fraction;
 return scoreProb(lh-shared,la-shared);
}
const arms=["venue120","venue240","shared15","shared30","venueShared15","venueShared30","venueElo"];
const top=p=>[...S].sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
function summarize(g,keys){return Object.fromEntries(keys.map(k=>[k,score(g,k)]));}
export function venueReplay(base,extended){
 const cut=Date.UTC(2026,0,1),end=Date.UTC(2026,9,1),fit=[],test=[];
 for(const r of base.filter(r=>domestic.has(r.competition)&&r.regulationConfirmed&&r.startMs>=Date.UTC(2025,7,1)&&r.startMs<end).sort((a,b)=>a.startMs-b.startMs||String(a.id).localeCompare(String(b.id)))){
  const t=r.startMs-65*M,p=predict(r,base,t,{simulated:true}),q=predict(r,extended,t,{simulated:true}),v=venueRates(r,extended,t,{simulated:true}),slow=venueRates(r,extended,t,{simulated:true,half:240});
  if(!p||!q||!v||!slow)continue;
  const venue120=scoreProb(v.lh,v.la),row={id:r.id,competition:r.competition,startMs:r.startMs,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw",old:p.p120,long:q.p120,venue120,venue240:scoreProb(slow.lh,slow.la),shared15:sharedDraw(q.meanHome,q.meanAway,.15),shared30:sharedDraw(q.meanHome,q.meanAway,.3),venueShared15:sharedDraw(v.lh,v.la,.15),venueShared30:sharedDraw(v.lh,v.la,.3),venueElo:blend(venue120,q.elo,.5)};
  if(!["old","long",...arms].every(k=>validProb(row[k])))continue;
  if(r.startMs+2*D<cut)fit.push(row);else if(r.startMs>=cut)test.push(row);
 }
 if(fit.length<100)throw Error("FIT_TOO_SMALL");
 const choose=g=>[...arms,"long"].sort((a,b)=>metric(g,a).logLoss-metric(g,b).logLoss||a.localeCompare(b))[0];
 const selected=choose(fit),fr=fit.filter(r=>r.competition==="fra.1"),frSelected=fr.length>=100?choose(fr):selected;
 const rows=test.map(r=>({...r,selected:r[selected],frPolicy:r[r.competition==="fra.1"?frSelected:selected]}));
 const keys=["old","long",...arms,"selected","frPolicy"];
 const paired={both:0,candidateOnly:0,baselineOnly:0,neither:0};for(const r of rows){const a=top(r.selected)===r.y,b=top(r.old)===r.y;paired[a?(b?"both":"candidateOnly"):(b?"baselineOnly":"neither")]++;}
 return {fitN:fit.length,frFitN:fr.length,selected,frSelected,fit:summarize(fit,["old","long",...arms]),testN:rows.length,test:summarize(rows,keys),paired,france:summarize(rows.filter(r=>r.competition==="fra.1"),keys),byLeague:Object.fromEntries([...new Set(rows.map(r=>r.competition))].map(c=>[c,summarize(rows.filter(r=>r.competition===c),["old","long","selected","frPolicy"])])),fitIds:fit.map(r=>r.id),rows,simulated48h:true,previouslyExaminedArchive:true,marketComparisonAvailable:false,officialChanged:false,autoPromote:false};
}
