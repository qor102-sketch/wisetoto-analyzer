import test from 'node:test';
import assert from 'node:assert/strict';
import {opponentElo} from './opponent-elo-research.mjs';
const t=1798370000000,league='eng.1',opts={league,targetId:'9',homeId:'1',awayId:'2',observedAt:t,startMs:t+3600000};
const row=(i,over={})=>({id:String(100+i),league,homeId:'1',awayId:'2',homeScore:2,awayScore:0,startMs:t-(10-i)*86400000,observedAt:t,evidence:'ESPN_SCOREBOARD_FINAL',source:'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=20261220',...over});
test('time-ordered ratings, minimum sample, no hindsight and league separation',()=>{
 const rows=Array.from({length:5},(_,i)=>row(i));const x=opponentElo(rows,opts);assert.equal(x.status,'READY_DIAGNOSTIC');assert.deepEqual(x.counts,[5,5]);assert.ok(x.ratings[0]>1500&&x.ratings[1]<1500);assert.equal(x.walkForward[0].homeBefore,null);
 assert.deepEqual(opponentElo([...rows,row(9,{id:'9'}),row(10,{startMs:t+1}),row(8,{league:'eng.2'}),row(11,{observedAt:t+1})],opts).ratings,x.ratings);
 assert.equal(opponentElo(rows.slice(0,4),opts).ratings,null);
});
test('duplicate conflict, overlapping simultaneous fixtures, and kickoff gate',()=>{
 const rows=Array.from({length:5},(_,i)=>row(i));assert.equal(opponentElo([...rows,row(0,{homeScore:0})],opts).status,'HELD_SAMPLE_LT5');
 assert.equal(opponentElo([...rows,row(6,{startMs:rows[0].startMs,awayId:'3'})],opts).status,'HELD_SAMPLE_LT5');
 assert.equal(opponentElo(rows,{...opts,startMs:t}).status,'HELD_ID_OR_TIME');
});
