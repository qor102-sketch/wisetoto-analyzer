// Ordinary full-time market normalization shared by independent pregame capture and research.
import {sportName} from "../logic.mjs";
export function normalizeMoneyline(game) {
 // Reject Betman's 5-point/1-point special result markets, totals, handicaps,
 // nonstandard settlement and unknown selections. Only ordinary full-time W/D/L.
 const sport=sportName(game.sport);
 const allowed=sport==="축구"?["win","draw","lose"]:["win","lose"];
 const markets=(Array.isArray(game.markets)?game.markets:[]).filter(m=>
   m?.type==="moneyline" && /승무패|승패/.test(String(m.betName??"")) &&
   !/승5패|승1패|핸디|전반|후반|세트|연장/.test(String(m.betName??"")));
 for(const m of markets){
   const arr=m.selections;
   if(!Array.isArray(arr)||arr.length!==allowed.length)continue;
   const bySide=new Map();
   for(const choice of arr){
     const side=String(choice?.side??"");
     const odds=Number(choice?.odds);
     if(!allowed.includes(side)||!Number.isFinite(odds)||odds<=1.02||odds>100||bySide.has(side))break;
     bySide.set(side,{side,label:String(choice.label??side),odds});
   }
   if(bySide.size!==allowed.length)continue;
   const overround=allowed.reduce((sum,side)=>sum+1/bySide.get(side).odds,0);
   if(overround<0.99||overround>1.25)continue;
   const choices=allowed.map(side=>({...bySide.get(side),p:(1/bySide.get(side).odds)/overround}));
   return {name:String(m.betName),type:"moneyline",hold:Number((overround-1).toFixed(5)),choices};
 }
 return null;
}
