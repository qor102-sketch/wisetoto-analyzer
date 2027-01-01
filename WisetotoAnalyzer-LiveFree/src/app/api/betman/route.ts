import {decimal,consistentNumber,timestamp,consistentTimestamp,consistentIdentity,fixtureInputReason,marketSequence,present,rawMarketFingerprint,quoteInputReason,canonicalQuoteIdentity} from "../../../lib/market-input-guard.mjs";
import {betmanProxyEndpoints,requestBetmanFromProxies,safeRelayTrace,safeRelayCode} from "../../../lib/betman-proxy-failover.mjs";
// WISETOTO_ROUTE_DIAG_V4_20260823
const BETMAN_PROXY_ENDPOINTS=betmanProxyEndpoints(process.env);

type AnyObj = Record<string, any>;

type MarketType =
  | "moneyline"
  | "handicap"
  | "total"
  | "other";

function arr(x: any): any[] {
  return Array.isArray(x) ? x : [];
}

function text(x: any) {
  return String(x ?? "").trim();
}

function num(x: any): number | null {
  return decimal(x);
}

function normalizeName(value: any) {
  return text(value)
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[().,\-_/]/g, "");
}

function firstText(
  ...values: any[]
) {
  for (const value of values) {
    const t = text(value);
    if (t) return t;
  }
  return "";
}

function fixtureName(...values: any[]) {
  return values.find(v=>typeof v==="string"&&v.trim())?.trim()??"";
}

function rowHome(
  row: AnyObj
) {
  return fixtureName(
    row?.homeName,
    row?.homeTeamName,
    row?.home?.name,
    row?.homeTeam?.name
  );
}

function rowAway(
  row: AnyObj
) {
  return fixtureName(
    row?.awayName,
    row?.awayTeamName,
    row?.away?.name,
    row?.awayTeam?.name
  );
}

function rowMatchSeq(row: AnyObj) {
  return marketSequence(row);
}

function rowOdds(
  row: AnyObj,
  side:
    | "win"
    | "draw"
    | "lose"
) {
  const aliases =
    side === "win"
      ? [
          row?.winAllot,
          row?.homeAllot,
          row?.winOdds,
          row?.homeOdds,
        ]
      : side === "draw"
        ? [
            row?.drawAllot,
            row?.drawOdds,
          ]
        : [
            row?.loseAllot,
            row?.awayAllot,
            row?.loseOdds,
            row?.awayOdds,
          ];

  // A suspended/invalid primary or a conflicting alternate is not an offer.
  const n = consistentNumber(aliases);
  return n !== null && n > 1 ? n : null;
}


function marketType(row: AnyObj): MarketType {
  const betNm = text(row?.betNm);
  const betTypNm = text(row?.betTypNm);
  const combined =
    `${betNm} ${betTypNm}`.toLowerCase();

  if (
    combined.includes("언더오버") ||
    combined.includes("under") ||
    combined.includes("over")
  ) {
    return "total";
  }

  if (
    combined.includes("핸디캡") ||
    combined.includes("handicap")
  ) {
    return "handicap";
  }

  if (
    combined.includes("sum") ||
    combined.includes("홀짝") ||
    combined.includes("odd") ||
    combined.includes("even")
  ) {
    return "other";
  }

  if (
    combined.includes("승패") ||
    combined.includes("승무패") ||
    combined.includes("승1패") ||
    combined.includes("승n패") ||
    combined.includes("moneyline")
  ) {
    return "moneyline";
  }

  return "other";
}

function sportAliases(row:AnyObj){
 return [row?.sportsItem?.sportsItemEngName,row?.sportsItemEngName,row?.sport,row?.sportCode,row?.itemCode,row?.matchSportId];
}
function recognizedSport(value:any){
 const v=typeof value==="string"||typeof value==="number"?text(value).toLowerCase():"";
 if(["sc","1","soccer","football","축구"].includes(v))return "soccer";
 if(["bs","2","baseball","야구"].includes(v))return "baseball";
 if(["bk","bb","3","basketball","농구"].includes(v))return "basketball";
 if(["vl","vb","4","volleyball","배구"].includes(v))return "volleyball";
 return null;
}
function getSport(row: AnyObj) {
 for(const value of sportAliases(row)){
  const sport=recognizedSport(value);
  if(sport)return sport;
 }
 return firstText(row?.itemCode,row?.sportCode,row?.sport)||null;
}
function conflictingSport(row:AnyObj){
 // Compare recognized textual sport aliases; numeric vendor taxonomy IDs
 // may be different across fields and are not independent identity proof.
 const known=sportAliases(row).filter(v=>typeof v==="string"&&!/^\d+$/.test(v.trim())).map(recognizedSport).filter(Boolean);
 return new Set(known).size>1;
}

