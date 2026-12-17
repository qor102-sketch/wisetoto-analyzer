import {finalStatusProof,scorePlausibility,soccerRegulationProof} from "../../../../lib/postmatch-guards.mjs";
// V13.4.1 validation-only result endpoint with object score parser and safe diagnostics. PRE prediction must be locked before this route is called.
// This route is intentionally separate from the prediction path and is called
// only after the user explicitly locks the prediction and opens validation.

type AnyObj = Record<string, any>;

function num(value: any): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function scoreNodeValue(node: any): { value: number; hint: string } | null {
  const direct = num(node);
  if (direct !== null && direct >= 0) {
    return { value: direct, hint: "direct" };
  }

  if (!node || typeof node !== "object" || Array.isArray(node)) {
    return null;
  }

  for (const key of [
    "current",
    "display",
    "total",
    "overall",
    "score",
    "runs",
    "goals",
    "points",
  ]) {
    const value = num(node?.[key]);
    if (value !== null && value >= 0) {
      return { value, hint: key };
    }
  }

  const periods =
    node?.periods &&
    typeof node.periods === "object" &&
    !Array.isArray(node.periods)
      ? node.periods
      : null;

  if (periods) {
    const values = Object.entries(periods)
      .filter(([key]) => /^period[1-9]\d*$/i.test(key))
      .map(([, value]) => num(value))
      .filter((value): value is number => value !== null && value >= 0);

    if (values.length) {
      return {
        value: values.reduce((sum, value) => sum + value, 0),
        hint: "periods-sum",
      };
    }
  }

  return null;
}

function directScorePair(node: any) {
  if (!node || typeof node !== "object" || Array.isArray(node)) return null;

  const directPairs = [
    ["homeScore", "awayScore"],
    ["home_score", "away_score"],
    ["scoreHome", "scoreAway"],
    ["homeGoals", "awayGoals"],
    ["homeRuns", "awayRuns"],
    ["localteamScore", "visitorteamScore"],
  ];

  for (const [homeKey, awayKey] of directPairs) {
    const homeParsed = scoreNodeValue(node?.[homeKey]);
    const awayParsed = scoreNodeValue(node?.[awayKey]);

    if (homeParsed && awayParsed) {
      return {
        homeScore: homeParsed.value,
        awayScore: awayParsed.value,
        pathHint:
          `${homeKey}.${homeParsed.hint}/${awayKey}.${awayParsed.hint}`,
      };
    }
  }

  const pairFromContainer = (container: any, hint: string) => {
    if (!container || typeof container !== "object" || Array.isArray(container)) return null;

    const simplePairs = [
      ["home", "away"],
      ["localteam", "visitorteam"],
      ["homeTeam", "awayTeam"],
    ];

    for (const [homeKey, awayKey] of simplePairs) {
      const directHome = num(container?.[homeKey]);
      const directAway = num(container?.[awayKey]);
      if (directHome !== null && directAway !== null && directHome >= 0 && directAway >= 0) {
        return { homeScore: directHome, awayScore: directAway, pathHint: `${hint}.${homeKey}/${awayKey}` };
      }

      const homeNode = container?.[homeKey];
      const awayNode = container?.[awayKey];
      const homeParsed = scoreNodeValue(homeNode);
      const awayParsed = scoreNodeValue(awayNode);

      if (homeParsed && awayParsed) {
        return {
          homeScore: homeParsed.value,
          awayScore: awayParsed.value,
          pathHint:
            `${hint}.${homeKey}.${homeParsed.hint}/${awayKey}.${awayParsed.hint}`,
        };
      }
    }

    return null;
  };

  for (const [key, hint] of [
    ["score", "score"],
    ["scores", "scores"],
    ["goals", "goals"],
    ["result", "result"],
    ["finalScore", "finalScore"],
    ["fullTime", "fullTime"],
    ["fulltime", "fulltime"],
  ] as const) {
    const pair = pairFromContainer(node?.[key], hint);
    if (pair) return pair;
  }

  const nestedFullTime =
    node?.score?.fullTime ??
    node?.score?.fulltime ??
    node?.scores?.fullTime ??
    node?.scores?.fulltime ??
    node?.result?.fullTime ??
    node?.result?.fulltime ??
    null;

  const fullTimePair = pairFromContainer(nestedFullTime, "fullTime");
  if (fullTimePair) return fullTimePair;

  return null;
}


function collectScoreLikePaths(
  node: any,
  path = "$",
  depth = 0,
  out: Array<{ path: string; keys: string[]; preview: Record<string, any> }> = []
) {
  if (
    node === null ||
    node === undefined ||
    depth > 5 ||
    out.length >= 80
  ) {
    return out;
  }

  if (Array.isArray(node)) {
    for (let i = 0; i < Math.min(node.length, 8); i += 1) {
      collectScoreLikePaths(
        node[i],
        `${path}[${i}]`,
        depth + 1,
        out
      );
      if (out.length >= 80) break;
    }
    return out;
  }

  if (typeof node !== "object") {
    return out;
  }

  const keys = Object.keys(node);
  const scoreishKeys = keys.filter((key) =>
    /(score|scores|goal|run|point|result|final|home|away|local|visitor|inning|period|quarter|set)/i.test(
      key
    )
  );

  if (scoreishKeys.length) {
    const preview: Record<string, any> = {};
    for (const key of scoreishKeys.slice(0, 12)) {
      const value = node[key];
      preview[key] =
        value === null ||
        ["string", "number", "boolean"].includes(typeof value)
          ? value
          : Array.isArray(value)
            ? `[array:${value.length}]`
            : `[object:${Object.keys(value ?? {}).slice(0, 8).join(",")}]`;
    }

    out.push({
      path,
      keys: scoreishKeys.slice(0, 20),
      preview,
    });
  }

  for (const key of keys.slice(0, 30)) {
    const value = node[key];
    if (
      value &&
      typeof value === "object"
    ) {
      collectScoreLikePaths(
        value,
        `${path}.${key}`,
        depth + 1,
        out
      );
      if (out.length >= 80) break;
    }
  }

  return out;
}

