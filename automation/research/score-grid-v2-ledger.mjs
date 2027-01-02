// Separate prospective campaign; no import of any previously stored v1 locks.
// The v1 builder validates a NEW live snapshot solely as source provenance.
import {digest,assertLedger as assertV1,emptyLedger as emptyV1,independentlyGrade} from "./score-grid-ledger.mjs";
import {scoreGridCandidates} from "./score-grid-candidates.mjs";
export const V2="score-grid-v2-20270102-fixed-lines",SCHEMA="wisetoto-score-grid-ledger-v2";
const M=60000,D=86400000,keys={threeWay:["승","무","패"],total:["언더","오버"]},F=Number.isSafeInteger;
const seal=x=>({...x,digest:digest(x)}),sealed=x=>{if(!x)return false;const {digest:d,...body}=x;return d===digest(body);};
const pick=(p,k)=>[...keys[k]].sort((a,b)=>p[b]-p[a])[0],clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const exactKeys=(p,ks)=>p&&Object.keys(p).length===ks.length&&ks.every(k=>Number.isFinite(p[k])&&p[k]>0&&p[k]<1)&&Math.abs(ks.reduce((s,k)=>s+p[k],0)-1)<1e-6;
export function emptyV2(createdAt){if(!F(createdAt))throw Error("V2_CREATION_TIME");return {schema:SCHEMA,version:V2,createdAt,locks:[],results:[],attempts:[]};}
function rates(rows,position,weighted,opposition,league){
 let n=0,gf=0,ga=0,venueN=0,vgf=0,vga=0,venueCount=0;
 for(let i=0;i<rows.length;i++){
  const r=rows[i],w=weighted?Math.pow(.85,i):1;let sc=r[r.teamSide==="home"?"homeScore":"awayScore"],co=r[r.teamSide==="home"?"awayScore":"homeScore"];
  if(opposition){
   const o=opposition.find(x=>x.fixtureId===r.id),p=o?.prior;
   if(!o?.opponentId||!Array.isArray(p)||p.length<3||p.length>5||new Set(p.map(x=>x.id)).size!==p.length||
   p.some(x=>!F(x.startMs)||x.startMs>=Date.parse(r.startTime)||x.startMs<Date.parse(r.startTime)-90*D||x.id===r.id||x.league!==league||![x.homeScore,x.awayScore].every(n=>Number.isInteger(n)&&n>=0&&n<=20)||(x.homeId!==o.opponentId&&x.awayId!==o.opponentId)))return null;
   const attack=(p.reduce((a,x)=>a+(x.homeId===o.opponentId?x.homeScore:x.awayScore),0)+2*1.35)/(p.length+2);
   const defence=(p.reduce((a,x)=>a+(x.homeId===o.opponentId?x.awayScore:x.homeScore),0)+2*1.35)/(p.length+2);
   sc/=clamp(defence/1.35,.65,1.5);co/=clamp(attack/1.35,.65,1.5);
  }
  n+=w;gf+=w*sc;ga+=w*co;if(r.teamSide===position){venueCount++;venueN+=w;vgf+=w*sc;vga+=w*co;}
 }
 const smooth=(x,y)=>(x+2*1.35)/(y+2);
 return {gf:smooth(gf,n),ga:smooth(ga,n),venueCount,vgf:smooth(vgf,venueN),vga:smooth(vga,venueN)};
}
export function expected(base,n,weighted=false,opponents=null){
 const f=base.form,league=f.providerLeague;if(!f||f.home.fixtures.length<n||f.away.fixtures.length<n)return null;
 if(opponents&&(!Array.isArray(opponents.home)||!Array.isArray(opponents.away)||opponents.home.length<n||opponents.away.length<n))return null;
 const h=rates(f.home.fixtures.slice(0,n),"home",weighted,opponents?.home,league),a=rates(f.away.fixtures.slice(0,n),"away",weighted,opponents?.away,league);
 if(!h||!a)return null;
 const blend=(x,y,vx,vy)=>h.venueCount>=3&&a.venueCount>=3?((x+y)/2*2+(vx+vy)/2)/3:(x+y)/2;
 return {expectedHome:blend(h.gf,a.ga,h.vgf,a.vga),expectedAway:blend(a.gf,h.ga,a.vgf,h.vga),venueUsed:h.venueCount>=3&&a.venueCount>=3};
}
function boost(p,line){if(line!==-1&&line!==1)return {...p};const weight=line===-1?1.12:1.18,den=1+p["무"]*(weight-1);return {승:p["승"]/den,무:p["무"]*weight/den,패:p["패"]/den};}
function candidates(base,m,opponents){
 const output={market:{prob:{...m.marketProb},pick:pick(m.marketProb,m.kind)}};
 const add=(name,model,calibrate=false,choice=false)=>{
  if(!model)return;const v=scoreGridCandidates({...model,kind:m.kind,line:m.line,market:m.marketProb});if(!v)return;
  let p=v.dixonColes; // fixed DC rho=-.10, independently selected v2 form inputs
  if(calibrate)p=boost(v.dcMarket,m.line);
  let selected=pick(p,m.kind);
  if(choice&&m.kind==="threeWay"&&Math.abs(m.line)===1&&Math.max(...Object.values(p))-p["무"]<=(m.line===-1?.03:.04))selected="무";
  output[name]={prob:p,pick:selected};
 };
 const f5=expected(base,5),f10=expected(base,10),weighted=expected(base,10,true),opp=opponents?expected(base,10,true,opponents):null;
 add("form5",f5);add("form10",f10);add("weighted10",weighted);add("opponent10",opp);
 // Fixed fatigue challenger, kept separate from recency and draw choices.
 const rest=s=>Number.isFinite(s.daysSinceLastKickoff)&&Number.isInteger(s.matchesLast14Days)?clamp(1-.025*Math.max(0,4-s.daysSinceLastKickoff)-.015*Math.max(0,s.matchesLast14Days-3),.85,1):null;
 const rh=rest(base.form.home),ra=rest(base.form.away);
 add("schedule10",weighted&&rh!==null&&ra!==null?{expectedHome:weighted.expectedHome*rh,expectedAway:weighted.expectedAway*ra}:null);
 // A single predeclared input cohort for line calibration and selection.
 // No boost for ordinary 1X2, and no fallback to a shorter sample.
 add("lineCalibrated10",weighted,true);add("lineSelection10",weighted,true,true);
 return output;
}
export function buildV2Lock(base,evidence,now,createdAt){
 if(!F(now)||!F(createdAt)||now<createdAt||base?.lockedAt!==now||base.startMs-now<65*M)return null;
 try{assertV1({...emptyV1(createdAt),locks:[base]});}catch{return null;}
 const opponents=evidence?.opponents??null,sourceCoverage=evidence?.sourceCoverage??null;
 if(!sourceCoverage||!Number.isInteger(sourceCoverage.coveredDays)||sourceCoverage.coveredDays<1)return null;
 const player=evidence.playerEvidence??null;
 if(player&&(!F(player.observedAt)||player.observedAt>now||player.observedAt>base.startMs-65*M||player.status==="CONFIRMED"&&(player.gameId!==base.form.providerGameId||!["home","away"].every(k=>Array.isArray(player[k])&&player[k].length===11&&new Set(player[k]).size===11))))return null;
 // Evidence and player status are frozen; no player coefficient until a
 // prospectively observed validated player-contribution model is defined.
 const markets=base.markets.map(m=>({...m,candidatesV2:candidates(base,m,opponents)}));
 return seal({version:V2,fixtureId:base.fixtureId,sourceFixtureId:base.sourceFixtureId,startMs:base.startMs,lockedAt:now,league:base.league,base,
  sourceCoverage,competitionType:evidence.competitionType,opponents,playerEvidence:evidence.playerEvidence??null,markets});
}
export function assertV2(ledger){
 if(ledger?.schema!==SCHEMA||ledger.version!==V2||!F(ledger.createdAt)||!["locks","results","attempts"].every(k=>Array.isArray(ledger[k])))throw Error("V2_SCHEMA");
 const ids=new Set(),source=new Set(),quotes=new Set(),by=new Map();
 for(const l of ledger.locks){
  if(!sealed(l)||ids.has(l.fixtureId)||source.has(l.sourceFixtureId)||l.version!==V2||l.lockedAt<ledger.createdAt||l.startMs-l.lockedAt<65*M||
   l.fixtureId!==l.base?.fixtureId||l.sourceFixtureId!==l.base?.sourceFixtureId||l.league!==l.base?.league||l.startMs!==l.base?.startMs||l.lockedAt!==l.base?.lockedAt)throw Error("V2_LOCK");
  const recomputed=buildV2Lock(l.base,l,l.lockedAt,ledger.createdAt);
  if(!recomputed||digest(recomputed)!==digest(l))throw Error("V2_PROBABILITY_OR_EVIDENCE");
  for(const m of l.markets){if(quotes.has(m.sourceMarketId))throw Error("V2_QUOTE_DUPLICATE");quotes.add(m.sourceMarketId);}
  ids.add(l.fixtureId);source.add(l.sourceFixtureId);by.set(l.fixtureId,l);
 }
 const results=new Set();for(const r of ledger.results){
  const l=by.get(r.fixtureId);
  if(!sealed(r)||!l||results.has(r.fixtureId)||r.lockDigest!==l.digest||r.proof?.lockDigest!==l.base.digest||r.proof?.fixtureId!==l.fixtureId)throw Error("V2_RESULT");
  assertV1({...emptyV1(ledger.createdAt),locks:[l.base],results:[r.proof]});results.add(r.fixtureId);
 }
 const attempts=new Set();for(const a of ledger.attempts){if(!sealed(a)||!a.id||attempts.has(a.id)||!F(a.at)||a.at<ledger.createdAt)throw Error("V2_ATTEMPT");attempts.add(a.id);}
 return true;
}
export function assertV2AppendOnly(a,b){assertV2(a);assertV2(b);if(a.createdAt!==b.createdAt||["locks","results","attempts"].some(k=>a[k].length>b[k].length||a[k].some((x,i)=>digest(x)!==digest(b[k][i]))))throw Error("V2_APPEND_ONLY");return true;}
export function appendV2(ledger,key,row){if(!["locks","results","attempts"].includes(key))throw Error("V2_KEY");const old=ledger[key].find(x=>key==="attempts"?x.id===row.id:x.fixtureId===row.fixtureId);if(old)return ledger;const n={...ledger,[key]:[...ledger[key],key==="attempts"?seal(row):row]};assertV2AppendOnly(ledger,n);return n;}
export function gradeV2(l,events,url,now){const proof=independentlyGrade(l.base,events,url,now);return proof?seal({fixtureId:l.fixtureId,lockDigest:l.digest,proof}):null;}
const outcome=(m,r)=>m.kind==="threeWay"?(r.homeScore+m.line===r.awayScore?"무":r.homeScore+m.line>r.awayScore?"승":"패"):(r.homeScore+r.awayScore<m.line?"언더":"오버");
export function reportV2(ledger,now,official=[]){
 assertV2(ledger);const results=new Map(ledger.results.map(r=>[r.fixtureId,r.proof])),rows=[];
 for(const l of ledger.locks){const r=results.get(l.fixtureId);if(!r)continue;for(const m of l.markets){
  const matches=official.filter(o=>o.sport==="축구"&&o.startMs===l.startMs&&o.league===l.league&&o.home===l.base.home&&o.away===l.base.away&&o.capturedAt<=l.startMs-65*M);
  const p=matches.length===1?matches[0].markets.filter(x=>x.key==="seq:"+m.matchSeq&&x.market===m.market):[];
  rows.push({fixture:l.fixtureId,league:l.league,market:m.market,kind:m.kind,actual:outcome(m,r),models:m.candidatesV2,official:p.length===1&&keys[m.kind].includes(p[0].pick)?p[0].pick:null});
 }}
 const measure=rs=>{
  const names=[...new Set(rs.flatMap(r=>Object.keys(r.models)))],stats={};
  for(const name of names){
   const sample=rs.filter(r=>r.models[name]),n=sample.length;
   const calc=(candidate,baseline)=>{
    let hit=0,brier=0,loss=0,actualDraw=0,drawPred=0,drawHit=0,extra=0,lost=0,drawProb=0;
    for(const r of sample){const p=r.models[candidate];if(!exactKeys(p.prob,keys[r.kind]))throw Error("V2_INVALID_PROB");
     const y=r.actual;hit+=p.pick===y;brier+=keys[r.kind].reduce((s,k)=>s+(p.prob[k]-Number(k===y))**2,0);loss-=Math.log(p.prob[y]);
     actualDraw+=y==="무";drawPred+=p.pick==="무";drawHit+=p.pick==="무"&&y==="무";drawProb+=p.prob["무"]??0;
     const b=r.models[baseline].pick;extra+=p.pick===y&&b!==y;lost+=p.pick!==y&&b===y;
    }return {n,fixtures:new Set(sample.map(r=>r.fixture)).size,hit,accuracy:hit/n,brier:brier/n,logLoss:loss/n,actualDraw,drawPred,drawHit,drawRecall:actualDraw?drawHit/actualDraw:null,drawPrecision:drawPred?drawHit/drawPred:null,extra,lost,meanDrawProbability:sample.every(r=>r.kind==="threeWay")?drawProb/n:null};
   };
   const paired=sample.filter(r=>r.official);stats[name]={candidate:calc(name,"market"),marketSameSample:calc("market","market"),officialMatched:paired.length,
    officialHits:paired.filter(r=>r.official===r.actual).length,extraVsOfficial:paired.filter(r=>r.models[name].pick===r.actual&&r.official!==r.actual).length,lostVsOfficial:paired.filter(r=>r.models[name].pick!==r.actual&&r.official===r.actual).length};
  }return {n:rs.length,fixtures:new Set(rs.map(r=>r.fixture)).size,stats};
 };
 const grouped=key=>Object.fromEntries([...new Set(rows.map(r=>r[key]))].map(k=>[k,measure(rows.filter(r=>r[key]===k))]));
 const paired510=rows.filter(r=>r.models.form10&&r.models.form5);
 return {version:V2,lockedFixtures:ledger.locks.length,lockedMarkets:ledger.locks.reduce((n,l)=>n+l.markets.length,0),verifiedFixtures:ledger.results.length,verifiedMarkets:rows.length,days:ledger.locks.length?Math.floor((now-ledger.locks[0].lockedAt)/D):0,requiredFixtures:80,requiredDays:28,
  both10:ledger.locks.filter(l=>l.base.form.home.all.n===10&&l.base.form.away.all.n===10).length,playerEvidence:ledger.locks.filter(l=>l.playerEvidence?.status==="CONFIRMED").length,
  overall:measure(rows),byMarket:grouped("market"),byLeague:grouped("league"),form5vs10SameSample:measure(paired510),researchOnly:true,officialChanged:false,autoPromote:false};
}
