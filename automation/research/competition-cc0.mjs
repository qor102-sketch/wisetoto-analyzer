// Durable CC0 data. Source blob hashes verified byte-for-byte at load.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const dir=new URL("./history/competition-cc0/",import.meta.url),D=86400000;
const manifest=JSON.parse(readFileSync(new URL("manifest.json",dir),"utf8")),crosswalk=JSON.parse(readFileSync(new URL("club-aliases.json",dir),"utf8"));
const knownAt=Date.parse(manifest.knownAt);
const norm=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const hash=s=>createHash("sha256").update(s).digest("hex");
const num=s=>String(parseInt(hash(s).slice(0,13),16)+1);
const blob=b=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
const key=(c,n)=>c+":"+norm(n);
const variants=new Map(crosswalk.variants.map(([c,canonical,variant])=>[key(c,variant),key(c,canonical)]));
const club=(c,n)=>variants.get(key(c,n))??key(c,n);
const months=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
export function parseCompetition(raw,competition,season,observedAt){
 let date=null,stage="",total=0,unparsed=0;const rows=[];
 for(const line of raw.split(/\r?\n/)){
  const s=line.trim();
  if(s.startsWith("▪")){stage=s;continue;}
  const d=/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Za-z]{3}) (\d{1,2})(?: (\d{4}))?$/.exec(s);
  if(d){const m=months.indexOf(d[1]),y=d[3]?Number(d[3]):season+Number(m<6),day=Number(d[2]);date=m<0?null:Date.UTC(y,m,day);if(date!==null&&new Date(date).getUTCDate()!==day)date=null;continue;}
  if(!s.includes(" v ")||s.startsWith("#"))continue;
  total++;
  const m=/^(?:\d{1,2}:\d{2}\s+)?(.+?)\s+\(([A-Z]{3})\)\s+v\s+(.+?)\s+\(([A-Z]{3})\)\s+(\d+)\s*-\s*(\d+)(.*)$/.exec(s);
  if(!m||date===null){unparsed++;continue;}
  const h=club(m[2],m[1]),a=club(m[4],m[3]),hs=Number(m[5]),as=Number(m[6]);
  if(h===a||hs>30||as>30){unparsed++;continue;}
  // Only league-phase matches are unambiguously 90-minute results here.
  // Knockout/qualifier scores are archived, never treated as regulation truth.
  const reg=/^▪ League(?: phase|,|$)/i.test(stage)&&!/\b(?:pen\.|a\.e\.t\.|awarded|abandoned)\b/i.test(m[7]);
  rows.push({id:num(competition+"|"+date+"|"+h+"|"+a),competition,home:num(h),away:num(a),homeKey:h,awayKey:a,homeName:m[1],awayName:m[3],hs,as,startMs:date+D-1,knownAt:observedAt,regulationConfirmed:reg,stage,source:"OPENFOOTBALL_CC0"});
 }
 return {total,unparsed,rows};
}
const bundles=[["epl","ENG","eng.1"],["laliga","ESP","esp.1"],["seriea","ITA","ita.1"],["bundesliga","GER","ger.1"],["ligue1","FRA","fra.1"]];
export function loadCompetitionArchive(){
 if(manifest.license!=="CC0-1.0"||!Number.isFinite(knownAt))throw Error("ARCHIVE_MANIFEST");
 const original=readFileSync(new URL("LICENSE.md",dir));if(blob(original)!==manifest.licenseBlob)throw Error("ARCHIVE_LICENSE_HASH");
 const files=[],raw=[],clubs=new Map(),names=new Map();
 const add=(id,k)=>{if(clubs.has(id)&&clubs.get(id)!==k)throw Error("CLUB_ID_COLLISION");clubs.set(id,k);};
 const alias=(ko,id)=>{const k=norm(ko),a=names.get(k)??new Set();a.add(id);names.set(k,a);};
 for(const [file,path,sha,comp,season,expected] of manifest.files){
  const bytes=readFileSync(new URL(file,dir));if(blob(bytes)!==sha)throw Error("ARCHIVE_BLOB_HASH "+file);
  const p=parseCompetition(bytes.toString("utf8"),comp,season,knownAt);
  if(p.total!==expected)throw Error("ARCHIVE_COUNT "+file+" "+p.total+"/"+expected);
  files.push({file,path,sha,total:p.total,parsed:p.rows.length,unparsed:p.unparsed,regulation:p.rows.filter(r=>r.regulationConfirmed).length});raw.push(...p.rows);
  for(const r of p.rows){add(r.home,r.homeKey);add(r.away,r.awayKey);}
 }
 for(const [c,n,ko] of crosswalk.aliases){const id=num(club(c,n));if(clubs.has(id))alias(ko,id);}
 const domestic=[];
 for(const [name,c,competition] of bundles){
  const b=JSON.parse(readFileSync(new URL("./history/openfootball-"+name+".json",import.meta.url),"utf8"));
  if(b.schema!=="openfootball-history-v1"||b.source!=="https://github.com/openfootball/football.json"||!Number.isFinite(Date.parse(b.sourceCommitAt)))throw Error("DOMESTIC_BUNDLE");
  for(const s of b.snapshots)for(const r of s.rows){
   const day=Date.parse(r.date+"T00:00:00Z");if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==r.date||!Array.isArray(r.score)||r.score.length!==2||!r.score.every(x=>Number.isInteger(x)&&x>=0&&x<=30))continue;
   const get=n=>club(n==="AS Monaco FC"?"MCO":c,n),h=get(r.home),a=get(r.away);if(h===a)continue;
   const H=num(h),A=num(a);add(H,h);add(A,a);if(b.aliases[r.home])alias(b.aliases[r.home],H);if(b.aliases[r.away])alias(b.aliases[r.away],A);
   domestic.push({id:num(competition+"|"+day+"|"+h+"|"+a),competition,home:H,away:A,homeKey:h,awayKey:a,hs:r.score[0],as:r.score[1],startMs:day+D-1,knownAt:Math.max(knownAt,Date.parse(b.sourceCommitAt)),regulationConfirmed:true,source:"OPENFOOTBALL_CC0"});
  }
 }
 const extension=JSON.parse(readFileSync(new URL("domestic-extension.json",dir),"utf8")),extensionAt=Date.parse(extension.knownAt);
 if(extension.schema!=="cc0-domestic-extension-v1"||extension.license!=="CC0-1.0"||!Number.isFinite(extensionAt))throw Error("EXTENSION_MANIFEST");
 const extensionStats=[];
 for(const [file,path,sha,c,competition] of extension.files){
  const bytes=readFileSync(new URL(file,dir));if(blob(bytes)!==sha)throw Error("EXTENSION_BLOB_HASH "+file);
  const data=JSON.parse(bytes),before=domestic.length;let last=null;
  for(const r of data.matches??[]){
   const day=Date.parse(r.date+"T00:00:00Z"),s=r.score?.ft;if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==r.date||day+D+2*D>extensionAt||!Array.isArray(s)||s.length!==2||!s.every(x=>Number.isInteger(x)&&x>=0&&x<=30)||typeof r.team1!=="string"||typeof r.team2!=="string")continue;
   const h=club(c,r.team1),a=club(c,r.team2);if(h===a)continue;
   const H=num(h),A=num(a);add(H,h);add(A,a);
   domestic.push({id:num(competition+"|"+day+"|"+h+"|"+a),competition,home:H,away:A,homeKey:h,awayKey:a,hs:s[0],as:s[1],startMs:day+D-1,knownAt:extensionAt,regulationConfirmed:true,source:"OPENFOOTBALL_CC0"});if(!last||r.date>last)last=r.date;
  }
  extensionStats.push({file,path,sha,rows:domestic.length-before,last});
 }
 for(const [c,n,ko] of crosswalk.aliases){const id=num(club(c,n));if(clubs.has(id))alias(ko,id);}
 const dedup=(rows)=>{const m=new Map(),bad=new Set();for(const r of rows){if(m.has(r.id))bad.add(r.id);m.set(r.id,r);}return {rows:[...m.values()].filter(r=>!bad.has(r.id)),duplicateIds:bad.size};};
 const g=dedup(raw),h=dedup(domestic),eligible=dedup([...g.rows.filter(r=>r.regulationConfirmed),...h.rows]);
 return {knownAt:Math.max(knownAt,extensionAt),files,extensionStats,archiveRows:g.rows,domesticRows:h.rows,rows:eligible.rows,duplicateIds:g.duplicateIds+h.duplicateIds+eligible.duplicateIds,clubCount:clubs.size,names,
  resolve(name){const s=names.get(norm(name));return s?.size===1?[...s][0]:null;},sourceHash:hash(JSON.stringify([manifest,crosswalk,extension]))};
}
