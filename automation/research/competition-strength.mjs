// Provider-ID strength model, isolated from existing V5/V6 and official picks.
const D=86400000,F=Number.isFinite,S=["win","draw","lose"],clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const id=x=>/^\d+$/.test(String(x??""))&&Number(x)>0;
export const competitionSet=new Set(["uefa.champions","uefa.europa","uefa.europa.conf","afc.champions","afc.cup","jpn.cup"]);
export function normalizeFinal(e,competition,knownAt){
 const h=e?.competitors?.find(x=>x.homeAway==="home"),a=e?.competitors?.find(x=>x.homeAway==="away"),startMs=Date.parse(e?.date);
 if(!e?.completed||!["STATUS_FULL_TIME","STATUS_FINAL"].includes(e.statusName)||!id(e.id)||!id(h?.teamId)||!id(a?.teamId)||String(h.teamId)===String(a.teamId)||!F(startMs)||!F(knownAt)||startMs+2*D>knownAt||![h.score,a.score].every(x=>/^\d+$/.test(String(x??""))&&Number(x)<=30))return null;
 return {competition,id:String(e.id),startMs,knownAt,home:String(h.teamId),away:String(a.teamId),homeName:h.name,awayName:a.name,hs:Number(h.score),as:Number(a.score)};
}
export function dedupFinals(rows){
 const byId=new Map(),bad=new Set(),fingerprint=r=>JSON.stringify([r.competition,r.startMs,r.home,r.away,r.hs,r.as]);
 for(const r of rows){if(byId.has(r.id)&&fingerprint(byId.get(r.id))!==fingerprint(r))bad.add(r.id);byId.set(r.id,r);}
 return {rows:[...byId.values()].filter(r=>!bad.has(r.id)).sort((a,b)=>a.startMs-b.startMs||a.id.localeCompare(b.id)),conflicts:[...bad]};
}
export function eligible(r,asOf,{simulated=false,historyDays=450}={}){
 // A retrospective 48h lag is an explicit simulation, not actual availability.
 return F(asOf)&&F(r.startMs)&&F(r.knownAt)&&r.startMs+2*D<=asOf&&r.startMs>=asOf-historyDays*D&&(simulated||r.knownAt<=asOf);
}
const prob=(x,y)=>{
 const po=l=>{const p=[Math.exp(-l)];for(let i=1;i<=30;i++)p.push(p[i-1]*l/i);const z=p.reduce((a,b)=>a+b,0);return p.map(x=>x/z);};
 const a=po(x),b=po(y),p={win:0,draw:0,lose:0};
 for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++)p[i>j?"win":i===j?"draw":"lose"]+=a[i]*b[j];
 return p;
};
const weight=(r,asOf)=>Math.pow(.5,(asOf-r.startMs)/(120*D));
export function teamStrength(target,rows,asOf,{simulated=false,cross=true,historyDays=450,pooledBase=false}={}){
 if(!id(target.home)||!id(target.away)||target.home===target.away||!competitionSet.has(target.competition))return null;
 const hist=rows.filter(r=>r.id!==target.id&&eligible(r,asOf,{simulated,historyDays})),comp=hist.filter(r=>r.competition===target.competition);
 const stats=new Map();
 for(const r of hist){const v=stats.get(r.competition)??{n:0,w:0,h:0,a:0},w=weight(r,asOf);v.n++;v.w+=w;v.h+=w*r.hs;v.a+=w*r.as;stats.set(r.competition,v);}
 const base=stats.get(target.competition);
 const baseOK=comp.length>=20&&(base?.w??0)>=6;
 if(!baseOK&&!pooledBase)return null;
 const mean=c=>{const v=stats.get(c);return v&&v.n>=12&&v.w>=4?{h:(v.h+6*1.45)/(v.w+6),a:(v.a+6*1.15)/(v.w+6)}:null;};
 const pooled=hist.filter(r=>["uefa.champions","uefa.europa","uefa.europa.conf"].includes(r.competition));
 const pw=pooled.reduce((s,r)=>s+weight(r,asOf),0),poolOK=pooled.length>=40&&pw>=8&&target.competition.startsWith("uefa.");
 const b=baseOK?mean(target.competition):poolOK?{h:(pooled.reduce((s,r)=>s+weight(r,asOf)*r.hs,0)+10*1.45)/(pw+10),a:(pooled.reduce((s,r)=>s+weight(r,asOf)*r.as,0)+10*1.15)/(pw+10)}:null;if(!b)return null;
 // Iterative opponent-adjusted scoring factors, anchored to each competition's
 // own goal environment. Use only provider team ID, never fuzzy names.
 const used=hist.filter(r=>(cross||r.competition===target.competition)&&mean(r.competition)),teams=new Map();
 for(const r of used)for(const [t,o,sc,al,side] of [[r.home,r.away,r.hs,r.as,"h"],[r.away,r.home,r.as,r.hs,"a"]]){
  const m=mean(r.competition),w=weight(r,asOf)*(r.competition===target.competition?1:.55),z=teams.get(t)??[];
  z.push({o,sc:sc/(side==="h"?m.h:m.a),al:al/(side==="h"?m.a:m.h),w,side,competition:r.competition});teams.set(t,z);
 }
 const h=teams.get(target.home)??[],a=teams.get(target.away)??[];
 if(h.length<3||a.length<3||h.reduce((s,r)=>s+r.w,0)<1.5||a.reduce((s,r)=>s+r.w,0)<1.5)return null;
 let factors=new Map([...teams.keys()].map(t=>[t,{attack:1,defense:1}]));
 for(let step=0;step<4;step++){
  const next=new Map();
  for(const [t,g] of teams){let w=0,sc=0,al=0;for(const r of g){const o=factors.get(r.o)??{attack:1,defense:1};w+=r.w;sc+=r.w*r.sc/o.defense;al+=r.w*r.al/o.attack;}next.set(t,{attack:clamp((sc+10)/(w+10),.45,2.2),defense:clamp((al+10)/(w+10),.45,2.2)});}
  factors=next;
 }
 const H=factors.get(target.home),A=factors.get(target.away),lh=clamp(b.h*H.attack*A.defense,.15,5),la=clamp(b.a*A.attack*H.defense,.15,5);
 return {prob:prob(lh,la),leagueN:comp.length,homeN:h.length,awayN:a.length,homeOther:h.filter(r=>r.competition!==target.competition).length,awayOther:a.filter(r=>r.competition!==target.competition).length,lambdaHome:lh,lambdaAway:la,simulated,baseline:baseOK?"SAME_COMPETITION":"POOLED_UEFA_REGULATION",historyDays};
}
export function validProb(p){return !!p&&Object.keys(p).length===3&&S.every(k=>F(p[k])&&p[k]>0&&p[k]<1)&&Math.abs(S.reduce((s,k)=>s+p[k],0)-1)<1e-5;}
export function blend(p,q,w){if(!validProb(p)||!validProb(q)||!F(w)||w<0||w>1)return null;return Object.fromEntries(S.map(k=>[k,p[k]*(1-w)+q[k]*w]));}
export function temperature(p,t){if(!validProb(p)||!F(t)||t<=0)return null;const z=S.reduce((s,k)=>s+p[k]**(1/t),0);return Object.fromEntries(S.map(k=>[k,p[k]**(1/t)/z]));}
const top=p=>[...S].sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
export function metric(rows,k){
 const g=rows.filter(r=>S.includes(r.y)&&validProb(r[k])),n=g.length;
 const hits=g.filter(r=>top(r[k])===r.y).length;
 return {n,hits,hitRate:n?hits/n:null,brier:n?g.reduce((s,r)=>s+S.reduce((a,j)=>a+(r[k][j]-Number(j===r.y))**2,0),0)/n:null,logLoss:n?g.reduce((s,r)=>s-Math.log(r[k][r.y]),0)/n:null};
}
// Fixed small calibration grid, fit on strictly earlier verified observations.
// Conservative fallback: no calibration if fewer than 40 matched observations.
export function fitCalibration(rows,cutoff,{min=40}={}){
 const train=rows.filter(r=>F(r.verifiedAt)&&r.verifiedAt<cutoff&&F(r.asOf)&&r.asOf<r.verifiedAt&&validProb(r.market)&&validProb(r.raw)&&S.includes(r.y));
 if(train.length<min)return {n:train.length,weight:0,t:1,reason:"INSUFFICIENT_CALIBRATION_SAMPLE"};
 let best=null;
 for(const w of [0,.1,.2,.35])for(const t of [1,1.1,1.25]){
  const g=train.map(r=>({...r,p:temperature(blend(r.market,r.raw,w),t)})),m=metric(g,"p");
  const objective=m.logLoss+.01*w*w+.005*(t-1)**2;
  if(!best||objective<best.objective)best={n:train.length,weight:w,t,objective,reason:"FIT_PRIOR_ONLY"};
 }
 return best;
}