// Mirror the Node collector's NBA-only optout at the source route itself.
// Other basketball competitions (KBL, EASL, WNBA) remain available.
function isExcludedNba(game: AnyObj) {
  if (getSport(game) !== "basketball") return false;
  const league = text(game?.league).normalize("NFKC").toLowerCase()
    .replace(/[^a-z0-9가-힣]/g, "");
  return Boolean(league && league !== "wnba" &&
    (league.startsWith("nba") || (league.endsWith("nba") && !league.endsWith("wnba")) ||
      league.includes("미국프로농구") || league.includes("미프로농구")));
}

function getSportName(row: AnyObj) {
  const sport = getSport(row);

  if (sport === "soccer") return "축구";
  if (sport === "baseball") return "야구";
  if (sport === "basketball") return "농구";
  if (sport === "volleyball") return "배구";

  return firstText(
    row?.itemName,
    row?.sportsItem?.sportsItemName
  ) || null;
}

function getMarketLine(row: AnyObj) {
  const type = marketType(row);

  if (type === "total") {
    return (
      consistentNumber([row?.winHandi,row?.loseHandi])
    );
  }

  if (type === "handicap") {
    // Betman 안내상 모든 핸디캡은 홈팀 기준.
    // 일정 데이터에서는 winHandi가 홈 기준값으로 사용되는 행이 확인됨.
    return num(row?.winHandi);
  }

  return null;
}

function getSelections(row: AnyObj) {
  return [
    {
      side: "win",
      label:
        text(row?.winTxt) ||
        text(row?.homeTxt) ||
        null,
      odds:
        rowOdds(
          row,
          "win"
        ),
      line:
        num(row?.winHandi),
    },
    {
      side: "draw",
      label:
        text(row?.drawTxt) ||
        null,
      odds:
        rowOdds(
          row,
          "draw"
        ),
      line:
        num(row?.drawHandi),
    },
    {
      side: "lose",
      label:
        text(row?.loseTxt) ||
        text(row?.awayTxt) ||
        null,
      odds:
        rowOdds(
          row,
          "lose"
        ),
      line:
        num(row?.loseHandi),
    },
  ].filter((x) => {
    if (
      x.label &&
      x.label !== "-"
    ) {
      return true;
    }

    if (
      x.odds !== null &&
      x.odds > 0
    ) {
      return true;
    }

    return false;
  });
}

function summarizeRow(row: AnyObj) {
  const type = marketType(row);
  const start = consistentTimestamp([row?.gameDate,row?.gameDateMs]);

  return {
    matchSeq:
      rowMatchSeq(row),

    gameKey: row?.gameKey ?? null,

    gameDate:
      start !== null ? new Date(start).toISOString() : null,

    gameDateMs: start,

    gameDateStr: row?.gameDateStr ?? null,

    sport: getSport(row),

    sportName:
      getSportName(row),

    leagueCode: consistentIdentity([row?.leagueCode,row?.league?.code]) ?? (!present(row?.leagueCode)&&!present(row?.league?.code)?consistentIdentity([row?.league?.id]):null),
    league: firstText(row?.leagueName,row?.league?.name,row?.meetName,row?.tournamentName) || null,
    homeId: consistentIdentity([row?.homeId,row?.home?.id,row?.homeTeam?.id]),
    home: rowHome(row) || null,
    awayId: consistentIdentity([row?.awayId,row?.away?.id,row?.awayTeam?.id]),
    away: rowAway(row) || null,
    identityConflict: conflictingSport(row)||(present(row.gameKey)&&consistentIdentity([row.gameKey])===null)||[
      [[row?.homeName,row?.homeTeamName,row?.home?.name,row?.homeTeam?.name],[row?.homeId,row?.home?.id,row?.homeTeam?.id]],
      [[row?.awayName,row?.awayTeamName,row?.away?.name,row?.awayTeam?.name],[row?.awayId,row?.away?.id,row?.awayTeam?.id]],
    ].some(([names,ids])=>names.some(v=>present(v)&&typeof v!=="string")||
      (!ids.some(present)&&new Set(names.filter(v=>typeof v==="string"&&v.trim()).map(normalizeName)).size>1)) || [
      [row?.leagueCode,row?.league?.code],
      [row?.homeId,row?.home?.id,row?.homeTeam?.id],
      [row?.awayId,row?.away?.id,row?.awayTeam?.id],
    ].some(xs=>xs.some(present)&&consistentIdentity(xs)===null),
    stadium:
      row?.meetStadiumFullName ??
      row?.meetStadium ??
      null,

    market: {
      type,

      betId:
        row?.betId ?? null,

      betName:
        row?.betNm ?? null,

      betTypeId:
        row?.betTypId ?? null,

      betTypeName:
        row?.betTypNm ?? null,

      marketCode:
        row?.betCode ??
        row?.betTypCode ??
        row?.handi ??
        null,

      displayName:
        firstText(
          row?.betNm,
          row?.betTypNm
        ) || null,

      line:
        getMarketLine(row),

      homeBased:
        type === "handicap",

      rawHandiCode:
        num(row?.handi),

      selections:
        getSelections(row),
    },

    status: {
      live:
        row?.live ?? null,

      matchState:
        row?.matchState ?? null,

      protoStatus:
        row?.protoStatus ?? null,

      gameReject:
        row?.gameReject ?? null,

      buyReject:
        row?.buyReject ?? null,

      single:
        row?.sgl ?? null,
    },
  };
}

