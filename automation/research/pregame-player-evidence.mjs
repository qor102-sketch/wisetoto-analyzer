// Validate a manually reviewed, timestamped report reference; never fetch/store article content.
const F=Number.isFinite,M=60000;
const allowed=new Set(["ligue1.com","www.ligue1.com"]);
export function validateReport(report,fixture,asOf){
 if(!report||!fixture||!F(asOf)||!F(fixture.startMs)||asOf>fixture.startMs-65*M)return {ok:false,reason:"CUTOFF"};
 if(!F(report.publishedAt)||!F(report.observedAt)||report.publishedAt>report.observedAt||report.observedAt>asOf||report.publishedAt<fixture.startMs-7*86400000)return {ok:false,reason:"TIME_UNCONFIRMED"};
 let u;try{u=new URL(report.url);}catch{return {ok:false,reason:"URL"};}
 if(u.protocol!=="https:"||!allowed.has(u.hostname)||!u.pathname.includes("/articles/")||u.username||u.password)return {ok:false,reason:"SOURCE"};
 if(report.reviewed!==true||report.fixtureId!==fixture.id||report.league!==fixture.league||report.homeTeamId!==fixture.homeTeamId||report.awayTeamId!==fixture.awayTeamId||!fixture.homeTeamId||!fixture.awayTeamId||fixture.homeTeamId===fixture.awayTeamId)return {ok:false,reason:"IDENTITY"};
 if(!["EXPECTED_XI","INJURY","SUSPENSION","DOUBTFUL","RETURNED"].includes(report.kind))return {ok:false,reason:"STATUS"};
 if(report.kind==="EXPECTED_XI"&&(!Array.isArray(report.playerIds)||report.playerIds.length!==11||new Set(report.playerIds).size!==11))return {ok:false,reason:"XI_INCOMPLETE"};
 if(!Array.isArray(report.playerIds)||!report.playerIds.length||!report.playerIds.every(x=>typeof x==="string"&&/^\d+$/.test(x)))return {ok:false,reason:"PLAYER_ID"};
 return {ok:true,kind:report.kind,manualReviewRequired:true,sourceContentVerified:false,automatedCollectionEnabled:false,canUseForLivePrediction:false};
}
