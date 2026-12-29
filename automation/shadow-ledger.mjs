// Immutable research event log. No writer to official or production storage.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
export const SCHEMA='wisetoto-shadow-ledger-v1',CAMPAIGN='goal-input-shadow-v1';
export const CAPTURE_BRANCH='research/shadow-executor-20261229', DATA_BRANCH='research/shadow-ledger-20261229';
export const sha=s=>createHash('sha256').update(s).digest('hex');
export const hash=x=>sha(JSON.stringify(x));
const F=Number.isFinite,score=x=>Number.isSafeInteger(x)&&x>=0&&x<=30;
const require=(ok,reason)=>{if(!ok)throw Error(reason)};
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const normalize=s=>String(s??'').normalize('NFKC').trim();
export const fixtureKey=r=>JSON.stringify([r?.sport==='soccer'?'축구':r?.sport,normalize(r?.league),normalize(r?.home),normalize(r?.away),r?.startMs??r?.gameDateMs]);
export const marketKey=m=>String(m?.key??('seq:'+m?.matchSeq));
const line=m=>m?.marketSnapshot?.line??m?.line??null;
const kind=m=>m?.marketSnapshot?.type??m?.type;
const keySignature=m=>JSON.stringify([marketKey(m),kind(m),line(m)]);
const validVector=p=>p&&Object.keys(p).length>=2&&Object.values(p).every(v=>F(v)&&v>=0&&v<=1)&&Math.abs(Object.values(p).reduce((s,v)=>s+v,0)-1)<1e-8;
const distinct=a=>new Set(a).size===a.length;
export function validateCapture(c){
 const r=c?.record,d=c?.lock?.data,g=c?.offer,s=d?.source;
 require(r&&d&&g&&s&&r.sport==='축구'&&d.modelVersion===CAMPAIGN&&r.id===c.lock.id&&r.id===d.recordId&&hash(d)===c.lock.digest,'CAPTURE_ID_DIGEST');
 require(F(r.startMs)&&d.startMs===r.startMs&&d.capturedAt===r.capturedAt&&F(r.capturedAt)&&F(d.lockedAt)&&F(c.quoteObservedAt)&&c.quoteObservedAt<=r.capturedAt&&s.observedAt<=r.capturedAt&&r.capturedAt<=d.lockedAt&&d.lockedAt<r.startMs&&r.verificationStatus==='PENDING'&&r.result==null,'CAPTURE_TIME_OR_FINAL');
 require(fixtureKey(r)===fixtureKey(g)&&r.betmanIdentity===String(g.key??'').replace(/\|soccer$/,'|축구')&&r.fixtureKey===g.gameKey&&s.provider==='ESPN'&&/^\d+$/.test(String(s.id))&&/^\d+$/.test(String(s.homeId))&&/^\d+$/.test(String(s.awayId))&&s.homeId!==s.awayId&&typeof s.league==='string','CAPTURE_SOURCE_OR_ID');
 require(typeof c.modelCommit==='string'&&/^[a-f0-9]{40}$/.test(c.modelCommit)&&d.variants?.baseline&&d.variants?.noSecondShrink,'CAPTURE_MODEL');
 require(Object.values(d.variants).every(v=>Array.isArray(v)&&v.length===2&&v.every(x=>F(x)&&x>=0&&x<=6)),'CAPTURE_LAMBDA');
 require(Array.isArray(r.marketResults)&&Array.isArray(d.markets)&&d.markets.length===r.marketResults.length&&d.markets.length>0&&Array.isArray(g.markets)&&distinct(r.marketResults.map(m=>m.key))&&distinct(d.markets.map(m=>m.key))&&distinct(g.markets.map(marketKey)),'CAPTURE_MARKET_DUPLICATE');
 // Unavailable markets remain explicit; a result cannot fill a missing price/vector.
 for(const m of d.markets){
  const p=r.marketResults.find(x=>x.key===m.key),q=g.markets.find(x=>marketKey(x)===m.key);
  require(p&&q&&keySignature(p)===keySignature(q)&&m.market===p.market&&m.officialPick===p.pick&&m.officialProbability===p.probability&&Array.isArray(q.selections)&&q.selections.some(x=>String(x.label).trim()===p.pick&&Number(x.odds)===p.odds),'CAPTURE_MARKET_OR_QUOTE');
  for(const name of Object.keys(d.variants)){
   require(validVector(m.probabilities?.[name])&&Object.hasOwn(m.probabilities[name],m.choices?.[name]),'CAPTURE_VECTOR_OR_CHOICE');
   if(m.calibrated)require(validVector(m.calibrated[name])&&Object.hasOwn(m.calibrated[name],m.calibratedChoices?.[name]),'CAPTURE_CALIBRATION');
  }
 }
 return c;
}
export const blank=()=>({schema:SCHEMA,campaign:CAMPAIGN,entries:[],head:null});
export const eventKey=e=>e.kind==='capture'?'capture:'+e.payload.capture.record.id:e.kind==='verified'?'verified:'+e.payload.recordId:e.kind==='scan'?'scan:'+e.payload.runId+':'+e.payload.attempt:null;
export function validateEvent(e,captures,results){
 require(e&&eventKey(e)===e.key&&F(e.recordedAt)&&e.recordedAt>0,'EVENT_KEY_OR_TIME');
 if(e.kind==='capture'){
  const c=validateCapture(e.payload.capture);require(e.recordedAt>=c.lock.data.lockedAt,'EVENT_CAPTURE_TIME');
  require(!captures.has(c.record.id)&&![...captures.values()].some(x=>fixtureKey(x.record)===fixtureKey(c.record)),'DUPLICATE_FIXTURE');
  require(e.payload.provenance&&e.payload.provenance.recordedBeforeKickoff===true,'CAPTURE_PROVENANCE');
  if(e.payload.provenance.kind==='legacy-artifact')require(F(e.payload.provenance.artifactCreatedAt)&&e.payload.provenance.artifactCreatedAt>=c.lock.data.lockedAt&&e.payload.provenance.artifactCreatedAt<c.record.startMs,'LEGACY_ARTIFACT_TIME');
  else require(e.recordedAt<c.record.startMs&&e.payload.provenance.kind==='official-pre-research'&&F(e.payload.provenance.officialCapturedAt)&&e.payload.provenance.officialCapturedAt<=c.quoteObservedAt,'NEW_CAPTURE_TIME_OR_PRE');
  captures.set(c.record.id,c);return;
 }
 if(e.kind==='verified'){
  const p=e.payload,c=captures.get(p.recordId);
  require(c&&!results.has(p.recordId)&&p.captureDigest===hash(c)&&score(p.homeScore)&&score(p.awayScore)&&F(p.verifiedAt)&&c.record.startMs<p.verifiedAt&&p.verifiedAt<=e.recordedAt&&p.regulation===true&&p.source?.provider&&p.source?.providerGameId&&p.source?.evidence&&p.source?.url,'RESULT_EVIDENCE');
  require(p.fixtureKey===fixtureKey(c.record),'RESULT_FIXTURE');
  results.set(p.recordId,p);return;
 }
 require(e.kind==='scan'&&typeof e.payload.runId==='string'&&typeof e.payload.attempt==='string'&&typeof e.payload.status==='string','SCAN_INVALID');
}
export function loadLedger(root){
 const index=read(path.join(root,'index.json'));require(index.schema===SCHEMA&&index.campaign===CAMPAIGN&&Array.isArray(index.entries),'LEDGER_SCHEMA');
 const captures=new Map(),results=new Map(),events=[],keys=new Set();let head=null;
 for(const item of index.entries){
  require(item&&/^[a-f0-9]{64}$/.test(item.hash)&&item.path==='events/'+item.hash+'.json'&&item.prev===head&&!keys.has(item.key),'CHAIN_INDEX');
  const e=read(path.join(root,item.path));require(hash(e)===item.hash&&e.prev===head&&e.key===item.key,'CHAIN_HASH');
  validateEvent(e,captures,results);
  if(e.kind==='capture'&&e.payload.provenance.kind==='legacy-artifact'){
   const p=e.payload.provenance,a=fs.readFileSync(path.join(root,'original-capture.json')),b=fs.readFileSync(path.join(root,'prior-artifact.json'));
   require(sha(a)===p.originalFileSHA256&&sha(b)===p.priorFileSHA256,'LEGACY_BLOB_HASH');
   const x=JSON.parse(a),y=JSON.parse(b);require(x.digest===hash(x.payload)&&y.digest===hash(y.payload)&&hash(x.payload.captures)===hash(y.payload.captures)&&hash(x.payload.captures.find(c=>c.record.id===e.payload.capture.record.id))===hash(e.payload.capture),'LEGACY_BLOB_CAPTURE');
  }
  keys.add(e.key);events.push(e);head=item.hash;
 }
 require(index.head===head,'CHAIN_HEAD');
 return {index,captures,results,events,keys};
}
export function planAppend(old,newEvents){
 const index=structuredClone(old.index),captures=new Map(old.captures),results=new Map(old.results),existing=new Map(old.events.map(e=>[e.key,e])),files={};
 for(const ev of newEvents){
  const prior=existing.get(ev.key);
  if(prior){const {prev,...p}=prior;const {prev:ignored,...n}=ev;if(hash(p)===hash(n))continue;throw Error('DUPLICATE_CONFLICT:'+ev.key);}
  const e={...ev,prev:index.head};validateEvent(e,captures,results);
  const h=hash(e),item={key:e.key,hash:h,prev:index.head,path:'events/'+h+'.json'};
  index.entries.push(item);index.head=h;files[item.path]=e;existing.set(e.key,e);
 }
 return {index,files,captures,results};
}
export function writePlan(root,plan){
 fs.mkdirSync(path.join(root,'events'),{recursive:true});
 for(const [p,e] of Object.entries(plan.files)){const f=path.join(root,p);if(fs.existsSync(f)){require(hash(read(f))===hash(e),'EXISTING_FILE_CONFLICT');continue;}fs.writeFileSync(f,JSON.stringify(e,null,2)+'\n',{flag:'wx'});}
 const tmp=path.join(root,'index.json.tmp');fs.writeFileSync(tmp,JSON.stringify(plan.index,null,2)+'\n');fs.renameSync(tmp,path.join(root,'index.json'));
}
// Exact official-PRE gate before any runner input. No guessed IDs, changed market line or stale snapshot.
export function selectOffers(offers,officialRows,captures,{now,publishedAt,maxAgeMs=2*3600000,eligible}){
 const counts={seen:0,selected:0,duplicate:0,missingOfficial:0,identityConflict:0,marketConflict:0,staleOfficial:0,notEligible:0},selected=[],decisions=[];
 const pub=Date.parse(publishedAt);
 const offerCounts=new Map(),betmanCounts=new Map();
 for(const g of offers){if(!['soccer','축구'].includes(g.sport))continue;const k=fixtureKey(g),b=String(g.key??'');offerCounts.set(k,(offerCounts.get(k)??0)+1);betmanCounts.set(b,(betmanCounts.get(b)??0)+1);}
 for(const g of offers){
  if(!['soccer','축구'].includes(g.sport)){decisions.push({sport:g.sport,league:g.league,home:g.home,away:g.away,startMs:g.gameDateMs,reason:'OUT_OF_RESEARCH_SCOPE'});continue;}counts.seen++;
  const report=reason=>decisions.push({key:g.key,league:g.league,home:g.home,away:g.away,startMs:g.gameDateMs,reason});
  if(!eligible(g,now)){counts.notEligible++;report('OUTSIDE_ELIGIBLE_WINDOW_OR_INVALID_OFFER');continue;}
  if(offerCounts.get(fixtureKey(g))!==1||betmanCounts.get(String(g.key??''))!==1){counts.identityConflict++;report('FIXTURE_ID_CONFLICT');continue;}
  if(!F(pub)||pub>now||now-pub>maxAgeMs){counts.staleOfficial++;report('STALE_OFFICIAL_PRE');continue;}
  const matches=officialRows.filter(r=>fixtureKey(r)===fixtureKey(g));
  if(matches.length!==1){counts[matches.length?'identityConflict':'missingOfficial']++;report(matches.length?'FIXTURE_ID_CONFLICT':'OFFICIAL_PRE_MISSING');continue;}
  const r=matches[0];
  if(!r.id||r.betmanIdentity!==String(g.key??'').replace(/\|soccer$/,'|축구')||r.fixtureKey!==g.gameKey||r.verificationStatus!=='PENDING'||r.result!=null||!F(r.capturedAt)||r.capturedAt>now||r.capturedAt>=r.startMs||!r.marketResults?.length){counts.identityConflict++;report('FIXTURE_ID_CONFLICT');continue;}
  if(captures.has(r.id)||[...captures.values()].some(c=>fixtureKey(c.record)===fixtureKey(r))){counts.duplicate++;report('ALREADY_LOCKED');continue;}
  const gm=g.markets??[],rm=r.marketResults;
  if(gm.length!==rm.length||!distinct(gm.map(marketKey))||!distinct(rm.map(marketKey))||rm.some(m=>!gm.some(x=>keySignature(x)===keySignature(m)))){counts.marketConflict++;report('MARKET_ID_TYPE_LINE_CONFLICT');continue;}
  // Filter by exact original market IDs; do not silently add markets after official PRE.
  selected.push({offer:g,official:r});counts.selected++;report('SELECTED');
 }
 return {selected,counts,decisions};
}

