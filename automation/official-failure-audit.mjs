// Immutable published-result diagnostic (never a model fitter or a publisher).
// Include every settled MISS/HIT. Unknown data is explicitly grouped, never
// imputed; team/odds buckets are descriptive, not deployable decision rules.
const F=Number.isFinite;
const norm=x=>String(x??"").normalize("NFKC").trim();
const groupName=(...a)=>JSON.stringify(a.map(x=>x??"미확보"));
export function marketGroup(s){
 const t=norm(s);
 if(t==="승무패")return "일반 승무패";
 if(/^H\s*[+-]?\d/.test(t))return "핸디캡";
 if(/^U\/O\s*\d/.test(t))return "언더오버";
 if(t==="SUM")return "홀짝";
 return t||"미확보";
}
const band=(x,limits,labels)=>F(x)?labels[limits.findIndex(v=>x<v)===-1?labels.length-1:limits.findIndex(v=>x<v)]:"미확보";
const probabilityBand=x=>band(x,[40,50,60,70],["40% 미만","40~50% 미만","50~60% 미만","60~70% 미만","70% 이상"]);
const oddsBand=x=>band(x,[1.5,2,3,5],["1.50 미만","1.50~2.00 미만","2.00~3.00 미만","3.00~5.00 미만","5.00 이상"]);
const totalBand=x=>band(x,[2,2.5,3,3.5],["2 미만","2~2.5 미만","2.5~3 미만","3~3.5 미만","3.5 이상"]);
const diffBand=x=>band(x,[-1,-.5,.5,1],["−1 미만","−1~−0.5 미만","−0.5~0.5 미만","0.5~1 미만","1 이상"]);
const gapBand=x=>band(x,[-2,-1,1,2],["−2 미만","−2~−1 미만","−1~1 미만","1~2 미만","2 이상"]);
function interval(hit,n){
 if(!n)return null;const p=hit/n,z=1.96,d=1+z*z/n,m=(p+z*z/(2*n))/d,r=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [Math.max(0,m-r),Math.min(1,m+r)];
}
function stat(rows){
 const r=rows.filter(x=>["HIT","MISS"].includes(x.status)),n=r.length,hit=r.filter(x=>x.status==="HIT").length,p=r.filter(x=>F(x.prob)&&x.prob>=0&&x.prob<=100);
 const y=x=>Number(x.status==="HIT");
 const actualDraw=r.filter(x=>x.actual==="무").length,drawPred=r.filter(x=>x.pick==="무").length,drawHit=r.filter(x=>x.pick==="무"&&x.actual==="무"&&x.status==="HIT").length;
 return {markets:rows.length,settled:n,fixtures:new Set(r.map(x=>x.id)).size,hit,miss:n-hit,unresolved:rows.length-n,accuracy:n?hit/n:null,wilson95:interval(hit,n),smallSample:n<20,probabilityN:p.length,meanPickProbability:p.length?p.reduce((s,x)=>s+x.prob/100,0)/p.length:null,selectedEventBrier:p.length?p.reduce((s,x)=>s+(x.prob/100-y(x))**2,0)/p.length:null,selectedEventLogLoss:p.length?p.reduce((s,x)=>s-Math.log(Math.max(1e-12,y(x)?x.prob/100:1-x.prob/100)),0)/p.length:null,actualDraw,drawPred,drawHit,drawRecall:actualDraw?drawHit/actualDraw:null,drawPrecision:drawPred?drawHit/drawPred:null};
}
function group(rows,key){
 const a=new Map();for(const r of rows){const k=key(r),g=a.get(k)??[];g.push(r);a.set(k,g);}return [...a].map(([key,g])=>({key,...stat(g)})).sort((a,b)=>b.settled-a.settled||a.key.localeCompare(b.key));
}
export function analyzePublishedHistory(history){
 if(!Array.isArray(history?.records))throw Error("FAILURE_AUDIT_SCHEMA");
 const ids=new Set(),identities=new Set(),all=[],top=[],excluded={unverified:0,noPregame:0},quality={recent5Both:0,recent10Both:0,venueBoth:0,lineupBoth:0,expectedGoals:0};
 for(const r of history.records){
  const id=r.id,identity=groupName(r.sport,r.league,norm(r.home).replace(/\s/g,""),norm(r.away).replace(/\s/g,""),r.startMs);
  if(typeof id!=="string"||!id||ids.has(id)||identities.has(identity))throw Error("FAILURE_AUDIT_DUPLICATE_FIXTURE");
  ids.add(id);identities.add(identity);
  if(r.status!=="VERIFIED"){excluded.unverified++;continue;}
  if(!F(r.capturedAt)||!F(r.startMs)||r.capturedAt<=0||r.capturedAt>=r.startMs)excluded.noPregame++;
  const h=r.pre?.expectedHome,a=r.pre?.expectedAway,hs=r.result?.homeScore,as=r.result?.awayScore,soccer=r.sport==="축구";
  const e=soccer&&[h,a].every(F),z=soccer&&[hs,as].every(F),expTotal=e?h+a:null,expDiff=e?h-a:null,actualTotal=z?hs+as:null,actualDiff=z?hs-as:null;
  if(e)quality.expectedGoals++;
  if(soccer&&r.pre?.homeRecentSample>=5&&r.pre?.awayRecentSample>=5)quality.recent5Both++;
  if(soccer&&r.pre?.homeRecentSample>=10&&r.pre?.awayRecentSample>=10)quality.recent10Both++;
  if(soccer&&r.pre?.homeVenueSample>0&&r.pre?.awayVenueSample>0)quality.venueBoth++;
  // A lineup status alone is not bilateral proof of confirmed starters.
  const context={id,sport:r.sport,league:r.league,home:r.home,away:r.away,expTotal,expDiff,actualTotal,actualDiff,goalError:e&&z?Math.abs(actualDiff-expDiff):null,totalError:e&&z?Math.abs(actualTotal-expTotal):null,form:soccer&&r.pre?.homeRecentSample>=5&&r.pre?.awayRecentSample>=5?"양팀 최근5 확보":"부족/해당없음"};
  const markets=new Set();
  for(const m of r.markets??[]){
   if(typeof m.key!=="string"||markets.has(m.key))throw Error("FAILURE_AUDIT_DUPLICATE_MARKET");
   markets.add(m.key);
   const line=String(m.market).match(/^H\s*([+-]?\d+(?:\.\d+)?)$/);
   all.push({...context,market:marketGroup(m.market),label:m.market,line:line?Number(line[1]):null,pick:m.pick,actual:m.actualLabel,status:m.resultStatus,prob:m.probability,odds:m.odds,marketProb:m.marketProbability});
  }
  if(r.top1)top.push({...context,status:r.top1.resultStatus,pick:r.top1.pick,actual:r.top1.actualLabel,prob:r.top1.probability,odds:r.top1.odds,market:marketGroup(r.top1.market)});
 }
 const soccer=all.filter(r=>r.sport==="축구"),handicap=soccer.filter(r=>r.line!==null),parity=soccer.filter(r=>r.market==="홀짝");
 return {schema:"official-failure-audit-v1",diagnosticOnly:true,publication:history.publishedAt,verifiedFixtures:history.records.length-excluded.unverified,excluded,overall:stat(all),top1:stat(top),quality:{...quality,lineupBoth:null,actualXg:"NOT_PUBLISHED",coachTactics:"NOT_PUBLISHED",rest:"NOT_PUBLISHED",recentScoreDistribution:"NOT_PUBLISHED"},dimensions:{
  sport:group(all,r=>r.sport),league:group(all,r=>groupName(r.sport,r.league)),market:group(all,r=>r.market),sportMarket:group(all,r=>groupName(r.sport,r.market)),leagueMarket:group(all,r=>groupName(r.sport,r.league,r.market)),
  homeTeam:group(all,r=>groupName(r.sport,r.league,r.home)),awayTeam:group(all,r=>groupName(r.sport,r.league,r.away)),
  confidence:group(all,r=>groupName(r.market,probabilityBand(r.prob))),odds:group(all,r=>groupName(r.market,oddsBand(r.odds))),
  selectedMarketProbability:group(all,r=>groupName(r.market,probabilityBand(r.marketProb))),
  expectedTotal:group(soccer,r=>groupName(r.market,totalBand(r.expTotal))),expectedMargin:group(soccer,r=>groupName(r.market,diffBand(r.expDiff))),
  actualMargin:group(soccer,r=>groupName(r.market,gapBand(r.actualDiff))),actualTotal:group(soccer,r=>groupName(r.market,totalBand(r.actualTotal))),
  marginError:group(soccer,r=>groupName(r.market,band(r.goalError,[.5,1,2],["0.5 미만","0.5~1 미만","1~2 미만","2 이상"]))),
  totalError:group(soccer,r=>groupName(r.market,band(r.totalError,[.5,1,2],["0.5 미만","0.5~1 미만","1~2 미만","2 이상"]))),
  handicapLine:group(handicap,r=>String(r.line)),adjustedExpectedMargin:group(handicap,r=>groupName(r.line,diffBand(F(r.expDiff)?r.expDiff+r.line:null))),formAvailability:group(soccer,r=>groupName(r.market,r.form)),
  top1Market:group(top,r=>r.market),top1League:group(top,r=>r.league)
 },parity:{...stat(parity),nullBenchmark:.5,aboveChanceEstablished:parity.length>0&&stat(parity).wilson95?.[0]>.5},limitations:["Selected-event binary scores are not full multiclass Brier/log loss.","Market odds bands reflect the chosen selection only; exact favorite/underdog ranking requires all frozen offers.","Market-level intervals are descriptive; markets from a fixture are correlated.","Team/league splits are descriptive; n<20 is flagged, not deleted.","Actual score and errors are postmatch diagnostics only; never used as target features."]};
}
