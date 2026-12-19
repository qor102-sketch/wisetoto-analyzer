// Public hashes commit the frozen shadow locks without exposing their market
// probabilities or full original quotes; older backups cannot erase them.
import {createHash} from "node:crypto";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
export function shadowCommitments(state){
 const s=state?.meta?.officialHandicapShadow;
 if(s==null)return {version:1,locks:[]};
 if(s.version!=="official-handicap-three-way-v1"||!Array.isArray(s.locks))throw Error("SHADOW_COMMITMENT_SCHEMA");
 const locks=s.locks.map(l=>{
  if(!l||typeof l.recordId!=="string"||!l.recordId||typeof l.marketKey!=="string"||!l.marketKey||l.version!==s.version||!Number.isFinite(l.lockedAt)||!Number.isFinite(l.startMs)||l.lockedAt>=l.startMs)throw Error("SHADOW_COMMITMENT_LOCK_INVALID");
  return {id:hash([l.recordId,l.marketKey]),digest:hash(canonical(l))};
 }).sort((a,b)=>a.id.localeCompare(b.id));
 if(new Set(locks.map(l=>l.id)).size!==locks.length)throw Error("SHADOW_COMMITMENT_DUPLICATE");
 return {version:1,locks};
}
export function assessShadowCommitments(state,prior){
 try{
  const actual=shadowCommitments(state),stored=prior?.officialHandicapCommitments;
  if(stored===undefined)return {ok:true,previous:0,restored:actual.locks.length,missing:0,mismatch:0};
  if(stored?.version!==1||!Array.isArray(stored.locks)||stored.locks.some(x=>!x||!/^([0-9a-f]{64})$/.test(x.id)||!/^([0-9a-f]{64})$/.test(x.digest))||new Set(stored.locks.map(x=>x.id)).size!==stored.locks.length)throw Error("PUBLIC_SHADOW_COMMITMENT_SCHEMA");
  const index=new Map(actual.locks.map(l=>[l.id,l.digest])),missing=stored.locks.filter(l=>!index.has(l.id)).length,mismatch=stored.locks.filter(l=>index.has(l.id)&&index.get(l.id)!==l.digest).length;
  return {ok:missing===0&&mismatch===0,previous:stored.locks.length,restored:actual.locks.length,missing,mismatch};
 }catch{return {ok:false,reason:"SHADOW_COMMITMENT_SCHEMA_INVALID"};}
}

export function preservePublishedShadowCommitments(old,next){
 const a=old?.officialHandicapCommitments,b=next?.officialHandicapCommitments;
 if(a===undefined&&b===undefined)return true;
 const valid=v=>v?.version===1&&Array.isArray(v.locks)&&v.locks.every(x=>x&&/^[0-9a-f]{64}$/.test(x.id)&&/^[0-9a-f]{64}$/.test(x.digest))&&new Set(v.locks.map(x=>x.id)).size===v.locks.length;
 if(!valid(b)||(a!==undefined&&!valid(a)))return false;
 const by=new Map(b.locks.map(l=>[l.id,l.digest]));
 return (a?.locks??[]).every(l=>by.get(l.id)===l.digest);
}
