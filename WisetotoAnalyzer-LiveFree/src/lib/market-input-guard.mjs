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
export function marketSequence(m){
 const n=consistentNumber([m?.matchSeq,m?.gameSeq,m?.scheduleSeq,m?.seqNo]);
 return Number.isSafeInteger(n)&&n>0?n:null;
}
const marked=v=>v===true||v===1||/^(?:y|yes|true|1|suspended|closed|blocked|stop)$/i.test(String(v??'').trim());
export function quoteSuspended(m){
 const s=m?.status??{};
 return [m?.suspended,m?.closed,m?.gameReject,m?.buyReject,s?.suspended,s?.gameReject,s?.buyReject,s?.live].some(marked)||
 [m?.status,s?.protoStatus,s?.matchState].some(v=>typeof v==='string'&&/^(?:suspended|closed|cancelled|canceled|stopped|판매중지|판매마감)$/i.test(v.trim()));
}
export function quoteReady(m,sport,identity,line){
 if(!m||quoteSuspended(m)||typeof identity!=='function')return false;
 const name=[m.betName,m.displayName,m.betTypeName].filter(Boolean).join(' '),type=String(m.type??'').toLowerCase();
 const soccer=/축구|soccer|football/i.test(String(sport??''));
 let expected;
 if(type==='total'){
  if(line===null||!Number.isFinite(line)||line<0||!Number.isInteger(line*2))return false;
  expected=['under','over'];
 }else if(type==='handicap'){
  if(line===null||!Number.isFinite(line)||!Number.isInteger(line*2))return false;
  expected=soccer&&Number.isInteger(line)?['home','draw','away']:['home','away'];
  // A named three-way handicap for another sport is permitted only when explicit.
  if(!soccer&&/승무패|3.?way/i.test(name))expected=['home','draw','away'];
 }else if(type==='moneyline'||/승무패|승패/.test(name)){
  expected=(soccer&&!/승패/.test(name)||/승무패|3.?way/i.test(name))?['home','draw','away']:['home','away'];
 }else if(/sum|홀짝|홀\/짝/i.test(name))expected=['odd','even'];
 else return false;
 const rows=Array.isArray(m.selections)?m.selections:[],seen=new Set();
 for(const row of rows){
  const k=identity(row),n=decimal(row?.odds);
  if(!expected.includes(k)||seen.has(k)||n===null||n<=1||quoteSuspended(row))return false;
  seen.add(k);
 }
 return expected.every(k=>seen.has(k))&&seen.size===expected.length;
}
export function uniqueQuote(m,markets){
 const seq=marketSequence(m);
 return seq!==null&&Array.isArray(markets)&&markets.filter(x=>marketSequence(x)===seq).length===1;
}
// Deduplicate only identical relevant raw inputs; keep changes in odds, line,
// status and original identity so a later validator can hold ambiguity.
export function rawMarketFingerprint(r){
 return JSON.stringify(['matchSeq','gameSeq','scheduleSeq','seqNo','gameKey','gameDate','gameDateMs','sport','sportCode','itemCode','matchSportId','leagueCode','leagueName','homeId','awayId','homeName','awayName','homeTeamName','awayTeamName','betId','betTypId','betNm','betTypNm','handi','winHandi','drawHandi','loseHandi','winTxt','drawTxt','loseTxt','homeTxt','awayTxt','winAllot','homeAllot','drawAllot','loseAllot','awayAllot','winOdds','homeOdds','drawOdds','loseOdds','awayOdds','live','matchState','protoStatus','gameReject','buyReject','sgl'].map(k=>r?.[k]??null).concat([r?.league?.id??null,r?.league?.code??null,r?.league?.name??null,r?.home?.id??null,r?.home?.name??null,r?.away?.id??null,r?.away?.name??null,r?.homeTeam?.id??null,r?.homeTeam?.name??null,r?.awayTeam?.id??null,r?.awayTeam?.name??null,r?.meetName??null,r?.tournamentName??null]));
}