// Trusted external publisher checks the plan against the exact current Git ref.
// It has no network/write authority here, and never permits file replacement.
export function verifyAppendPlan(old,plan,{currentCommit,artifactCreatedAt,runId,attempt}){
 require(plan?.schema==='shadow-append-plan-v1'&&plan.targetBranch===DATA_BRANCH&&plan.officialChanged===false&&plan.baseCommit===currentCommit&&plan.baseIndexHash===hash(old.index)&&plan.previousHead===old.index.head,'PUBLISH_BASE_OR_SCOPE');
 require(F(artifactCreatedAt)&&artifactCreatedAt>0&&String(plan.summary?.runId)===String(runId)&&String(plan.summary?.attempt)===String(attempt),'PUBLISH_ARTIFACT_ID');
 require(plan.index?.entries?.length>=old.index.entries.length&&hash(plan.index.entries.slice(0,old.index.entries.length))===hash(old.index.entries),'PUBLISH_PREFIX_CHANGED');
 const suffix=plan.index.entries.slice(old.index.entries.length);
 require(Object.keys(plan.files??{}).length===suffix.length&&suffix.length>0,'PUBLISH_FILES');
 const evs=suffix.map(i=>{
  const e=plan.files[i.path];require(e&&hash(e)===i.hash&&e.recordedAt<=artifactCreatedAt&&!old.keys.has(e.key),'PUBLISH_EVENT');
  if(e.kind==='capture')require(artifactCreatedAt<e.payload.capture.record.startMs&&String(e.payload.capture.runId)===String(runId)&&String(e.payload.capture.runAttempt)===String(attempt),'PUBLISH_LATE_CAPTURE_OR_RUN');
  const {prev,...event}=e;return event;
 });
 require(evs.filter(e=>e.kind==='scan'&&String(e.payload.runId)===String(runId)&&String(e.payload.attempt)===String(attempt)).length===1,'PUBLISH_SCAN');
 const checked=planAppend(old,evs);
 require(hash(checked.index)===hash(plan.index)&&hash(checked.files)===hash(plan.files),'PUBLISH_PLAN_CHANGED');
 return checked;
}
