// Existing public free Betman endpoint, read-only observed quotes. No predictions.
import {liveFeed} from './feed.mjs';
import {quoteReady,uniqueQuote,timestamp,consistentNumber,marketSequence,quoteSuspended} from '../WisetotoAnalyzer-LiveFree/src/lib/market-input-guard.mjs';
const identity=x=>{const l=String(x?.label??'').trim().toLowerCase(),s=String(x?.side??'').trim().toLowerCase();
 if(/오버|over/.test(l))return 'over';if(/언더|under/.test(l))return 'under';if(/^(홀|odd)$/.test(l))return 'odd';if(/^(짝|even)$/.test(l))return 'even';
 return ({win:'home',lose:'away',home:'home',away:'away',draw:'draw',over:'over',under:'under',odd:'odd',even:'even'})[s]??null;};
try{
 const {payload,fetchedAt}=await liveFeed(process.env.WISETOTO_URL||'https://wisetoto-analyzer.vercel.app',{retries:1});
 const games=payload.games.filter(g=>{const t=timestamp(g.gameDateMs??g.gameDate);return t!==null&&t>fetchedAt;});
 const bySport={};let total=0,ready=0;
 for(const g of games){
  const a=bySport[g.sport]??={games:0,markets:0,ready:0,held:0,duplicateSeq:0,missingSeq:0,suspended:0};a.games++;
  for(const m of g.markets??[]){
   total++;a.markets++;
   const line=consistentNumber([m.line,m.handicap,m.baseValue,m.value,m.standard,m.criterion,m.point]);
   if(marketSequence(m)===null)a.missingSeq++;else if(!uniqueQuote(m,g.markets))a.duplicateSeq++;
   if(quoteSuspended(m))a.suspended++;
   if(uniqueQuote(m,g.markets)&&quoteReady(m,g.sport,identity,line)){ready++;a.ready++;}else a.held++;
  }
 }
 console.log('LIVE_MARKET_INPUT_AUDIT',JSON.stringify({fetchedAt,games:games.length,total,ready,held:total-ready,bySport,readOnly:true,oldDeployedFeed:true}));
}catch(e){console.log('LIVE_MARKET_INPUT_AUDIT',JSON.stringify({status:'SOURCE_UNAVAILABLE',reason:String(e.message).slice(0,200),readOnly:true}));}
