import test from 'node:test';
import assert from 'node:assert/strict';
import {buildIndependentForm} from './official-form.mjs';
const t=1798330000000,game={sport:'축구',league:'호주 A리그',home:'멜버른 시티',away:'멜버른 빅토리',startMs:t+3600000};
const comp=(homeAway,name,teamId,score)=>({homeAway,name,shortName:name,teamId:String(teamId),score,linescores:[]});
const ev=(i,date,h,a,hi,ai,final=true)=>({id:String(i),date:new Date(date).toISOString(),statusName:final?'STATUS_FULL_TIME':'STATUS_SCHEDULED',statusDescription:final?'Full Time':'Scheduled',completed:final,competitors:[comp('home',h,hi,1),comp('away',a,ai,0)]});
const target=ev(100,game.startMs,'Melbourne City','Melbourne Victory',1,2,false);
const past=Array.from({length:5},(_,i)=>[ev(200+i,t-(i+1)*86400000,'Melbourne City','Opponent '+i,1,30+i),ev(300+i,t-(i+1)*86400000,'Opponent '+i,'Melbourne Victory',40+i,2)]).flat();
test('source evidence keeps provider IDs, exact scope, event and score provenance',()=>{
 const x=buildIndependentForm(game,[target,...past],t);
 assert.equal(x.reason,'FORM_READY');assert.equal(x.entry.providerHomeId,'1');assert.equal(x.entry.providerAwayId,'2');
 assert.equal(x.entry.recentSummary.home.fixtures[0].providerHomeId,'1');
 assert.match(x.entry.recentSummary.home.fixtures[0].providerSourceUrl,/aus\.1\/scoreboard\?dates=/);
});
test('same alias assigned to multiple provider IDs fails closed even at different kickoff',()=>{
 const conflict=ev(900,t-86400000,'Melbourne City','Other',199,200);
 assert.equal(buildIndependentForm(game,[target,...past,conflict],t).reason,'AMBIGUOUS_TEAM_ID');
 assert.equal(buildIndependentForm({...game,home:'Melbourne'},[target,...past],t).entry,null);
 assert.equal(buildIndependentForm({...game,home:game.away,away:game.home},[target,...past],t).entry,null);
});