function findFinalScore(root: any) {
  const seen = new Set<any>();
  const queue: Array<{ value: any; path: string; depth: number }> = [{ value: root, path: "root", depth: 0 }];
  const candidates: any[] = [];

  while (queue.length) {
    const current = queue.shift()!;
    if (!current.value || typeof current.value !== "object" || seen.has(current.value) || current.depth > 7) continue;
    seen.add(current.value);

    const pair = directScorePair(current.value);
    if (pair) {
      const pathText = `${current.path} ${pair.pathHint}`.toLowerCase();
      const priority = /final|result|fixture|match|score/.test(pathText) ? 2 : 1;
      const penalty = /inning|period|quarter|half|set/.test(pathText) ? 2 : 0;
      candidates.push({ ...pair, path: current.path, rank: priority - penalty });
    }

    if (Array.isArray(current.value)) {
      current.value.slice(0, 80).forEach((child, index) => queue.push({ value: child, path: `${current.path}[${index}]`, depth: current.depth + 1 }));
    } else {
      for (const [key, child] of Object.entries(current.value as AnyObj)) {
        if (/lineup|statistics|player|odds|prediction/i.test(key)) continue;
        if (child && typeof child === "object") queue.push({ value: child, path: `${current.path}.${key}`, depth: current.depth + 1 });
      }
    }
  }

  return candidates.sort((a,b) => b.rank - a.rank)[0] ?? null;
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  const key = process.env.SPORTSAPI_KEY;
  if (!key) return Response.json({ ok: false, error: "SPORTSAPI_KEY가 설정되지 않았습니다." }, { status: 503 });
  if (!id) return Response.json({ ok: false, error: "fixture id가 필요합니다." }, { status: 400 });

  try {
    const response = await fetch(`https://api.sportsapi.app/v2/fixtures/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    const text = await response.text();
    let payload: any = null;
    try { payload = JSON.parse(text); } catch {}
    if (!response.ok || !payload) {
      return Response.json({ ok: false, error: `SportsAPI fixture 결과 조회 실패 · HTTP ${response.status}` }, { status: response.status || 502 });
    }

    const finalProof=finalStatusProof(payload);
    if(!finalProof.ok){
      return Response.json({ok:false,error:"결과 API의 경기 종료 상태 미확인",fixtureId:id,
        waitReason:"FINAL_STATUS_UNCONFIRMED"},{status:409});
    }
    const sport=new URL(req.url).searchParams.get("sport")??"";
    // A missing sport cannot authorize a generic final score.
    if(!sport)return Response.json({ok:false,waitReason:"SPORT_REQUIRED"},{status:400});
    const soccer=["축구","soccer","football"].includes(sport.toLowerCase());
    const regulation=soccer?soccerRegulationProof(payload):null;
    if(regulation&&!regulation.ok)return Response.json({ok:false,fixtureId:id,waitReason:regulation.reason},{status:409});
    const score = regulation?.ok&&regulation.score?{...regulation.score,path:"explicit-regulation-score"}:findFinalScore(payload);
    if(soccer&&score&&/periods-sum|extra.?time|penalt|shootout/i.test(String(score.path)+" "+String(score.pathHint??"")))
      return Response.json({ok:false,fixtureId:id,waitReason:"SOCCER_REGULATION_SCORE_UNCONFIRMED"},{status:409});
    if (!score) {
      const rootKeys =
        payload && typeof payload === "object"
          ? Object.keys(payload).slice(0, 30)
          : [];
      const dataKeys =
        payload?.data && typeof payload.data === "object" && !Array.isArray(payload.data)
          ? Object.keys(payload.data).slice(0, 30)
          : [];
      return Response.json({
        ok: false,
        error: "SportsAPI Fixture 응답에서 최종 홈/원정 점수를 찾지 못했습니다.",
        fixtureId: id,
        debug: {
          rootKeys,
          dataKeys,
          scoreLikePaths:
            collectScoreLikePaths(
              payload
            ).slice(0, 40),
          validationOnly: true,
        },
      }, { status: 422 });
    }

    const valid=scorePlausibility(sport,score.homeScore,score.awayScore);
    if(!valid.ok){
      return Response.json({ok:false,error:"종목별 종료 점수 검증 실패",fixtureId:id,
        waitReason:valid.reason},{status:409});
    }
    return Response.json({
      ok: true,
      finalConfirmed: true,
      ...(regulation?.ok?{scoreBasis:"REGULATION_90_PLUS_STOPPAGE",sourceEvidence:regulation.evidence}:{}),
      fixtureId: id,
      result: {
        homeScore: score.homeScore,
        awayScore: score.awayScore,
        firstHalfHomeScore: null,
        firstHalfAwayScore: null,
      },
      audit: {
        validationOnly: true,
        resultReadAfterExplicitUserAction: true,
        scorePath: score.path,
        finalStatusEvidence: finalProof.evidence,
      },
    });
  } catch (error: any) {
    return Response.json({ ok: false, error: error?.message ?? "SportsAPI 결과 조회 실패" }, { status: 500 });
  }
}
