// Diagnostic only: league-scoped walk-forward Elo on observed regulation finals.
// No operational prediction input, no cross-league transfer and no fake ratings.
export function opponentElo(rows,{league,targetId,homeId,awayId,observedAt,startMs,minMatches=5}){
 const F=Number.isFinite,id=x=>typeof x==='string'&&/^\d+$/.test(x)&&Number(x)>0,score=x=>Number.isInteger(x)&&x>=0&&x<=30;
 if(!league||!id(targetId)||!id(homeId)||!id(awayId)||homeId===awayId||!F(observedAt)||observedAt>=startMs)return {status:'HELD_ID_OR_TIME'};
 const same=new Map(),conflicts=new Set(),pairs=new Map();
 for(const x of rows){
  if(x.league!==league||x.id===targetId||!id(x.id)||!id(x.homeId)||!id(x.awayId)||x.homeId===x.awayId||!score(x.homeScore)||!score(x.awayScore)||!F(x.startMs)||x.startMs>observedAt-7200000||x.observedAt!==observedAt||x.evidence!=='ESPN_SCOREBOARD_FINAL'||typeof x.source!=='string'||!x.source.startsWith('https://site.api.espn.com/apis/site/v2/sports/soccer/'+league+'/scoreboard?dates='))continue;
  const old=same.get(x.id);if(old&&JSON.stringify(old)!==JSON.stringify(x))conflicts.add(x.id);
  same.set(x.id,x);
  const pair=[x.homeId,x.awayId,x.startMs].join('|'),ids=pairs.get(pair)??new Set();ids.add(x.id);pairs.set(pair,ids);
 }
 for(const ids of pairs.values())if(ids.size>1)for(const id of ids)conflicts.add(id);
 const clean=[...same.values()].filter(x=>!conflicts.has(x.id)).sort((a,b)=>a.startMs-b.startMs||a.id.localeCompare(b.id)),rating=new Map(),count=new Map(),before=[];
 const get=i=>rating.get(i)??1500;
 for(let i=0;i<clean.length;){
  let j=i+1;while(j<clean.length&&clean[j].startMs===clean[i].startMs)j++;
  const batch=clean.slice(i,j),teamCount=new Map(),deltas=new Map();
  for(const x of batch)for(const team of [x.homeId,x.awayId])teamCount.set(team,(teamCount.get(team)??0)+1);
  for(const x of batch){
   if(teamCount.get(x.homeId)>1||teamCount.get(x.awayId)>1)continue;
   const h=get(x.homeId),a=get(x.awayId),expect=1/(1+10**((a-h)/400)),actual=x.homeScore===x.awayScore ? 0.5 : x.homeScore>x.awayScore ? 1 : 0;
   const nh=count.get(x.homeId)??0,na=count.get(x.awayId)??0;
   before.push({id:x.id,startMs:x.startMs,homeId:x.homeId,awayId:x.awayId,homeBefore:nh>=minMatches?h:null,awayBefore:na>=minMatches?a:null,homeMatchesBefore:nh,awayMatchesBefore:na});
   deltas.set(x.homeId,20*(actual-expect));deltas.set(x.awayId,-20*(actual-expect));
   count.set(x.homeId,nh+1);count.set(x.awayId,na+1);
  }
  for(const [id,delta] of deltas)rating.set(id,get(id)+delta);i=j;
 }
 const counts=[count.get(homeId)??0,count.get(awayId)??0],ready=counts.every(n=>n>=minMatches);
 return {version:'provider-elo-diagnostic-v1',status:ready?'READY_DIAGNOSTIC':'HELD_SAMPLE_LT5',league,observedAt,startMs,counts,ratings:ready?[get(homeId),get(awayId)]:null,trainingFixtures:before.length,conflicts:conflicts.size,prior:1500,k:20,minMatches,leagueTransfer:'RESET_TO_PRIOR_WITH_MINIMUM_SAMPLE',sourceRows:clean,walkForward:before,officialChanged:false};
}