type InputAudit = {invalidMarketIdRows:number;unknownSportRows:number;invalidFixtureIdentityRows:number;conflictingFixtureGroups:number;fixtureRowHoldReasons:Record<string,number>;fixtureGroupHoldReasons:Record<string,number>;exactDuplicateRowsRemoved:number};
function incrementReason(counts:Record<string,number>,reason:string){counts[reason]=(counts[reason]??0)+1;}
function groupSchedules(rows: AnyObj[], inputAudit: InputAudit): AnyObj[] {
  const groups = new Map<string, AnyObj>();
  const sequenceCounts = new Map<number,number>();
  // Include conflicted rows: a corrupt alternate alias cannot hide the collision.
  for(const raw of rows){
    const ids=new Set([raw?.matchSeq,raw?.gameSeq,raw?.scheduleSeq,raw?.seqNo].map(decimal).filter((v):v is number=>v!==null&&Number.isSafeInteger(v)&&v>0));
    for(const id of ids)sequenceCounts.set(id,(sequenceCounts.get(id)??0)+1);
  }
  for (const raw of rows) {
    const row = summarizeRow(raw);
    const fixtureReason=fixtureInputReason(row);
    if (fixtureReason || row.matchSeq === null || !row.sport) {
      // These dimensions may overlap; a row with two defects is counted once
      // in each relevant dimension, never as a successfully parsed quote.
      if(row.matchSeq===null)inputAudit.invalidMarketIdRows++;
      if(!row.sport)inputAudit.unknownSportRows++;
      if(fixtureReason){inputAudit.invalidFixtureIdentityRows++;incrementReason(inputAudit.fixtureRowHoldReasons,fixtureReason);}
      continue;
    }

    const key = [
      normalizeName(row.home),
      normalizeName(row.away),
      row.gameDateMs ?? "",
      row.sport ?? "",
    ].join("|");

    if (!groups.has(key)) {
      groups.set(key, {
        key,
        gameKey: row.gameKey,
        gameDate: row.gameDate,
        gameDateMs: row.gameDateMs,
        gameDateStr: row.gameDateStr,

        sport: row.sport,
        sportName: row.sportName,

        leagueCode: row.leagueCode,
        league: row.league,

        homeId: row.homeId,
        home: row.home,

        awayId: row.awayId,
        away: row.away,

        stadium: row.stadium,

        markets: [],
      });
    }

    const group = groups.get(key);

    if (!group) {
      continue;
    }

    // Track the first nonmissing identity. A missing first row must not
    // hide conflicts between two later source rows.
    for (const [k,v] of [["gameKey",row.gameKey],["leagueCode",row.leagueCode],["league",row.league],["homeId",row.homeId],["awayId",row.awayId]]) {
      if (v == null || String(v).trim() === "") continue;
      const prior = group[String(k)];
      if (prior == null || String(prior).trim() === "") group[String(k)] = v;
      else if (String(v) !== String(prior)) group.identityConflict = true;
    }
    group.markets.push({
      matchSeq: row.matchSeq,
      sourceIdentity: {gameKey:row.gameKey, gameDate:raw?.gameDate ?? null, gameDateMs:raw?.gameDateMs ?? null, leagueCode:row.leagueCode, homeId:row.homeId, awayId:row.awayId, matchSeq:raw?.matchSeq ?? null, gameSeq:raw?.gameSeq ?? null, scheduleSeq:raw?.scheduleSeq ?? null, seqNo:raw?.seqNo ?? null},
      inputHoldReason: (sequenceCounts.get(row.matchSeq)??0)>1 ? "DUPLICATE_MARKET_ID" :
        (row.market.type==="handicap"||row.market.type==="total") &&
          row.market.selections.some((selection:AnyObj)=>{
            const rawLine=raw?.[selection.side==="win"?"winHandi":selection.side==="draw"?"drawHandi":"loseHandi"];
            return present(rawLine)&&decimal(rawLine)===null;
          }) ? "INVALID_SELECTION_LINE" : null,
      ...row.market,
      status: row.status,
    });
  }

  inputAudit.conflictingFixtureGroups=[...groups.values()].filter(g=>g.identityConflict).length;
  if(inputAudit.conflictingFixtureGroups)inputAudit.fixtureGroupHoldReasons.FIXTURE_SOURCE_IDENTITY_CONFLICT=inputAudit.conflictingFixtureGroups;
  return [...groups.values()].filter(g=>!g.identityConflict).map((game: AnyObj): AnyObj => {
    const markets = arr(game.markets).map(m=>{
      const reason=quoteInputReason(m,game.sport,canonicalQuoteIdentity,m.line);
      if(reason===null)return m;
      // No downstream caller can mistake a partial/suspended/conflicting market
      // for an analyzable quote. Keep bounded normalized evidence for audit.
      return {...m,inputHoldReason:reason,heldSelections:m.selections,selections:[]};
    });

    return {
      ...game,
      markets,

      moneyline:
        markets.filter(
          (x) => x?.type === "moneyline"
        ),

      handicaps:
        markets.filter(
          (x) => x?.type === "handicap"
        ),

      totals:
        markets.filter(
          (x) => x?.type === "total"
        ),

      otherMarkets:
        markets.filter(
          (x) => x?.type === "other"
        ),
    };
  });
}

