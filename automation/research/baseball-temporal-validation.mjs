// Fixed retrospective experiment. No live state writes, no actual target lineup.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {validateSeason} from "./baseball-season-archive.mjs";
import {scoringModel} from "./sport-specific.mjs";
import {repairDirectory} from "./npb-delay-repair.mjs";
const D=86400000,M=60000,LAG=2*D,MIN_TEAM=5;
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const read=(d,n)=>JSON.parse(readFileSync(d+"/"+n,"utf8"));
const sig=x=>1/(1+Math.exp(-Math.max(-35,Math.min(35,x))));
const clip=p=>Math.min(.999999,Math.max(.000001,p));
const logit=p=>Math.log(clip(p)/(1-clip(p)));
const count=x=>Number.isInteger(x)&&x>=0;
export const canonicalPlayerId=(x,league)=>{
 const raw=String(x??""),m=(league==="NPB"?/^(\d+)(?:\.0+)?$/:/^(\d+)$/).exec(raw);
 if(!m||!Number.isSafeInteger(Number(m[1]))||Number(m[1])<=0)return null;
 return String(Number(m[1]));
};
const pid=canonicalPlayerId;
const normalizeName=x=>String(x??"").normalize("NFKC").replace(/\s+/g,"");
const npbNameAliases={
 "1600121":{names:["拓也","矢崎拓也"],source:"https://www.yakult-swallows.co.jp/news/detail/31842"},
 "2000099":{names:["颯","中川颯"],source:"https://sp.baystars.co.jp/news/2025/11/1118_01.php"},
 "1600108":{names:["石垣勝海","石垣雅海"],source:"https://www.marines.co.jp/news/detail/202600766108.html"},
 "2000073":{names:["仲三河優太","仲三優太"],source:"https://www.seibulions.jp/news/detail/202600632674.html"}
};
const avg=(a)=>a.reduce((n,x)=>n+x,0)/a.length;
const sum=(a,k)=>a.every(x=>count(x[k]))?a.reduce((n,x)=>n+x[k],0):null;
const round=x=>Number(x.toFixed(6));
export function eligiblePrior(r,target){
 return r.id!==target.id&&r.league===target.league&&r.date<target.date&&r.start+LAG<=target.start-65*M;
}
function fromSchedule(s){
 validateSeason(s);
 return s.rows.map(([id,date,start,h,a,hs,as])=>({id,league:s.league,season:s.season,date,start:Date.parse(start),h,a,hs,as}));
}
export function validateBox(b,r){
 if(!b||String(b.archiveGameId??b.gameId)!==r.id||b.date!==r.date||Date.parse(b.reportedStart)!==r.start||b.availability!=="POSTGAME_ONLY"||b.historicalPregameLineupProven!==false)throw Error("BOX_GAME");
 const all=new Set();
 for(const [side,t,sc,against] of [["home",r.h,r.hs,r.as],["away",r.a,r.as,r.hs]]){
  const s=b[side];
  if(s?.teamId!==t||!Array.isArray(s.batting)||!Array.isArray(s.pitching)||!s.batting.length||!s.pitching.length)throw Error("BOX_TEAM");
  const batting=s.batting.map(p=>pid(p.id,r.league)),pitching=s.pitching.map(p=>pid(p.id,r.league));
  if([...batting,...pitching].includes(null)||new Set(batting).size!==batting.length||new Set(pitching).size!==pitching.length)throw Error("BOX_PLAYER_ID");
  for(const id of new Set([...batting,...pitching])){if(all.has(id))throw Error("BOX_PLAYER_BOTH_TEAMS");all.add(id);}
  const starters=s.pitching.filter(p=>p.role==="ACTUAL_STARTER");
  if(starters.length!==1||pid(starters[0].id,r.league)!==pid(s.actualStarter?.id,r.league)||s.pitching.some(p=>!["ACTUAL_STARTER","ACTUAL_RELIEF"].includes(p.role)))throw Error("BOX_ROLE");
  if(sum(s.pitching,"runs")!==against)throw Error("BOX_PITCH_RUNS");
  if(r.league==="NPB"&&sum(s.batting,"runs")!==sc)throw Error("BOX_BAT_RUNS");
  if(s.batting.some(p=>["ab","h","bb","hbp","sf","totalBases","pa"].some(k=>!count(p[k]))||p.h>p.ab||p.totalBases<p.h||p.totalBases>4*p.h)||s.pitching.some(p=>["outs","er","h","bb","k","pitches"].some(k=>!count(p[k]))||p.er>p.runs))throw Error("BOX_METRIC");
  const relief=s.pitching.filter(p=>p.role==="ACTUAL_RELIEF");
  if(s.relief?.appearances!==relief.length||s.relief.pitches!==sum(relief,"pitches")||s.relief.outs!==sum(relief,"outs"))throw Error("BOX_RELIEF");
 }
 return b;
}
export function linkBoxes(games,boxes){
 const index=new Map(games.map(r=>[r.id,r])),groups=new Map(),accepted=new Map(),rejected={};
 for(const b of boxes){const id=String(b.archiveGameId??b.gameId),a=groups.get(id)??[];a.push(b);groups.set(id,a);}
 for(const [id,a] of groups){try{if(a.length!==1||!index.has(id))throw Error("BOX_DUPLICATE_OR_UNKNOWN");accepted.set(id,validateBox(a[0],index.get(id)));}catch(e){const k=String(e.message??e);rejected[k]=(rejected[k]??0)+1;}}
 const names=new Map();let normalizedRows=0;
 for(const b of accepted.values())for(const side of ["home","away"])for(const p of [...b[side].batting,...b[side].pitching]){
  const id=pid(p.id,games[0].league),n=normalizeName(p.name);
  if(String(p.id)!==id)normalizedRows++;
  if(n){const a=names.get(id)??new Set();a.add(n);names.set(id,a);}
 }
 const knownAliases=[],unresolved=[];
 for(const [id,ns] of names)if(ns.size>1){
  const a=games[0].league==="NPB"?npbNameAliases[id]:null;
  if(a&&[...ns].every(n=>a.names.includes(n)))knownAliases.push({id,names:[...ns].sort(),source:a.source});
  else unresolved.push({id,names:[...ns].sort()});
 }
 // No inferred name-based merges. Quarantine any unresolved ID's entire box.
 const bad=new Set(unresolved.map(x=>x.id));
 for(const [id,b] of accepted)if(["home","away"].some(s=>[...b[s].batting,...b[s].pitching].some(p=>bad.has(pid(p.id,games[0].league))))){
  accepted.delete(id);rejected.BOX_UNRESOLVED_NAME_ID=(rejected.BOX_UNRESOLVED_NAME_ID??0)+1;
 }
 return {accepted,rejected,identityAudit:{normalizedRows,knownAliases,unresolved,sourceNamespace:games[0].league,canonicalIdCount:names.size}};
}
function teamHistory(prior,team){return prior.filter(x=>x.h===team||x.a===team).sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));}
function teamForm(p,team){
 const last=p.slice(-10),sc=r=>r.h===team?r.hs:r.as,ag=r=>r.h===team?r.as:r.hs;
 return {wins:avg(last.map(r=>Number(sc(r)>ag(r))+.5*Number(sc(r)===ag(r)))),margin:avg(last.map(r=>sc(r)-ag(r)))};
}
function playerProfile(history,team,boxes){
 // Require five most recent eligible completed games, all with valid player evidence.
 // Do not condition inclusion on target game's box or actual starters.
 const recent=history.slice(-5);if(recent.length<5||recent.some(r=>!boxes.has(r.id)))return null;
 const sides=recent.map(r=>{const b=boxes.get(r.id);return r.h===team?b.home:b.away;});
 if(sides.some(s=>s.teamId!==team))return null;
 const bat=sides.flatMap(s=>s.batting),sp=sides.map(s=>s.actualStarter),rp=sides.flatMap(s=>s.pitching.filter(p=>p.role==="ACTUAL_RELIEF"));
 const perPlayer=new Map();for(const p of bat){const k=pid(p.id,recent[0].league),a=perPlayer.get(k)??[];a.push(p);perPlayer.set(k,a);}
 // Historical contributors weighted by prior plate appearances, never target roster.
 const contributors=[...perPlayer.values()].map(a=>{const ab=sum(a,"ab"),h=sum(a,"h"),bb=sum(a,"bb"),hp=sum(a,"hbp"),sf=sum(a,"sf"),tb=sum(a,"totalBases"),pa=sum(a,"pa");return {pa,ops:ab>0&&ab+bb+hp+sf>0?(h+bb+hp)/(ab+bb+hp+sf)+tb/ab:null};}).filter(a=>a.ops!==null&&a.pa>0);
 if(!contributors.length||sum(sp,"outs")<=0||sum(rp,"outs")<=0)return null;
 const pa=contributors.reduce((n,p)=>n+p.pa,0),ops=contributors.reduce((n,p)=>n+p.pa*p.ops,0)/pa;
 return [ops,27*sum(sp,"er")/sum(sp,"outs"),3*(sum(sp,"h")+sum(sp,"bb"))/sum(sp,"outs"),27*sum(sp,"k")/sum(sp,"outs"),27*sum(rp,"er")/sum(rp,"outs"),sum(rp,"pitches")/5];
}
export function makeFeatures(target,all,boxes){
 const prior=all.filter(r=>eligiblePrior(r,target)),h=teamHistory(prior,target.h),a=teamHistory(prior,target.a);
 if(h.length<MIN_TEAM||a.length<MIN_TEAM)return null;
 const f={sport:"야구",league:target.league,home:String(target.h),away:String(target.a)};
 const rows=prior.map(r=>({sport:"야구",league:r.league,home:String(r.h),away:String(r.a),startMs:r.start,featureDateOnly:true,knownAt:r.start+LAG,final:{homeScore:r.hs,awayScore:r.as}}));
 const asOf=target.start-65*M,base=scoringModel(f,rows,asOf);if(!base)return null;
 const decisive=prior.filter(r=>r.hs!==r.as),homeWins=decisive.filter(r=>r.hs>r.as).length;
 const homePrior=(homeWins+10)/(decisive.length+20),hf=teamForm(h,target.h),af=teamForm(a,target.a);
 const team=[logit(base.prob.win),hf.wins-af.wins,hf.margin-af.margin,Math.min(14,(target.start-h.at(-1).start)/D)-Math.min(14,(target.start-a.at(-1).start)/D)];
 const hp=playerProfile(h,target.h,boxes),ap=playerProfile(a,target.a,boxes);
 return {id:target.id,league:target.league,season:target.season,date:target.date,asOf,latestEvidenceMs:Math.max(...prior.map(r=>r.start+LAG)),priorN:prior.length,homePrior,v5:base.prob.win,team,player:hp&&ap?[...team,...hp.map((x,i)=>x-ap[i])]:null,y:target.hs===target.as?null:Number(target.hs>target.as)};
}
export function fit(rows,key){
 if(rows.length<100||rows.some(r=>r.y===null||!r[key]||r.season!==2025))return null;
 const n=rows.length,k=rows[0][key].length,mean=Array.from({length:k},(_,j)=>avg(rows.map(r=>r[key][j]))),sd=mean.map((m,j)=>Math.max(.000001,Math.sqrt(avg(rows.map(r=>(r[key][j]-m)**2))))),w=Array(k+1).fill(0);
 const xs=rows.map(r=>[1,...r[key].map((x,j)=>(x-mean[j])/sd[j])]);
 // Fixed hyperparameters, no tuning on 2026.
 for(let i=0;i<600;i++){const g=Array(k+1).fill(0);for(let j=0;j<n;j++){const err=sig(xs[j].reduce((z,x,l)=>z+x*w[l],0))-rows[j].y;for(let l=0;l<=k;l++)g[l]+=err*xs[j][l]/n;}for(let l=0;l<=k;l++)w[l]-=.08*(g[l]+(l?.03*w[l]:0));}
 return {mean,sd,w,trainN:n,trainHash:hash(rows.map(r=>r.id)),key,trainSeason:2025};
}
export function predict(model,r){const xs=[1,...r[model.key].map((x,j)=>(x-model.mean[j])/model.sd[j])];return sig(xs.reduce((z,x,j)=>z+x*model.w[j],0));}
function metrics(rows,fn){
 let hit=0,brier=0,loss=0;for(const r of rows){const p=clip(fn(r));hit+=Number(Number(p>=.5)===r.y);brier+=2*(p-r.y)**2;loss-=Math.log(r.y?p:1-p);}
 const n=rows.length;return {graded:n,hits:hit,hitRate:n?round(hit/n):null,brier:n?round(brier/n):null,logLoss:n?round(loss/n):null};
}
function compare(train,test,player){
 const key=player?"player":"team",tr=train.filter(r=>r[key]),te=test.filter(r=>r[key]),teamModel=fit(tr,"team"),playerModel=player?fit(tr,"player"):null;
 if(!teamModel||!te.length||player&&!playerModel)return {status:"INSUFFICIENT_MATCHED_DATA",train:tr.length,test:te.length};
 const arms={homePrior:r=>r.homePrior,v5:r=>r.v5,teamFit:r=>predict(teamModel,r)};if(playerModel)arms.playerFit=r=>predict(playerModel,r);
 const results=Object.fromEntries(Object.entries(arms).map(([k,f])=>[k,metrics(te,f)])),paired={};
 for(const [k,f] of Object.entries(arms)){let both=0,v5Only=0,candidateOnly=0,neither=0;for(const r of te){const v=Number(r.v5>=.5)===r.y,c=Number(f(r)>=.5)===r.y;if(v&&c)both++;else if(v)v5Only++;else if(c)candidateOnly++;else neither++;}paired[k]={both,v5Only,candidateOnly,neither};}
 return {status:"REVIEW_ONLY",train:tr.length,test:te.length,testIdHash:hash(te.map(r=>r.id)),results,paired,models:{teamModel,playerModel},predictions:te.map(r=>({id:r.id,date:r.date,asOf:r.asOf,latestEvidenceMs:r.latestEvidenceMs,y:r.y,priorN:r.priorN,...Object.fromEntries(Object.entries(arms).map(([k,f])=>[k,round(f(r))]))}))};
}
export function evaluate(games,boxes){
 const ordered=[...games].sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
 if(new Set(ordered.map(r=>r.id)).size!==ordered.length)throw Error("GAME_DUPLICATE");
 const linked=linkBoxes(ordered,boxes),features=ordered.map(r=>makeFeatures(r,ordered,linked.accepted)).filter(Boolean);
 if(features.some(r=>r.latestEvidenceMs>r.asOf))throw Error("TEMPORAL_LEAK");
 const train=features.filter(r=>r.season===2025&&r.y!==null),test=features.filter(r=>r.season===2026&&r.y!==null);
 return {league:ordered[0].league,archiveGames:ordered.length,linkedBoxes:linked.accepted.size,rejectedBoxes:linked.rejected,identityAudit:linked.identityAudit,tiesExcluded:features.filter(r=>r.y===null).length,trainEligible:train.length,testEligible:test.length,team:compare(train,test,false),player:compare(train,test,true),trainingApproved:false};
}
async function main(dir){
 const repair=await repairDirectory(dir),reports=[];
 for(const league of ["MLB","KBO","NPB"]){
  const games=[],boxes=[];
  for(const year of [2025,2026]){
   let s;
   if(league==="KBO")s=JSON.parse(readFileSync(new URL("./history/kbo-"+year+"-season-review.json",import.meta.url),"utf8"));
   if(league==="MLB"){s=read(dir,"mlb-"+year+"-season-review.json");boxes.push(...read(dir,"mlb-"+year+"-boxscore-review.json").rows);}
   if(league==="NPB"){s=year===2025?read(dir,"npb-2025-schedule-validated-v2.json"):read(dir,"npb-2026-corrected-schedule-review.json").corrected;boxes.push(...(year===2025?read(dir,"npb-2025-players-validated-v2.json"):read(dir,"npb-2026-corrected-player-review.json")).boxes);}
   games.push(...fromSchedule(s));
  }
  reports.push(evaluate(games,boxes));
 }
 const out={schema:"baseball-temporal-validation-v1",cutoffMinutes:65,simulatedAvailabilityHours:48,trainingSeason:2025,evaluationSeason:2026,actualHistoricalAvailabilityProven:false,blindHoldout:false,usesTargetBoxOrLineup:false,officialChanged:false,autoPromote:false,trainingApproved:false,repair,reports};
 writeFileSync(dir+"/temporal-validation-report.json",JSON.stringify(out)+"\n",{flag:"wx"});
 console.log("BASEBALL_TEMPORAL_VALIDATION "+JSON.stringify(reports.map(r=>({...r,team:{...r.team,predictions:undefined},player:{...r.player,predictions:undefined}}))));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv[2]??"/tmp/baseball-temporal");
