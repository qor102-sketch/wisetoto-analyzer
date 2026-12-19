// POSTMATCH only. Betman labels are home-oriented. Never infer an unknown
// selection or market from the final score, and never change the frozen pick.
/** @returns {{resultStatus:"HIT"|"MISS",actualLabel:string,resultNote:string}|null} */
export function gradeOfficialSoccerPick(row, truth) {
 const market=String(row?.market??"").trim(), pick=String(row?.pick??"").trim();
 const h=truth?.homeScore,a=truth?.awayScore;
 if(![h,a].every(x=>Number.isSafeInteger(x)&&x>=0))return null;
 const snapshot=row?.marketSnapshot;
 if(!snapshot||typeof snapshot!=="object")return null;
 if(row.modelSnapshot&&(row.modelSnapshot.pick!==pick||row.modelSnapshot.market!==market))return null;
 if(/전반|후반|1st\s*half|2nd\s*half|first\s*half|second\s*half|5이닝/i.test([market,snapshot.betName,snapshot.displayName,snapshot.betTypeName].join(" ")))return null;
 const side=x=>x>0?"승":x<0?"패":"무";
 let actual, predicted;
 const handicap=market.match(/^H\s*([+-]?\d+(?:\.\d+)?)$/i),total=market.match(/^U\/O\s*(\d+(?:\.\d+)?)$/i);
 const type=String(snapshot.type??"").toLowerCase();
 const explicitLine=snapshot.line;
 const validLine=n=>explicitLine===null||explicitLine===undefined||explicitLine===""||Number(explicitLine)===n;
 if(market==="승무패"){
  if(type&&!["moneyline","1x2","win","winner","normal"].includes(type))return null;
  if(!["승","무","패"].includes(pick))return null;
  actual=side(h-a);predicted=pick;
 }else if(handicap){
  const line=Number(handicap[1]);
  if(type&&type!=="handicap"||!validLine(line)||!["승","무","패"].includes(pick))return null;
  if(!Number.isInteger(line)&&Math.abs(line%1)!==0.5)return null;
  actual=side(h+line-a);predicted=pick;
 }else if(total){
  const line=Number(total[1]);
  if(type&&type!=="total"||!validLine(line)||h+a===line||!["오버","언더","OVER","UNDER","over","under"].includes(pick))return null;
  actual=h+a>line?"오버":"언더";predicted=/^(오버|over)$/i.test(pick)?"오버":"언더";
 }else if(market==="SUM"){
  if(type&&!["other","sum","odd_even","oddeven","parity","odd-even"].includes(type)||!["홀","짝"].includes(pick))return null;
  actual=(h+a)%2===0?"짝":"홀";predicted=pick;
 }else return null;
 return {resultStatus:actual===predicted?"HIT":"MISS",actualLabel:actual,resultNote:"축구 정규시간 최종 스코어 · 동결 시장 기준 검증"};
}