function matchesText(
  actual: any,
  wanted: string | null
) {
  if (!wanted) return true;

  const a = normalizeName(actual);
  const w = normalizeName(wanted);

  return (
    a.includes(w) ||
    w.includes(a)
  );
}

function filterGames(
  games: AnyObj[],
  url: URL
) {
  const home =
    url.searchParams.get("home");

  const away =
    url.searchParams.get("away");

  const sport =
    url.searchParams.get("sport");

  const league =
    url.searchParams.get("league");

  const market =
    url.searchParams.get("market");

  return games.filter((game) => {
    if (
      home &&
      !matchesText(game?.home, home)
    ) {
      return false;
    }

    if (
      away &&
      !matchesText(game?.away, away)
    ) {
      return false;
    }

    if (sport) {
      const actual =
        normalizeName(game?.sport);

      const wanted =
        normalizeName(sport);

      if (
        actual !== wanted &&
        !actual.includes(wanted) &&
        !wanted.includes(actual)
      ) {
        return false;
      }
    }

    if (
      league &&
      !matchesText(game?.league, league)
    ) {
      return false;
    }

    if (market) {
      const wanted =
        market.toLowerCase();

      if (
        wanted === "handicap" &&
        !game?.handicaps?.length
      ) {
        return false;
      }

      if (
        (wanted === "total" ||
          wanted === "ou") &&
        !game?.totals?.length
      ) {
        return false;
      }

      if (
        wanted === "moneyline" &&
        !game?.moneyline?.length
      ) {
        return false;
      }
    }

    return true;
  });
}


type ArrayDebug = {
  path: string;
  length: number;
  scheduleLikeCount: number;
};

function isScheduleLikeRow(
  value: any
) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return false;
  }

  const hasTeams =
    Boolean(
      rowHome(value) &&
      rowAway(value)
    );

  const hasMatchSeq = [value?.matchSeq,value?.gameSeq,value?.scheduleSeq,value?.seqNo].some(present);

  const hasOdds =
    (
      [
        "win",
        "draw",
        "lose",
      ] as const
    ).some(
      (side) => {
        const odds =
          rowOdds(
            value,
            side
          );

        return (
          odds !== null &&
          odds > 0
        );
      }
    );

  const hasMarketInfo =
    Boolean(
      text(value?.betNm) ||
      text(value?.betTypNm) ||
      value?.betId != null ||
      value?.betTypId != null ||
      value?.handi != null
    );

  return (
    hasTeams &&
    hasMatchSeq &&
    (
      hasOdds ||
      hasMarketInfo
    )
  );
}


