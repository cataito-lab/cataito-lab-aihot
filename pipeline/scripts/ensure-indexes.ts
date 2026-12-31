/**
 * 补齐 Turso 上缺失的索引（幂等，可重复跑）。
 *
 * 背景：站点 2026-12 出现「页面请求每个都回源读库 → Turso rows read 超配额 75%
 * → 免费档 10ms CPU 上限被杀」。除边缘缓存外，读路径查询本身也要能走索引：
 *
 *  1. idx_articles_score_pub    — listArticles 时间序默认排序
 *     ORDER BY published_at DESC, id DESC，WHERE 里带
 *     (score_final IS NULL OR score_final >= 60)。原先只有 idx_articles_published
 *     (published_at DESC)，id 作为并列 tiebreaker 仍需回表排序。
 *  2. idx_articles_summarized   — 首页/简报/健康检查按 summarized_at 取最新。
 *  3. idx_articles_published_score — listArticles 的 WHERE + ORDER BY 组合。
 *  4. idx_events_source_count   — sitemap 的 listEventKeys：WHERE source_count >= 2
 *     ORDER BY last_seen DESC。
 *  5. idx_sources_enabled       — 只列启用信源时避免全表。
 *
 * 索引只加不删；SQLite 在数据量小的时候可能仍选全表扫描（优化器估算），
 * 这里的目标是让「有索引可用」，配合 LIMIT 让 rows read 可控。
 */
import "../src/env";
import { getDb } from "../src/db";

const INDEXES: { name: string; sql: string }[] = [
  {
    name: "idx_articles_score_pub",
    sql: "CREATE INDEX IF NOT EXISTS idx_articles_score_pub ON articles (score_final DESC, published_at DESC, id DESC)",
  },
  {
    name: "idx_articles_summarized_at",
    sql: "CREATE INDEX IF NOT EXISTS idx_articles_summarized_at ON articles (summarized_at DESC)",
  },
  {
    name: "idx_articles_pub_id",
    sql: "CREATE INDEX IF NOT EXISTS idx_articles_pub_id ON articles (published_at DESC, id DESC)",
  },
  {
    name: "idx_events_source_count",
    sql: "CREATE INDEX IF NOT EXISTS idx_events_source_count ON events (source_count DESC, last_seen DESC)",
  },
  {
    name: "idx_sources_enabled",
    sql: "CREATE INDEX IF NOT EXISTS idx_sources_enabled ON sources (enabled)",
  },
  {
    name: "idx_ae_label_published",
    sql: "CREATE INDEX IF NOT EXISTS idx_ae_label_published ON article_entities (published_at DESC, entity)",
  },
];

async function main() {
  const db = getDb();
  for (const idx of INDEXES) {
    await db.execute(idx.sql);
    console.log("ok", idx.name);
  }
  // 回读确认
  const rs = await db.execute(
    "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name",
  );
  console.log("indexes:", rs.rows.map((r) => String(r.name)).join(", "));
}

main().catch((e) => {
  console.error("ERR", e);
  process.exitCode = 1;
});
