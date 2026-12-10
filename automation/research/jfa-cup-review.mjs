// Separate official JFA match identity. No inference from aggregate/PK winner.
const clubs=[
 ["ヴィッセル神戸","비셀고베","7477","Vissel Kobe"],["清水エスパルス","시미즈에스펄스","7104","Shimizu S-Pulse"],
 ["鹿島アントラーズ","가시마앤틀러스","7115","Kashima Antlers"],["セレッソ大阪","세레소오사카","7109","Cerezo Osaka"],
 ["横浜FC","요코하마fc",null,null],["FC東京","fc도쿄","3384","FC Tokyo"],
 ["川崎フロンターレ","가와사키프론탈레","7112","Kawasaki Frontale"],["横浜F・マリノス","요코하마f마리노스","7116","Yokohama F. Marinos"],
 ["FC町田ゼルビア","fc마치다젤비아","22167","Machida Zelvia"],["東京ヴェルディ","도쿄베르디","3393","Tokyo Verdy 1969"],
 ["柏レイソル","가시와레이솔","7476","Kashiwa Reysol"],["ファジアーノ岡山","파지아노오카야마","22522","Fagiano Okayama"],
 ["京都サンガF.C.","교토상가fc","21361","Kyoto Sanga"],["サンフレッチェ広島","산프레체히로시마","7114","Sanfrecce Hiroshima"],
 ["ガンバ大阪","감바오사카","7102","Gamba Osaka"],["浦和レッズ","우라와레드","3385","Urawa Red Diamonds"]
];
const norm=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9가-힣]/g,"");
const esc=s=>s.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&");
export function parseOfficialCup(row,archive,knownAt){
 if(!row||!Number.isInteger(row.n)||row.n<73||row.n>80||row.url!=="https://www.jfa.jp/match/emperorscup_2026/match_page/m"+row.n+".html"||!/^([a-f0-9]{64})$/.test(row.sha256??"")||!Number.isFinite(knownAt))throw Error("JFA_PROVENANCE");
 const s=String(row.excerpt??"").normalize("NFKC"),header=new RegExp("^\\["+row.n+"\\]ラウンド16 2026年12月09日 (\\d{2}:\\d{2}) KickOff .+? 公式記録 ");
 const m=header.exec(s);if(!m)throw Error("JFA_HEADER");
 const startMs=Date.parse("2026-12-09T"+m[1]+":00+09:00");if(!Number.isFinite(startMs)||knownAt-startMs<4*3600000)throw Error("JFA_NOT_FINAL_WINDOW");
 const text=s.slice(m[0].length);
 const opts=clubs.map(c=>esc(c[0])).join("|");
 const re=new RegExp("^("+opts+") (\\d+) (\\d+) 前半 (\\d+) (\\d+) 後半 (\\d+)(?: (\\d+) 延前 (\\d+) (\\d+) 延後 (\\d+))?(?: (\\d+) PK (\\d+))? (\\d+) ("+opts+")(?= |$)");
 const x=re.exec(text);if(!x)throw Error("JFA_SCORE_STRUCTURE");
 const [_,home,htotal,h1,a1,h2,a2,he1,ae1,he2,ae2,hpk,apk,atotal,away]=x;
 const h=clubs.find(c=>c[0]===home),a=clubs.find(c=>c[0]===away);
 if(!h||!a||h===a||![htotal,h1,a1,h2,a2,atotal,...[he1,ae1,he2,ae2,hpk,apk].filter(v=>v!=null)].every(v=>/^\d+$/.test(v)&&Number(v)<=30))throw Error("JFA_SCORE_RANGE");
 const hs=Number(h1)+Number(h2),as=Number(a1)+Number(a2),extra=he1!=null;
 if(hs+Number(he1??0)+Number(he2??0)!==Number(htotal)||as+Number(ae1??0)+Number(ae2??0)!==Number(atotal)||extra&&hs!==as||hpk!=null&&(!extra||htotal!==atotal||hpk===apk))throw Error("JFA_SCORE_SUM");
 // Confirm that the same club labels appear again in the official lineups.
 if(!text.slice(x[0].length).includes(home)||!text.slice(x[0].length).includes(away))throw Error("JFA_TEAM_CONFIRMATION");
 const proof=c=>c[2]&&archive.some(r=>r.competition==="jpn.1"&&((r.home===c[2]&&r.homeName===c[3])||(r.away===c[2]&&r.awayName===c[3])))?c[2]:null;
 return {source:"JFA",sourceGameId:"JFA:2026:"+row.n,competition:"jpn.cup",home,away,homeKo:h[1],awayKo:a[1],homeId:proof(h),awayId:proof(a),startMs,knownAt,hs,as,afterExtra:{home:Number(htotal),away:Number(atotal)},penalties:hpk==null?null:{home:Number(hpk),away:Number(apk)},extraTime:extra,url:row.url,sourceSha256:row.sha256};
}
export function linkCup(r,ledger){
 const g=ledger.filter(x=>x.sport==="축구"&&x.league==="일본 FA컵"&&x.startMs===r.startMs&&norm(x.home)===norm(r.homeKo)&&norm(x.away)===norm(r.awayKo));
 if(g.length!==1)return {status:"LEDGER_ID_UNCONFIRMED"};
 const x=g[0];if(x.verdict==="VERIFIED"&&(x.final?.homeScore!==r.hs||x.final?.awayScore!==r.as))return {status:"EXISTING_RESULT_CONFLICT",key:x.key};
 return {status:x.verdict==="VERIFIED"?"EXISTING_MATCH":"PENDING_REGULATION_EVIDENCE",key:x.key};
}