function expandCompSchedules(
  raw: any
) {
  const comp =
    raw?.compSchedules;

  const keys =
    Array.isArray(
      comp?.keys
    )
      ? comp.keys
      : [];

  const datas =
    Array.isArray(
      comp?.datas
    )
      ? comp.datas
      : [];

  if (
    !keys.length ||
    !datas.length
  ) {
    return [];
  }

  const rows: AnyObj[] =
    [];

  for (
    const values of datas
  ) {
    if (
      !Array.isArray(
        values
      )
    ) {
      continue;
    }

    const row: AnyObj =
      {};

    for (
      let i = 0;
      i < keys.length;
      i++
    ) {
      const key =
        String(
          keys[i] ??
          ""
        );

      if (!key) {
        continue;
      }

      row[key] =
        values[i] ??
        null;
    }

    rows.push(row);
  }

  return rows;
}

function collectAllScheduleRows(
  root: any
) {
  const rows: AnyObj[] =
    [];

  const arrays:
    ArrayDebug[] =
    [];

  const seenObjects =
    new Set<any>();

  const seenRows =
    new Set<string>();

  function rowKey(row: AnyObj) {
    return rawMarketFingerprint(row);
  }

  function addRow(
    row: AnyObj
  ) {
    const key =
      rowKey(row);

    if (
      seenRows.has(key)
    ) {
      return;
    }

    seenRows.add(key);
    rows.push(row);
  }

  function walk(
    value: any,
    path: string,
    depth: number
  ) {
    if (
      value == null ||
      depth > 12
    ) {
      return;
    }

    if (
      typeof value !==
      "object"
    ) {
      return;
    }

    if (
      seenObjects.has(value)
    ) {
      return;
    }

    seenObjects.add(value);

    if (
      Array.isArray(value)
    ) {
      let scheduleLikeCount =
        0;

      for (
        let i = 0;
        i < value.length;
        i++
      ) {
        const item =
          value[i];

        if (
          isScheduleLikeRow(
            item
          )
        ) {
          scheduleLikeCount++;
          addRow(item);
        }

        walk(
          item,
          `${path}[${i}]`,
          depth + 1
        );
      }

      arrays.push({
        path,
        length:
          value.length,
        scheduleLikeCount,
      });

      return;
    }

    if (
      isScheduleLikeRow(
        value
      )
    ) {
      addRow(value);
    }

    for (
      const [
        key,
        child,
      ] of Object.entries(
        value
      )
    ) {
      walk(
        child,
        path
          ? `${path}.${key}`
          : key,
        depth + 1
      );
    }
  }

  walk(
    root,
    "root",
    0
  );

  arrays.sort(
    (a, b) =>
      b.scheduleLikeCount -
        a.scheduleLikeCount ||
      b.length -
        a.length
  );

  return {
    rows,
    arrays,
  };
}

function rowHasUsableOdds(row: AnyObj) {
  return (
    (["win", "draw", "lose"] as const).some((side) => {
      const odds = rowOdds(row, side);
      return odds !== null && odds > 1;
    })
  );
}

function rowIsFuture(row: AnyObj, now = Date.now()) {
  const value =
    consistentTimestamp([row?.gameDate,row?.gameDateMs]);

  return (
    value !== null &&
    value > now
  );
}

function marketHasUsableOdds(market: AnyObj) {
  return arr(market?.selections).some(
    (selection) =>
      num(selection?.odds) !== null &&
      Number(selection?.odds) > 1
  );
}

function gameIsFutureWithOdds(game: AnyObj, now = Date.now()) {
  const value =
    consistentTimestamp([game?.gameDateMs,game?.gameDate]);

  return (
    value !== null &&
    Number.isFinite(value) &&
    value > now &&
    arr(game?.markets).some(marketHasUsableOdds)
  );
}

