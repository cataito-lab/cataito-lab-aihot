import type { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";

const intlMiddleware = createMiddleware(routing);

// 新闻延迟 2 分钟可接受；stale-while-revalidate 让 Cloudflare 在回源刷新期间
// 继续吐旧内容（用户侧无等待，回源频率降到 1/120s 一次）。
const PAGE_CACHE_CONTROL = "public, s-maxage=120, stale-while-revalidate=600";

// locale 只存在于路径（/en、/zh…）里，localeDetection: false 也不做浏览器嗅探。
// 因此公开页面没有「按访客变化」的响应，GET 必须可以缓存。
export default function middleware(request: NextRequest) {
  const response = intlMiddleware(request);

  // 只对 GET 加缓存头：POST/PUT 等不做缓存。
  if (request.method === "GET") {
    response.headers.set("Cache-Control", PAGE_CACHE_CONTROL);
    // 边缘缓存的 key 需带上 locale 相关请求头，避免多语言串味。
    response.headers.set("Vary", "Accept-Encoding, RSC, Next-Router-State-Tree, Next-Router-Prefetch, Accept-Language");
  }

  // ⚠️ 关键：Cloudflare 不缓存带 Set-Cookie 的响应。
  // next-intl 的 syncCookie 在 localeDetection: false 时本不会写 NEXT_LOCALE，
  // 但历史版本/其他路径可能写。这里兜底：locale 与路径一致时抹掉该 Set-Cookie，
  // 让响应可缓存；仅当 cookie 与路径 locale 不一致（用户刚切换语言）才保留，
  // 保证语言切换行为不回归。
  const setCookie = response.headers.get("Set-Cookie");
  if (setCookie) {
    const match = /NEXT_LOCALE=([^;]+)/i.exec(setCookie);
    const cookieLocale = match?.[1]?.trim().toLowerCase();
    const pathLocale = localeFromPath(request.nextUrl.pathname);
    const sameLocale =
      cookieLocale !== undefined &&
      pathLocale !== undefined &&
      cookieLocale === pathLocale;
    const onlyLocaleCookie = /^\s*NEXT_LOCALE=/i.test(setCookie);
    if (sameLocale || !onlyLocaleCookie) {
      response.headers.delete("Set-Cookie");
    }
  }

  return response;
}

/** 从路径首段解析 locale（/en/... → en）；非 locale 路径返回 undefined。 */
function localeFromPath(pathname: string): string | undefined {
  const seg = pathname.split("/")[1]?.toLowerCase();
  if (!seg) return undefined;
  return (routing.locales as readonly string[]).includes(seg) ? seg : undefined;
}

export const config = {
  // llms.txt must be excluded: next-intl would otherwise 307-redirect /llms.txt
  // to /en/llms.txt (which 404s), making agent instructions unreachable.
  // Vary: Accept for markdown is set in src/app/llms.txt/route.ts, not here —
  // Next overrides Vary on HTML responses with its own RSC headers.
  // favorites 排除：该页是 noindex 的个性化空壳（数据在浏览器 localStorage），
  // 缓存它没有收益只有风险，直接不参与缓存。
  matcher: ["/((?!api|_next|_vercel|favicon.ico|llms.txt|robots.txt|sitemap.xml|sitemap-index.xml|rss.xml|.*favorites.*|.*\\.png$|.*\\.jpg$|.*\\.svg$).*)"],
};
