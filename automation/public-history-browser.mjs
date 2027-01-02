// Read-only Chromium integration: synthetic HTTP pages, never mutate live ledgers.
// Also exercise actual Next.js compact API against the canonical public GitHub snapshot.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readHistory,parsePage,makeHistoryResponse} from '../WisetotoAnalyzer-LiveFree/src/lib/public-history-view.mjs';
import {loadPublicProjection} from '../WisetotoAnalyzer-LiveFree/src/app/automation/public-data-client.mjs';
const origin=process.env.PUBLIC_HISTORY_TEST_ORIGIN??'http://127.0.0.1:3100';
const fixture=(n,v)=>({schema:'wisetoto-public-history-v1',publishedAt:'2026-12-31T08:0'+v+':00Z',
 lastRunAt:1798690000000,source:'synthetic-browser-fixture-only',policy:{nbaExcluded:true},
 counts:{total:n,verified:n,pending:0,review:0,void:0,hit:0,miss:0,warnings:0,marketHit:n,marketMiss:n,marketAccuracy:50},
 officialHandicapCommitments:{version:1,locks:Array.from({length:n},(_,i)=>({id:'lock-'+i,digest:'digest-'+i}))},
 records:Array.from({length:n},(_,i)=>({id:'m-'+i,sport:'축구',league:'Synthetic league',home:'Fixture '+v+'-'+i,away:'Away',startMs:1798691000000,capturedAt:1798684000000,status:'VERIFIED',decision:'PASS',verifiedAt:1798692000000,result:{homeScore:1,awayScore:0,source:'mock'},pre:null,courtPre:null,lineup:null,top1:null,markets:[],warnings:[]}))});
const toHistory=src=>readHistory(new Response(JSON.stringify(src)));
const browser=await chromium.launch({headless:true});
try{
 for(const n of [501,1000,5000]){
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const a=await toHistory(fixture(n,1)), b=await toHistory(fixture(n,2));
  let active=a,conflict=n===5000,failedRefresh=false,zero=0,secondPageSeen=false;
  let releasePage;
  const heldPage=new Promise(resolve=>{releasePage=resolve;});
  let signalSecond;
  const secondPage=new Promise(resolve=>{signalSecond=resolve;});
  await page.route('**/public-data/**',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}));
  await page.route('**/api/automation/**',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname!=='/api/automation/results')return route.fulfill({status:503,contentType:'application/json',body:'{}'});
   const p=parsePage(url.searchParams);assert(p?.view==='compact-v1');
   if(p.section==='records'&&p.offset===0)zero++;
   if(p.section==='records'&&p.offset>0){
    secondPageSeen=true;
    if(conflict){active=b;conflict=false;}
    if(failedRefresh)return route.fulfill({status:503,contentType:'application/json',body:'{"ok":false}'});
    if(n===501){signalSecond();await heldPage;}
   }
   try{const result=makeHistoryResponse(active,null,p);return route.fulfill({status:200,contentType:'application/json',body:result.json});}
   catch(e){return route.fulfill({status:e.status??500,contentType:'application/json',body:JSON.stringify({ok:false,error:e.code})});}
  });
  await page.goto(origin+'/automation',{waitUntil:'domcontentloaded'});
  if(n===501){
   let timer;
   try{await Promise.race([secondPage,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('second page not requested')),20000);})]);}
   finally{clearTimeout(timer);}
   // Before complete pages nothing can be displayed as the official counts.
   assert.equal(await page.locator('.auto-stats').count(),0);
   releasePage();
  }
  await page.getByText(n+' / '+n+' 경기',{exact:true}).waitFor({timeout:30000});
  assert(secondPageSeen);
  assert.equal(await page.locator('.auto-game-button').count(),100);
  await page.getByRole('button',{name:'다음',exact:true}).click();
  await page.getByText('101–200 / '+n+' 경기',{exact:true}).waitFor();
  const newestVersion=n===5000?2:1;
  await page.getByRole('textbox',{name:'팀 검색'}).fill('Fixture '+newestVersion+'-'+(n-1));
  await page.getByText('1 / '+n+' 경기',{exact:true}).waitFor();
  assert.equal(await page.locator('.auto-game-button').count(),1);
  assert.match(await page.locator('.auto-game-button').innerText(),new RegExp('Fixture '+newestVersion+'-'+(n-1)));
  if(n===5000)assert(zero>=2);
  if(n===501){
   await page.getByRole('textbox',{name:'팀 검색'}).fill('');
   failedRefresh=true;
   await page.getByRole('button',{name:'↻ 새로고침'}).click();
   await page.getByText('마지막 정상 확인 이력을 표시합니다.',{exact:false}).waitFor();
   await page.getByText(n+' / '+n+' 경기',{exact:true}).waitFor();
   assert.equal(await page.locator('.auto-game-button').count(),100);
  }
  assert.deepEqual(errors,[]);
  console.log('PUBLIC_HISTORY_CHROMIUM_OK '+JSON.stringify({records:n,lastRecordSearch:true,renderLimit:100,snapshotRestart:n===5000,failedRefreshPreserved:n===501}));
  await page.close();
 }
}finally{await browser.close();}
// Actual branch API, not a synthetic result and not a mutation. Fetch a fresh
// GitHub snapshot before and after the same-origin paginated API request.
const source='https://raw.githubusercontent.com/qor102-sketch/wisetoto-analyzer/automation-data/automation-history.json';
async function raw(){const r=await fetch(source+'?audit='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000)});assert(r.ok);return r.json();}
let checked=false;
for(let retry=0;retry<3;retry++){
 const before=await raw();
 const out=await loadPublicProjection('history',{fetchFn:(path,opts)=>{
  if(path.startsWith('/public-data/'))return Promise.resolve(new Response('{"ok":false}',{status:503}));
  return fetch(origin+path,opts);
 }});
 const after=await raw();
 const canonical=[before,after].find(x=>x.publishedAt===out.data.publishedAt);
 if(!canonical)continue;
 assert.equal(out.transport,'paged');assert.deepEqual(out.data,canonical);
 console.log('PUBLIC_HISTORY_REAL_COMPACT_API_OK '+JSON.stringify({publishedAt:canonical.publishedAt,records:canonical.records.length,locks:canonical.officialHandicapCommitments?.locks.length??0}));
 checked=true;break;
}
assert(checked,'real compact API and canonical ledger had no matching snapshot');