function sportCounts(games: AnyObj[], onlyFuture = false) {
  const now = Date.now();
  const base = {
    soccer: { games: 0, markets: 0 },
    baseball: { games: 0, markets: 0 },
    basketball: { games: 0, markets: 0 },
    volleyball: { games: 0, markets: 0 },
    other: { games: 0, markets: 0 },
  };

  for (const game of games) {
    if (
      onlyFuture &&
      !gameIsFutureWithOdds(game, now)
    ) {
      continue;
    }

    const sport = String(game?.sport ?? "");
    const key =
      sport === "soccer" ||
      sport === "baseball" ||
      sport === "basketball" ||
      sport === "volleyball"
        ? sport
        : "other";

    base[key].games += 1;

    base[key].markets += arr(game?.markets).filter(
      (market) =>
        !onlyFuture ||
        marketHasUsableOdds(market)
    ).length;
  }

  return base;
}

async function fetchBetman(gmTs?:number|null,gmId="G101"){
 return requestBetmanFromProxies(BETMAN_PROXY_ENDPOINTS,{gmTs,gmId});
}

export async function GET(
  req: Request
) {
  // Diagnostic-only route phase. Provider quote update time is not supplied.
  let stage="REQUEST";
  let relayTrace: AnyObj | null=null;
  try {
    const url =
      new URL(req.url);

    const requestedGmTsRaw = Number(url.searchParams.get("gmTs"));
    const requestedGmTs =
      Number.isFinite(requestedGmTsRaw) && requestedGmTsRaw > 0
        ? requestedGmTsRaw
        : null;
    const requestedGmId =
      String(url.searchParams.get("gmId") ?? "G101").trim() || "G101";

    stage="RELAY_FETCH";
    const fetched=await fetchBetman(requestedGmTs,requestedGmId);
    relayTrace=safeRelayTrace(fetched.relayTrace);
    stage="NORMALIZATION";
    const raw=fetched.data;
    if(url.searchParams.get("health")==="1")
      return Response.json({ok:true,source:"Betman",relay:fetched.relayIndex===0?"primary":"fallback",
        fresh:true,checkedAt:new Date().toISOString(),relayTrace},
        {headers:{"cache-control":"no-store"}});

    /*
     * 예전에는 raw.schedulesList 하나만 읽었습니다.
     * 이제는 Betman 원본 JSON 전체를 재귀 탐색해서
     * matchSeq + 홈/원정 + 배당/마켓 정보가 있는 모든 행을 수집합니다.
     */
    /*
     * gameInfoInq.do 의 실제 전체 발매표는
     * raw.compSchedules.keys + raw.compSchedules.datas
     * 형태로 압축되어 내려옵니다.
     *
     * keys 배열을 컬럼명으로 사용해 datas의 각 배열을
     * 다시 객체(row)로 복원한 뒤, 기존 schedulesList 등에서
     * 발견한 객체형 행과 합칩니다.
     */
    const expandedCompSchedules =
      expandCompSchedules(
        raw
      );

    const collected =
      collectAllScheduleRows(
        raw
      );

    const mergedRows =
      [
        ...expandedCompSchedules,
        ...collected.rows,
      ];

    /*
     * compSchedules와 다른 배열에 같은 마켓 행이 동시에
     * 존재할 수 있으므로 경기번호 + 마켓 식별값 + 기준값/배당 조합으로
     * 완전히 같은 행만 중복 제거합니다.
     */
    const deduped =
      new Map<
        string,
        AnyObj
      >();

    for (
      const row of mergedRows
    ) {
      /*
       * 현재 라운드의 관측된 matchSeq는 시장 행 식별자입니다.
       * 원본 공급사 계약이 확인되지 않아 동일 ID의 상이한 행을
       * 임의로 병합하거나 선택하지 않습니다. 완전 동일 행만 제거하고
       * 나머지는 groupSchedules에서 충돌로 보류합니다.
       */
      const key = rawMarketFingerprint(row);

      /*
       * compSchedules 복원 행을 우선 보존합니다.
       * 앞에서 먼저 들어오기 때문에 동일 key가 있으면 덮지 않습니다.
       */
      if (
        !deduped.has(key)
      ) {
        deduped.set(
          key,
          row
        );
      }
    }

    const schedules =
      Array.from(
        deduped.values()
      );

    const inputAudit: InputAudit={invalidMarketIdRows:0,unknownSportRows:0,invalidFixtureIdentityRows:0,conflictingFixtureGroups:0,fixtureRowHoldReasons:{},fixtureGroupHoldReasons:{},exactDuplicateRowsRemoved:mergedRows.length-schedules.length};
    const grouped: AnyObj[] = groupSchedules(schedules,inputAudit).filter(game => !isExcludedNba(game));
    const games = grouped.filter(game => ["soccer","baseball"].includes(getSport(game)??""));
    const marketHoldReasons:Record<string,number>={};
    for(const game of games)for(const market of arr(game.markets))if(market.inputHoldReason)incrementReason(marketHoldReasons,market.inputHoldReason);

    const now =
      Date.now();

    const rawCompFutureRowCount =
      expandedCompSchedules.filter(
        (row) =>
          rowIsFuture(row, now) &&
          rowHasUsableOdds(row)
      ).length;

    const routeFutureGames: AnyObj[] =
      games.filter(
        (game: AnyObj) =>
          gameIsFutureWithOdds(
            game,
            now
          )
      );

    const routeFutureMarketRowCount =
      routeFutureGames.reduce<number>(
        (sum: number, game: AnyObj) =>
          sum +
          arr(game?.markets).filter(
            marketHasUsableOdds
          ).length,
        0
      );

    const scope = String(url.searchParams.get("scope") ?? "all").toLowerCase();
    const daysRaw = Number(url.searchParams.get("days") ?? 0);
    const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(daysRaw, 365) : null;
    const scopedGames = games.filter((game: AnyObj) => {
      if (scope === "all") return true;
      const value = consistentTimestamp([game?.gameDateMs,game?.gameDate]);
      if (value === null || !Number.isFinite(value)) return false;
      if (scope === "future") return value > now;
      if (scope === "past") {
        if (value >= now) return false;
        if (days !== null && value < now - days * 24 * 60 * 60 * 1000) return false;
        return true;
      }
      return true;
    });

    const filtered =
      filterGames(
        scopedGames,
        url
      );

    const currentLottery =
      raw?.currentLottery ??
      null;

    stage="RESPONSE";
    return Response.json({
      ok: true,
      relayTrace,

      source:
        "Betman",

      endpoint:
        fetched.relayIndex===0?"primary":"fallback",

      fetchedAt:
        new Date().toISOString(),

      round: {
        gmId:
          currentLottery
            ?.gmId ??
          null,

        gameName:
          currentLottery
            ?.gameName ??
          null,

        gmTs:
          currentLottery
            ?.gmTs ??
          null,

        roundNumber:
          currentLottery
            ?.gmOsidTs ??
          null,

        year:
          currentLottery
            ?.gmOsidTsYear ??
          null,

        saleStatus:
          currentLottery
            ?.saleStatus ??
          null,

        saleStartDate:
          currentLottery
            ?.saleStartDate
            ? new Date(
                Number(
                  currentLottery
                    .saleStartDate
                )
              ).toISOString()
            : null,

        saleEndDate:
          currentLottery
            ?.saleEndDate
            ? new Date(
                Number(
                  currentLottery
                    .saleEndDate
                )
              ).toISOString()
            : null,
      },

      count:
        filtered.length,
      scopeExcluded: grouped.length > games.length,
      scopeOriginalGameCount: grouped.length,
      scopeExcludedCount: grouped.length - games.length,

      rawScheduleCount:
        schedules.length,

      compScheduleKeyCount:
        Array.isArray(
          raw?.compSchedules
            ?.keys
        )
          ? raw.compSchedules
              .keys.length
          : 0,

      compScheduleDataCount:
        Array.isArray(
          raw?.compSchedules
            ?.datas
        )
          ? raw.compSchedules
              .datas.length
          : 0,

      sourceArrayCount:
        collected.arrays.length,

      sourceArrays:
        collected.arrays
          .filter(
            (x) =>
              x.scheduleLikeCount >
              0
          )
          .slice(0, 50),

      collectedSports:
        Array.from(
          new Set(
            games
              .map(
                (g: AnyObj) =>
                  g?.sportName ??
                  g?.sport ??
                  null
              )
              .filter(Boolean)
          )
        ),

      collectedLeagues:
        Array.from(
          new Set(
            games
              .map(
                (g: AnyObj) =>
                  g?.league ??
                  null
              )
              .filter(Boolean)
          )
        ),

      marketRowCount:
        games.reduce(
          (
            sum,
            game: AnyObj
          ) =>
            sum +
            arr(
              game?.markets
            ).length,
          0
        ),

      diagnostics: {
        inputSafetyVersion:2,
        inputSafety:{...inputAudit,marketHoldReasons,fixturesWithHeldMarkets:games.filter(g=>arr(g.markets).some(m=>m.inputHoldReason)).length,fixturesWithNoNormalMarkets:games.filter(g=>arr(g.markets).every(m=>m.inputHoldReason)).length,normalMarkets:games.flatMap(g=>arr(g.markets)).filter(m=>!m.inputHoldReason).length,heldMarkets:games.flatMap(g=>arr(g.markets)).filter(m=>m.inputHoldReason).length},
        rawCompScheduleRows:
          expandedCompSchedules.length,

        rawCompFutureRowCount,

        recursivelyCollectedRows:
          collected.rows.length,

        mergedRowCount:
          mergedRows.length,

        dedupedRowCount:
          schedules.length,

        groupedGameCount:
          games.length,

        groupedMarketRowCount:
          games.reduce(
            (sum, game) =>
              sum +
              arr(game?.markets).length,
            0
          ),

        routeFutureGameCount:
          routeFutureGames.length,

        routeFutureMarketRowCount,

        sportsAll:
          sportCounts(
            games,
            false
          ),

        sportsFuture:
          sportCounts(
            games,
            true
          ),
      },

      filters: {
        home:
          url.searchParams.get(
            "home"
          ),

        away:
          url.searchParams.get(
            "away"
          ),

        sport:
          url.searchParams.get(
            "sport"
          ),

        league:
          url.searchParams.get(
            "league"
          ),

        market:
          url.searchParams.get(
            "market"
          ),

        scope:
          url.searchParams.get(
            "scope"
          ) ?? "all",

        days:
          url.searchParams.get(
            "days"
          ),
      },

      games:
        filtered,

      debug: {
        message:
          "Betman gameInfoInq.do의 compSchedules 압축 데이터를 복원하고 기타 경기행을 병합한 뒤 경기별/게임유형별로 분류했습니다.",

        usage: [
          "/api/betman",
          "/api/betman?sport=soccer",
          "/api/betman?market=handicap",
          "/api/betman?market=total",
          "/api/betman?home=아스널&away=리즈",
          "/api/betman?scope=past&sport=baseball&days=60",
        ],

        notes: [
          "핸디캡은 Betman 안내에 따라 홈팀 기준으로 해석합니다.",
          "언더오버 기준값은 수집된 경기행의 winHandi/loseHandi에서 읽습니다.",
          "같은 실제 경기에 여러 핸디캡/UO 기준값이 존재할 수 있으므로 배열로 보존합니다.",
          "배당은 Betman 원본에서 발견한 모든 경기행의 winAllot/drawAllot/loseAllot 값을 그대로 사용합니다.",
          "전체 발매표의 핵심 데이터는 compSchedules.keys + compSchedules.datas를 복원해서 사용합니다.",
          "schedulesList 등 객체형 경기행이 있으면 추가로 병합합니다.",
          "응답의 sourceArrays를 보면 실제로 어느 배열에서 몇 개의 경기행을 찾았는지 확인할 수 있습니다.",
        ],
      },
    });
  } catch (e: any) {
    // Never expose arbitrary exception messages or properties in a public response.
    // Only the relay helper's own bounded codes are admissible during a relay failure.
    const failedRelay=stage==="RELAY_FETCH";
    // Revalidate even the helper's evidence before it crosses the public API boundary.
    const trace=safeRelayTrace({stage,attempts:relayTrace?.attempts??(failedRelay?e?.relayTrace?.attempts:[])??[]});
    const first=trace?.attempts[0]?.code;
    const code=failedRelay?(safeRelayCode(first)??(trace?.attempts.length===0&&e?.code==="NO_VALID_PROXY_CONFIG"?"NO_VALID_PROXY_CONFIG":"UNKNOWN")):"BETMAN_RELAY_FETCH_FAILED";
    const publicError=failedRelay
      ? "BETMAN_PROXY_UNAVAILABLE:"+code+(trace?.attempts.length?" ["+trace.attempts
          .map((a: AnyObj)=>"relay"+a.relay+":"+a.code).join(", ")+"]":"")
      : "BETMAN_ROUTE_FAILED:"+stage;
    return Response.json(
      {
        ok: false,

        source:
          "Betman",

        proxyUrl:
          "configured-Betman-relay",

        errorCode:code,
        relayTrace: trace,
        error:publicError,

        fetchedAt:
          new Date().toISOString(),
      },
      {
        status: 502,
      }
    );
  }
}
