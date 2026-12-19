// Manually reviewed, exact fixture-specific official evidence. Not an inferred
// score or fabricated ESPN ID. Match page FINAL + both club reports, and
// official competition/club pregame time (Oct 25 18:00 PDT = Oct 26 01:00Z).
// Reviewed 2026-12-19. This registry can ONLY recover an existing frozen PRE.
const MLS=Object.freeze({
 version:"mls-official-reviewed-v1",
 id:"lafcvsla-10-25-2026",
 sport:"축구",league:"미국 메이저리그사커",home:"LAFC",away:"LA 갤럭시",
 startMs:1792976400000,reviewedAt:Date.parse("2026-12-19T13:13:31Z"),
 source:"MLS_OFFICIAL",evidence:"MLS_OFFICIAL_LEAGUE_AND_CLUB_FINAL",
 score:Object.freeze({homeScore:2,awayScore:2}),
 urls:Object.freeze([
  "https://www.mlssoccer.com/competitions/mls-regular-season/2026/matches/lafcvsla-10-25-2026/",
  "https://www.lafc.com/news/recap-lafc-2-2-galaxy-2026-mls-season-october-26",
  "https://www.lagalaxy.com/news/match-report-paintsil-bags-a-brace-la-galaxy-battle-lafc-to-2-2-draw-at-bmo-stadium",
  "https://www.mlssoccer.com/news/el-trafico-returns-lafc-la-galaxy-chase-playoff-push-md32-2026",
  "https://www.lafc.com/news/preview-lafc-vs-la-galaxy-2026-mls-season-october-25"
 ])
});
const norm=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9가-힣]/g,"");
export function reviewedOfficialFinal(r,now){
 if(!r||!Number.isFinite(now)||now<MLS.reviewedAt||r.sport!==MLS.sport||r.startMs!==MLS.startMs||["league","home","away"].some(k=>norm(r[k])!==norm(MLS[k])))return null;
 return MLS;
}
export function validReviewedOfficialFinal(r,source,id,evidence,score,observedAt,now){
 const p=reviewedOfficialFinal(r,now);
 return !!p&&source===p.source&&id===p.id&&evidence===p.evidence&&score?.homeScore===p.score.homeScore&&score?.awayScore===p.score.awayScore&&Number.isFinite(observedAt)&&observedAt>=p.reviewedAt&&observedAt<=now;
}
