import { NextResponse } from "next/server";
import { HistoryError, readHistory, parsePage, makeHistoryResponse } from "../../../../lib/public-history-view.mjs";

// Public, sanitized Actions projection; never read private tracker/credentials.
const SOURCE = "https://raw.githubusercontent.com/qor102-sketch/wisetoto-analyzer/automation-data/automation-history.json";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const page = parsePage(new URL(request.url).searchParams);
    const sourceUrl = SOURCE + "?refresh=" + Math.floor(Date.now()/120000);
    const res = await fetch(sourceUrl, {
      cache: "no-store", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: "자동분석 공개 이력을 불러오지 못했습니다.", sourceStatus: res.status },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    const history = await readHistory(res);
    let scanHealth: Record<string, unknown> | null = null;
    // Compact clients fetch health independently; avoid repeating large health metadata.
    try {
      if (page?.view !== "compact-v1") {
      const healthUrl = "https://raw.githubusercontent.com/qor102-sketch/wisetoto-analyzer/automation-data/automation-health.json?refresh=" + Math.floor(Date.now()/120000);
      const healthRes = await fetch(healthUrl, {
        cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(8000)
      });
      if(healthRes.ok){
        const candidate: unknown = await healthRes.json();
        if(candidate && typeof candidate === "object" &&
          (candidate as Record<string,unknown>).schema === "wisetoto-auto-scan-health-v1")
          scanHealth = candidate as Record<string,unknown>;
      }
      }
    } catch {
      // Legacy dashboards remain readable if the health file is not published yet.
    }
    const result = makeHistoryResponse(history, scanHealth, page);
    return new NextResponse(result.json, { headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": page ? "no-store" : "public, max-age=45, s-maxage=90, stale-while-revalidate=90"
    } });
  } catch (error) {
    if (error instanceof HistoryError) {
      return NextResponse.json({ok:false, error:error.code,
        ...(error.code === "HISTORY_PAGINATION_REQUIRED" ? {pagination:{first:"?offset=0&limit=100", note:"다음 페이지는 snapshot과 nextOffset을 함께 사용하세요."}} : {})
      }, {status:error.status, headers:{"Cache-Control":"no-store"}});
    }
    return NextResponse.json(
      { ok: false, error: "자동분석 이력 연결에 실패했습니다. 잠시 후 다시 조회해 주세요." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
