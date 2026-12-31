// Strict input normalization only. Never fabricate a missing line, ID, time or quote.
export function decimal(v){
 if(typeof v==='string'){v=v.trim();if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v))return null;}
 else if(typeof v!=='number')return null;
 const n=Number(v);return Number.isFinite(n)?n:null;
}
export const present=v=>v!==null&&v!==undefined&&!(typeof v==='string'&&!v.trim());
export function consistentNumber(values){
 const xs=values.filter(present).map(decimal);
 return xs.length&&xs.every(v=>v!==null&&v===xs[0])?xs[0]:null;
}
export function timestamp(v){
 const n=decimal(v);
 if(n!==null){const ms=n>=1e12?n:n>=1e9?n*1000:NaN;return Number.isSafeInteger(ms)&&ms<=8.64e15?ms:null;}
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(v.trim()))return null;
 const m=v.trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?/i);
 const [,ys,mos,ds,hs,mins,ss='0']=m??[];
 const [y,mo,d,h,min,sec]=[ys,mos,ds,hs,mins,ss].map(Number);
 if(mo<1||mo>12||d<1||d>new Date(Date.UTC(y,mo,0)).getUTCDate()||h>23||min>59||sec>59)return null;
 const ms=Date.parse(v);return Number.isFinite(ms)?ms:null;
}
export function consistentTimestamp(values){
 const xs=values.filter(present).map(timestamp);
 return xs.length&&xs.every(v=>v!==null&&v===xs[0])?xs[0]:null;
}
const identityValue=v=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=192?v.trim():typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):null;
export function consistentIdentity(values){
 const xs=values.filter(present).map(identityValue);
 return xs.length&&xs.every(v=>v!==null&&v===xs[0])?xs[0]:null;
}
const normalizeName=v=>typeof v==='string'?v.normalize('NFKC').trim().toLowerCase().replace(/[^a-z0-9가-힣]/g,''):'';
export function fixtureIdentityReady(g){
 if(!g||g.identityConflict===true||consistentTimestamp([g.gameDateMs,g.gameDate,g.startTime])===null)return false;
 const h=normalizeName(g.home),a=normalizeName(g.away),league=normalizeName(g.league);
 if(!h||!a||h===a||!league||[h,a].some(x=>/^(미정|tbd|tba|unknown|tobedetermined)$/.test(x)))return false;
 const ids=[g.homeId,g.awayId];
 if(ids.some(v=>present(v)&&(!identityValue(v)||/^0+$/.test(identityValue(v)))))return false;
 return !(ids.every(present)&&identityValue(ids[0])===identityValue(ids[1]));
}
const sequenceAliases=m=>[m?.matchSeq,m?.gameSeq,m?.scheduleSeq,m?.seqNo];
export function marketSequence(m){
 const n=consistentNumber(sequenceAliases(m));
 return Number.isSafeInteger(n)&&n>0?n:null;
}
const marked=v=>v===true||v===1||/^(?:y|yes|true|1|suspended|closed|blocked|stop)$/i.test(String(v??'').trim());
export function quoteSuspended(m){
 const s=m?.status??{};
 return [m?.suspended,m?.closed,m?.gameReject,m?.buyReject,s?.suspended,s?.gameReject,s?.buyReject,s?.live].some(marked)||
 [m?.status,s?.protoStatus,s?.matchState].some(v=>typeof v==='string'&&/^(?:suspended|closed|cancelled|canceled|stopped|판매중지|판매마감)$/i.test(v.trim()));
}
// Same canonical labels as Betman’s browser selection logic. Generic win/lose
// are column positions and only a total/SUM label may disambiguate them.
export function canonicalQuoteIdentity(row){
 const label=typeof row?.label==='string'?row.label.trim().toLowerCase():'';
 const side=typeof row?.side==='string'?row.side.trim().toLowerCase():'';
 if(/오버|over/.test(label))return 'over';if(/언더|under/.test(label))return 'under';
 if(/^(홀|odd)$/.test(label)||label.includes('홀'))return 'odd';if(/^(짝|even)$/.test(label)||label.includes('짝'))return 'even';
 if(/^(승|홈|home)$/.test(label)||label.includes('home'))return 'home';
 if(/^(무|draw|①|1)$/.test(label)||label.includes('draw'))return 'draw';
 if(/^(패|원정|away)$/.test(label)||label.includes('away'))return 'away';
 return ({win:'home',lose:'away',home:'home',away:'away',draw:'draw',over:'over',under:'under',odd:'odd',even:'even'})[side]??null;
}
export function quoteReady(m,sport,identity,line){
 if(!m||m.inputHoldReason||quoteSuspended(m)||typeof identity!=='function')return false;
 const name=[m.betName,m.displayName,m.betTypeName].filter(Boolean).join(' '),type=String(m.type??'').toLowerCase();
 const soccer=/축구|soccer|football/i.test(String(sport??''));
 // Do not interpret a different named market through the moneyline model.
 if(/승[0-9nＮ]+패/i.test(name))return false;
 const namedTypes=[/언더오버|under|over|u\/o/i.test(name)?'total':null,/핸디캡|handicap/i.test(name)?'handicap':null,/sum|홀짝|홀\/짝/i.test(name)?'other':null].filter(Boolean);
 if(namedTypes.length>1||namedTypes.some(x=>x!==type))return false;
 let expected;
 if(type==='total'){
  if(line===null||!Number.isFinite(line)||line<0||!Number.isInteger(line*2))return false;
  expected=['under','over'];
 }else if(type==='handicap'){
  if(m.homeBased===false||line===null||!Number.isFinite(line)||!Number.isInteger(line*2))return false;
  expected=soccer&&Number.isInteger(line)?['home','draw','away']:['home','away'];
  // A named three-way handicap for another sport is permitted only when explicit.
  if(!soccer&&/승무패|3.?way/i.test(name))expected=['home','draw','away'];
 }else if(type==='moneyline'||/승무패|승패/.test(name)){
  expected=(soccer||/승무패|3.?way/i.test(name))?['home','draw','away']:['home','away'];
 }else if(/sum|홀짝|홀\/짝/i.test(name))expected=['odd','even'];
 else return false;
 const rows=Array.isArray(m.selections)?m.selections:[],seen=new Set();
 for(const row of rows){
  const k=identity(row),n=decimal(row?.odds);
  if(!expected.includes(k)||seen.has(k)||n===null||n<=1||quoteSuspended(row))return false;
  const side=String(row?.side??'').trim().toLowerCase();
  // Betman generic win/lose are column positions for total and odd/even.
  const columns=type==='total'?{win:'under',lose:'over'}:expected.includes('odd')?{win:'odd',lose:'even'}:{win:'home',lose:'away',draw:'draw'};
  const declared=columns[side]??(expected.includes(side)?side:null);
  if(side&&declared!==k)return false;
  if(present(row?.line)&&(type==='total'||type==='handicap')){
   const q=decimal(row.line);
   const target=type==='total'||k==='home'?line:-line;
   // Draw column has no independent side; only the magnitude is meaningful.
   if(q===null||(type==='handicap'&&k==='draw'?Math.abs(q)!==Math.abs(line):q!==target))return false;
  }
  seen.add(k);
 }
 return expected.every(k=>seen.has(k))&&seen.size===expected.length;
}
export function uniqueQuote(m,markets){
 const seq=marketSequence(m);
 return seq!==null&&Array.isArray(markets)&&markets.filter(x=>sequenceAliases(x).some(v=>decimal(v)===seq)).length===1;
}
// Deduplicate only identical relevant raw inputs; keep changes in odds, line,
// status and original identity so a later validator can hold ambiguity.
export function rawMarketFingerprint(r){
 return JSON.stringify(['matchSeq','gameSeq','scheduleSeq','seqNo','gameKey','gameDate','gameDateMs','sport','sportCode','itemCode','matchSportId','sportsItemEngName','itemName','leagueCode','leagueName','homeId','awayId','homeName','awayName','homeTeamName','awayTeamName','betId','betTypId','betNm','betTypNm','betCode','betTypCode','handi','winHandi','drawHandi','loseHandi','winTxt','drawTxt','loseTxt','homeTxt','awayTxt','winAllot','homeAllot','drawAllot','loseAllot','awayAllot','winOdds','homeOdds','drawOdds','loseOdds','awayOdds','live','matchState','protoStatus','gameReject','buyReject','sgl'].map(k=>r?.[k]??null).concat([r?.league?.id??null,r?.league?.code??null,r?.league?.name??null,r?.home?.id??null,r?.home?.name??null,r?.away?.id??null,r?.away?.name??null,r?.homeTeam?.id??null,r?.homeTeam?.name??null,r?.awayTeam?.id??null,r?.awayTeam?.name??null,r?.meetName??null,r?.tournamentName??null,r?.sportsItem?.sportsItemEngName??null,r?.sportsItem?.sportsItemName??null]));
}
