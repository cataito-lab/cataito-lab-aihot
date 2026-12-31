import { listSources } from "@/lib/news";

export const runtime = "edge";

// 只读公开接口：允许边缘缓存（信源清单变化极慢，5 分钟足够新鲜）。
const SOURCES_CACHE_CONTROL = "public, s-maxage=300, stale-while-revalidate=600";

export async function GET() {
  try {
    const sources = await listSources();
    return Response.json({ sources }, { headers: { "Cache-Control": SOURCES_CACHE_CONTROL } });
  } catch (err) {
    console.error("[api/sources]", err);
    return Response.json({ error: "internal error" }, { status: 500 });
  }
}
