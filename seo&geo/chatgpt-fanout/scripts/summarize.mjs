// 汇总 capture.mjs / parse-sse.mjs 的产出，生成多轮意图簇、候选池 vs 引用漏斗、CSV 与离线 HTML 报告
// 用法：node summarize.mjs <fanout目录> [--reparse]
// 产出：question-list.json / question-list.md / sources.csv / report.html
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { classifyCitationKind, normalizeUrl, safeDomain, splitSiteQuery } from "./parse-sse.mjs";

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("-"));
const forceReparse = args.includes("--reparse");

if (!dir) {
  console.error("usage: node summarize.mjs <fanout-dir> [--reparse]");
  process.exit(1);
}

const resultsPath = path.join(dir, "fanout-results.json");
const hasSseFiles = fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith(".sse.txt"));

let needReparse = forceReparse || !fs.existsSync(resultsPath);
if (!needReparse && hasSseFiles) {
  try {
    const pre = JSON.parse(fs.readFileSync(resultsPath, "utf8"));
    if (Array.isArray(pre) && pre.length && !("sources" in pre[0])) {
      needReparse = true;
    }
  } catch {
    needReparse = true;
  }
}

if (needReparse && hasSseFiles) {
  const parserPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "parse-sse.mjs");
  execFileSync(process.execPath, [parserPath, dir], { stdio: "inherit" });
}

const data = JSON.parse(fs.readFileSync(resultsPath, "utf8"));

const STOP = new Set(
  "a an the of for to in on and or vs with my your best top how what is are do does can i you it 2024 2025 2026 2027 guide ideas review reviews official".split(
    " "
  )
);
const toks = (s) => {
  const str = String(s || "").toLowerCase();
  const words = str
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  const out = new Set(words);
  // Support CJK queries via character bigrams so Chinese/Japanese queries can cluster too
  const cjk = str.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const seg of cjk) {
    for (let i = 0; i < seg.length - 1; i++) out.add(seg.slice(i, i + 2));
  }
  return out;
};
const jac = (a, b) => {
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i || 1);
};

const clusters = [];
const siteDomainMap = new Map(); // domain -> { domain, runs:Set, queries:Set, handles:Set }
const urlMap = new Map(); // normalized_url -> aggregated source row
const domainFunnelMap = new Map(); // domain -> funnel stats
const productCards = new Map(); // normalized_url -> { url, domain, runs:Set, handles:Set }
const citedDomRuns = new Map(); // domain -> Set(runKey)
const webActionSummary = { search_calls: 0, result_batches: 0, open_page_calls: 0, find_in_page_calls: 0, image_search_calls: 0 };
const runAnswers = [];

let okRuns = 0;
let zeroSearchRuns = 0;
let invalidRuns = 0;

function ensureDomainFunnel(domain) {
  const d = domain || "unknown";
  if (!domainFunnelMap.has(d)) {
    domainFunnelMap.set(d, {
      domain: d,
      search_urls: new Set(),
      search_runs: new Set(),
      cited_urls: new Set(),
      cited_runs: new Set(),
      total_citations: 0,
      product_card_runs: new Set(),
    });
  }
  return domainFunnelMap.get(d);
}

for (const r of data) {
  const unpersonalizedOk = r.unpersonalized !== false;
  const verifiedOk = r.user_msg_verified !== false;
  const completeOk = r.complete !== false;
  const explicitInvalid = r.status === "invalid" || !unpersonalizedOk || !verifiedOk || !completeOk;

  if (explicitInvalid) {
    invalidRuns++;
    continue;
  }

  const queries = Array.isArray(r.fanout_queries) ? r.fanout_queries : [];
  const ac = r.action_counts || {};
  webActionSummary.search_calls += Number(ac.search || 0);
  webActionSummary.result_batches += Number(ac.search_results || 0);
  webActionSummary.open_page_calls += Number(ac.open_page || 0);
  webActionSummary.find_in_page_calls += Number(ac.find_in_page || 0);
  webActionSummary.image_search_calls += Number(ac.image_search || (r.image_queries || []).length);

  runAnswers.push({
    handle: r.handle || "(default)",
    query: r.query || "",
    run: r.run ?? null,
    status: r.status || (queries.length ? "ok" : "zero_search"),
    model: Array.isArray(r.model) ? r.model.join(",") : String(r.model || ""),
    web_calls: Array.isArray(r.web_calls) ? r.web_calls : [],
    web_calls_count: Array.isArray(r.web_calls) ? r.web_calls.length : 0,
    answer_chars: String(r.answer_markdown || "").length,
    answer_markdown: String(r.answer_markdown || ""),
  });

  if (!queries.length) {
    zeroSearchRuns++;
  } else {
    okRuns++;
  }
  const runKey = `${r.handle || ""}|${r.query || ""}|${r.run ?? ""}`;
  const handle = r.handle || "(default)";

  const details = Array.isArray(r.query_details) && r.query_details.length
    ? r.query_details
    : queries.map(splitSiteQuery);

  for (const qd of details) {
    const rawQ = qd.raw_query || "";
    const cleanQ = qd.clean_query || rawQ;
    if (qd.is_site_query) {
      for (const sd of qd.site_domains || []) {
        const entry = siteDomainMap.get(sd) || { domain: sd, runs: new Set(), queries: new Set(), handles: new Set() };
        entry.runs.add(runKey);
        entry.queries.add(rawQ);
        entry.handles.add(handle);
        siteDomainMap.set(sd, entry);
      }
    }

    const t = toks(cleanQ);
    if (t.size < 2) continue;
    let best = null;
    let bs = 0;
    for (const c of clusters) {
      const j = jac(t, c.tokens);
      if (j > bs) {
        bs = j;
        best = c;
      }
    }
    if (best && bs >= 0.4) {
      best.queries.push(rawQ);
      best.cleanQueries.push(cleanQ);
      best.runs.add(runKey);
      best.handles.add(handle);
      if (qd.is_site_query) {
        best.hasSiteQuery = true;
        for (const sd of qd.site_domains || []) best.siteDomains.add(sd);
      }
      for (const x of t) best.tokens.add(x);
    } else {
      clusters.push({
        tokens: new Set(t),
        queries: [rawQ],
        cleanQueries: [cleanQ],
        runs: new Set([runKey]),
        handles: new Set([handle]),
        hasSiteQuery: Boolean(qd.is_site_query),
        siteDomains: new Set(qd.site_domains || []),
      });
    }
  }

  const runSources = Array.isArray(r.sources) ? r.sources : [];
  if (runSources.length) {
    for (const s of runSources) {
      const norm = s.normalized_url || normalizeUrl(s.url);
      if (!norm) continue;
      const dom = s.domain || safeDomain(s.url);
      const uRow = urlMap.get(norm) || {
        url: s.url,
        normalized_url: norm,
        domain: dom,
        title: s.title || "",
        in_search_runs: new Set(),
        cited_runs: new Set(),
        citation_count: 0,
        citation_kinds: new Set(),
        handles: new Set(),
      };
      if (!uRow.title && s.title) uRow.title = s.title;
      uRow.handles.add(handle);

      const df = ensureDomainFunnel(dom);
      if (s.in_search_sources) {
        uRow.in_search_runs.add(runKey);
        df.search_urls.add(norm);
        df.search_runs.add(runKey);
      }
      if (s.cited) {
        uRow.cited_runs.add(runKey);
        uRow.citation_count += Number(s.citation_count || 1);
        for (const k of s.citation_kinds || ["cite"]) uRow.citation_kinds.add(k);
        df.cited_urls.add(norm);
        df.cited_runs.add(runKey);
        df.total_citations += Number(s.citation_count || 1);
        if (!citedDomRuns.has(dom)) citedDomRuns.set(dom, new Set());
        citedDomRuns.get(dom).add(runKey);
      }
      urlMap.set(norm, uRow);

      const kind = classifyCitationKind(s.url, "");
      if (kind === "product_card" || (s.citation_kinds || []).includes("product_card")) {
        df.product_card_runs.add(runKey);
        const pc = productCards.get(norm) || { url: s.url, domain: dom, title: s.title || "", runs: new Set(), handles: new Set() };
        pc.runs.add(runKey);
        pc.handles.add(handle);
        productCards.set(norm, pc);
      }
    }
  } else {
    // Fallback for legacy fanout-results.json without `sources`
    for (const d of r.cited_domains || []) {
      const df = ensureDomainFunnel(d);
      df.cited_runs.add(runKey);
      if (!citedDomRuns.has(d)) citedDomRuns.set(d, new Set());
      citedDomRuns.get(d).add(runKey);
    }
  }
}

const validRuns = okRuns + zeroSearchRuns;

const list = clusters
  .map((c) => {
    const ex = c.queries[0];
    return {
      example: ex,
      clean_example: c.cleanQueries[0],
      variants: [...new Set(c.queries)],
      runs_seen: c.runs.size,
      handles: [...c.handles],
      tier: c.runs.size >= 2 ? "high" : "low",
      has_site_query: c.hasSiteQuery,
      site_domains: [...c.siteDomains],
      google_search_url: `https://www.google.com/search?q=${encodeURIComponent(ex)}`,
    };
  })
  .sort((a, b) => b.runs_seen - a.runs_seen || b.variants.length - a.variants.length);

const domains = [...citedDomRuns.entries()]
  .map(([d, set]) => ({ domain: d, runs_cited: set.size }))
  .sort((a, b) => b.runs_cited - a.runs_cited || a.domain.localeCompare(b.domain));

const siteQueries = [...siteDomainMap.values()]
  .map((x) => ({
    domain: x.domain,
    runs_seen: x.runs.size,
    queries: [...x.queries],
    handles: [...x.handles],
  }))
  .sort((a, b) => b.runs_seen - a.runs_seen || a.domain.localeCompare(b.domain));

const domainFunnel = [...domainFunnelMap.values()]
  .map((df) => {
    let overlap = 0;
    for (const u of df.cited_urls) {
      if (df.search_urls.has(u)) overlap++;
    }
    return {
      domain: df.domain,
      search_source_urls: df.search_urls.size,
      search_source_runs: df.search_runs.size,
      cited_urls: df.cited_urls.size,
      cited_from_search_urls: overlap,
      cited_runs: df.cited_runs.size,
      total_citations: df.total_citations,
      product_card_runs: df.product_card_runs.size,
      cite_rate: df.search_urls.size ? Number((overlap / df.search_urls.size).toFixed(3)) : null,
    };
  })
  .sort(
    (a, b) =>
      b.cited_runs - a.cited_runs ||
      b.search_source_urls - a.search_source_urls ||
      a.domain.localeCompare(b.domain)
  );

const urlSources = [...urlMap.values()]
  .map((u) => ({
    url: u.url,
    domain: u.domain,
    title: u.title,
    in_search_sources_runs: u.in_search_runs.size,
    cited_runs: u.cited_runs.size,
    citation_count: u.citation_count,
    citation_kinds: [...u.citation_kinds],
    handles: [...u.handles],
  }))
  .sort(
    (a, b) =>
      b.cited_runs - a.cited_runs ||
      b.in_search_sources_runs - a.in_search_sources_runs ||
      a.domain.localeCompare(b.domain)
  );

const productCardList = [...productCards.values()]
  .map((pc) => ({
    url: pc.url,
    domain: pc.domain,
    title: pc.title,
    runs_seen: pc.runs.size,
    handles: [...pc.handles],
  }))
  .sort((a, b) => b.runs_seen - a.runs_seen);

const payload = {
  generated_at: new Date().toISOString(),
  valid_runs: validRuns,
  ok_runs: okRuns,
  zero_search_runs: zeroSearchRuns,
  invalid_runs: invalidRuns,
  web_action_summary: webActionSummary,
  intent_clusters: list,
  cited_domains: domains,
  site_queries: siteQueries,
  domain_funnel: domainFunnel,
  url_sources: urlSources,
  product_cards: productCardList,
  run_answers: runAnswers.map(({ answer_markdown, web_calls, ...rest }) => rest),
};

fs.writeFileSync(path.join(dir, "question-list.json"), JSON.stringify(payload, null, 2) + "\n");

// CSV with UTF-8 BOM and spreadsheet formula-injection protection
function csvCell(v) {
  const s = String(v ?? "");
  const safe = /^[=+\-@]/.test(s.trimStart()) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

const csvHeader = [
  "url",
  "domain",
  "title",
  "in_search_sources_runs",
  "cited_runs",
  "citation_count",
  "citation_kinds",
  "handles",
];
const csvRows = [
  csvHeader.join(","),
  ...urlSources.map((u) =>
    [
      csvCell(u.url),
      csvCell(u.domain),
      csvCell(u.title),
      u.in_search_sources_runs,
      u.cited_runs,
      u.citation_count,
      csvCell(u.citation_kinds.join(";")),
      csvCell(u.handles.join(";")),
    ].join(",")
  ),
];
fs.writeFileSync(path.join(dir, "sources.csv"), "\uFEFF" + csvRows.join("\n") + "\n", "utf8");

// Markdown report
const md = [
  `# Fan-out 问题清单（${dir}）`,
  ``,
  `- 有效轮次 ${validRuns}（触发搜索 ${okRuns}，有效零搜索 ${zeroSearchRuns}），无效轮次 ${invalidRuns}（退出登录/未关个性化/未完成/串题）`,
  `- 按意图簇计数（剥离 \`site:\` 修饰词后 Jaccard ≥ 0.4）；高频 = 簇在 ≥2 个独立轮次出现。簇只是搜索意图，进清单前由人改写成读者问题`,
  ``,
  `| # | 意图簇（示例查询） | 变体数 | 出现轮数 | 级别 | 站内限定 | 覆盖对象 |`,
  `|---|---|---|---|---|---|---|`,
  ...(list.length
    ? list.map(
        (q, i) =>
          `| ${i + 1} | ${q.example.replace(/\|/g, "\\|")} | ${q.variants.length} | ${q.runs_seen} | ${q.tier === "high" ? "高频" : "低频"} | ${q.site_domains.join(", ") || "—"} | ${q.handles.join(", ")} |`
      )
    : [
        okRuns > 0
          ? `| — | 本批次有 ${okRuns} 轮触发网页搜索，但子查询词长过短未形成 ≥2 词意簇（请查看原始 fanout-results.json） | 0 | 0 | — | — | — |`
          : `| — | 本批次有效轮次均未触发网页搜索（0 fan-out） | 0 | 0 | — | — | — |`,
      ]),
  ``,
  `## 站内限定查询（\`site:\` 定向检索）`,
  ``,
  ...(siteQueries.length
    ? [
        `| 目标域 | 出现轮数 | 示例查询 | 覆盖对象 |`,
        `|---|---|---|---|`,
        ...siteQueries.map(
          (sq) => `| ${sq.domain} | ${sq.runs_seen} | ${sq.queries[0].replace(/\|/g, "\\|")} | ${sq.handles.join(", ")} |`
        ),
      ]
    : [`- 本批次未出现 \`site:\` 定向检索。`]),
  ``,
  `## 候选池 vs 最终引用漏斗（域名 TOP 20）`,
  ``,
  ...(domainFunnel.length
    ? [
        `| 域名 | 搜索候选 URL 数 | 候选出现轮数 | 最终引用 URL 数 | 引用出现轮数 | 总引用次数 | 引用率（引用/候选URL） | 商品卡片轮数 |`,
        `|---|---|---|---|---|---|---|---|`,
        ...domainFunnel
          .slice(0, 20)
          .map(
            (df) =>
              `| ${df.domain} | ${df.search_source_urls} | ${df.search_source_runs} | ${df.cited_urls} | ${df.cited_runs} | ${df.total_citations} | ${df.cite_rate !== null ? (df.cite_rate * 100).toFixed(0) + "%" : "—"} | ${df.product_card_runs} |`
          ),
      ]
    : [`- 无搜索候选或引用域名记录。`]),
  ``,
  `## 引用域名（AI 当前引用谁）`,
  ``,
  ...(domains.length
    ? [`| 域名 | 出现轮数 |`, `|---|---|`, ...domains.map((d) => `| ${d.domain} | ${d.runs_cited} |`)]
    : [`- 本批次无正文引用域名（若为有效零搜索，表示回答主要来自模型参数知识）。`]),
  ``,
  `## ChatGPT Shopping 商品卡片记录`,
  ``,
  ...(productCardList.length
    ? [
        `| 域名 | 商品卡片 URL | 出现轮数 | 覆盖对象 |`,
        `|---|---|---|---|`,
        ...productCardList.map(
          (pc) => `| ${pc.domain} | ${pc.url.replace(/\|/g, "\\|")} | ${pc.runs_seen} | ${pc.handles.join(", ")} |`
        ),
      ]
    : [`- 本批次未触发 ChatGPT Shopping 商品卡片。`]),
].join("\n");
fs.writeFileSync(path.join(dir, "question-list.md"), md + "\n", "utf8");

// Self-contained offline HTML report (zero external dependencies)
function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol === "http:" || u.protocol === "https:") return u.toString();
  } catch {
    // ignore
  }
  return "";
}

const maxFunnel = Math.max(...domainFunnel.slice(0, 15).map((d) => Math.max(d.search_source_urls, d.cited_urls)), 1);
const domainBarsHtml =
  domainFunnel
    .slice(0, 15)
    .map((d) => {
      const sPct = ((d.search_source_urls / maxFunnel) * 100).toFixed(1);
      const cPct = ((d.cited_urls / maxFunnel) * 100).toFixed(1);
      return `<div class="bar-row">
        <div class="bar-head"><strong>${esc(d.domain)}</strong><span>候选 URL: ${d.search_source_urls} (${d.search_source_runs} 轮) · 引用 URL: ${d.cited_urls} (${d.cited_runs} 轮)${d.product_card_runs ? ` · 商品卡 ${d.product_card_runs} 轮` : ""}</span></div>
        <div class="track"><div class="fill search" style="width:${sPct}%"></div><div class="fill cited" style="width:${cPct}%"></div></div>
      </div>`;
    })
    .join("") || `<p class="muted">无候选或引用域名数据。</p>`;

const clusterItemsHtml =
  list
    .map((c, i) => {
      const tierTag =
        c.tier === "high"
          ? `<span class="tag high">高频 · ${c.runs_seen} 轮</span>`
          : `<span class="tag">${c.runs_seen} 轮</span>`;
      const siteTags = (c.site_domains || []).map((sd) => `<span class="tag site">site:${esc(sd)}</span>`).join("");
      const gHref = safeHref(c.google_search_url);
      const gLink = gHref
        ? `<a href="${esc(gHref)}" target="_blank" rel="noopener noreferrer">Search Google ↗</a>`
        : "";
      return `<li>
        <div class="q-main"><span class="q-idx">#${i + 1}</span><span>${esc(c.example)}</span></div>
        <div class="q-meta">${tierTag}${siteTags}<span class="muted">变体 ${c.variants.length} · ${esc(c.handles.join(", "))}</span>${gLink}</div>
      </li>`;
    })
    .join("") ||
  `<li><span class="muted">${
    okRuns > 0
      ? `本批次有 ${okRuns} 轮触发网页搜索，但子查询未能聚簇（请展开下方各轮轨迹查看）。`
      : `本批次未触发网页搜索（有效零搜索 ${zeroSearchRuns} 轮）。`
  }</span></li>`;

const sourceRowsHtml = urlSources
  .map((u) => {
    const href = safeHref(u.url);
    const titleHtml = href
      ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(u.title || u.url)}</a>`
      : esc(u.title || u.url);
    const subUrl = u.title ? `<div class="sub-url">${esc(u.url)}</div>` : "";
    const statusAttr = u.cited_runs > 0 ? "cited" : "uncited";
    const isCard = (u.citation_kinds || []).includes("product_card");
    const badge =
      u.cited_runs > 0
        ? `<span class="tag high">已引用 · ${u.cited_runs} 轮 (${u.citation_count} 次)</span>${isCard ? '<span class="tag card">商品卡片</span>' : ""}`
        : `<span class="tag">仅候选未引用</span>`;
    return `<tr data-status="${statusAttr}" data-card="${isCard}">
      <td>${titleHtml}${subUrl}</td>
      <td>${esc(u.domain)}</td>
      <td>${u.in_search_sources_runs} 轮</td>
      <td>${badge}</td>
    </tr>`;
  })
  .join("");

const runAnswersHtml = runAnswers
  .map((ra, idx) => {
    const callsHtml = (ra.web_calls || [])
      .map((wc) => {
        const qs = (wc.queries || []).length ? ` · 词: ${esc(wc.queries.join(" | "))}` : "";
        const cnt = wc.result_count ? ` · 候选条数: ${wc.result_count}` : "";
        const hint = wc.reasoning_title ? ` (${esc(wc.reasoning_title)})` : "";
        return `<li><code>${esc(wc.action_type)}</code>${hint}${qs}${cnt}</li>`;
      })
      .join("");
    return `<details class="run-detail">
      <summary>#${idx + 1} · <strong>${esc(ra.query || "(无标题)")}</strong> <span class="tag">${esc(ra.status)}</span> <span class="muted">run=${esc(ra.run)} · model=${esc(ra.model || "—")} · ${ra.web_calls_count} 次web动作 · ${ra.answer_chars} 字符</span></summary>
      <div class="run-body">
        ${callsHtml ? `<ul class="wc-list">${callsHtml}</ul>` : `<p class="muted">本轮无 web.run 工具调用。</p>`}
        <pre class="answer-pre">${esc(ra.answer_markdown || "(未提取到正文)")}</pre>
      </div>
    </details>`;
  })
  .join("");

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fan-out &amp; 引用漏斗报告 · ${esc(path.basename(dir))}</title>
<style>
:root{--bg:#f6f8fb;--card:#fff;--border:#e2e8f0;--text:#0f172a;--muted:#64748b;--accent:#2563eb;--high:#047857;--high-bg:#ecfdf5;--site:#7c3aed;--site-bg:#f5f3ff;--card-c:#b45309;--card-bg:#fffbeb}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
header{background:linear-gradient(135deg,#fff,#eff6ff);border-bottom:2px solid var(--accent);padding:24px}
.wrap{max-width:1160px;margin:0 auto}h1{margin:6px 0 8px;font-size:24px}h2{margin:0;padding:14px 18px;font-size:15px;border-bottom:1px solid var(--border);background:#fafcff}
.meta{display:flex;gap:10px;flex-wrap:wrap;color:var(--muted);font-size:12px}.meta span{background:#fff;border:1px solid var(--border);padding:3px 9px;border-radius:6px}
main{padding:20px 24px 40px}.card{background:var(--card);border:1px solid var(--border);border-radius:10px;margin-bottom:18px;overflow:hidden}
.body{padding:16px 18px}.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px}
.kpi{border:1px solid var(--border);border-radius:8px;padding:12px;background:#fcfdff}.kpi span{font-size:12px;color:var(--muted);display:block}.kpi strong{font-size:24px;color:var(--text)}
.q-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}.q-list li{border:1px solid var(--border);border-radius:8px;padding:10px 12px}
.q-main{font-weight:600;display:flex;gap:8px}.q-idx{color:var(--muted);font-weight:500}.q-meta{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px;font-size:12px}
.tag{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;border:1px solid var(--border);background:#f8fafc;color:var(--muted)}
.tag.high{color:var(--high);background:var(--high-bg);border-color:#a7f3d0}.tag.site{color:var(--site);background:var(--site-bg);border-color:#ddd6fe}.tag.card{color:var(--card-c);background:var(--card-bg);border-color:#fde68a;margin-left:4px}
.bar-row{margin-bottom:12px}.bar-head{display:flex;justify-content:space-between;gap:12px;font-size:13px;margin-bottom:4px;flex-wrap:wrap}
.track{position:relative;height:12px;background:#f1f5f9;border-radius:6px;overflow:hidden}.fill{position:absolute;top:0;left:0;height:100%}.fill.search{background:#93c5fd}.fill.cited{background:#10b981}
.toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px}.toolbar input,.toolbar select{padding:6px 10px;border:1px solid var(--border);border-radius:6px;font:inherit}
.table-wrap{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--border);vertical-align:top}th{background:#f8fafc;font-weight:600}
.sub-url{font-size:11px;color:var(--muted);word-break:break-all}.muted{color:var(--muted)}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.run-detail{border:1px solid var(--border);border-radius:8px;margin-bottom:10px;padding:8px 12px;background:#fcfdff}.run-detail summary{cursor:pointer;list-style:none}.run-body{margin-top:10px}.wc-list{margin:0 0 10px;padding-left:18px;font-size:12px}.answer-pre{white-space:pre-wrap;word-break:break-word;background:#f8fafc;border:1px solid var(--border);border-radius:6px;padding:12px;font-size:12px;max-height:420px;overflow:auto;margin:0}
</style>
</head>
<body>
<header><div class="wrap">
  <div class="tag">CHATGPT FAN-OUT &amp; CITATION FUNNEL</div>
  <h1>${esc(path.basename(dir))}</h1>
  <div class="meta">
    <span>生成时间：${esc(payload.generated_at)}</span>
    <span>有效轮次：${validRuns}（搜索 ${okRuns} / 零搜索 ${zeroSearchRuns}）</span>
    <span>无效轮次：${invalidRuns}</span>
  </div>
</div></header>
<main class="wrap">
  <section class="card"><h2>汇总概览</h2><div class="body"><div class="kpis">
    <div class="kpi"><span>有效搜索轮 / 零搜索轮</span><strong>${okRuns} / ${zeroSearchRuns}</strong></div>
    <div class="kpi"><span>意图簇（高频 / 总计）</span><strong>${list.filter((q) => q.tier === "high").length} / ${list.length}</strong></div>
    <div class="kpi"><span>搜索候选 URL（去重）</span><strong>${urlSources.filter((u) => u.in_search_sources_runs > 0).length}</strong></div>
    <div class="kpi"><span>最终被引用 URL</span><strong>${urlSources.filter((u) => u.cited_runs > 0).length}</strong></div>
    <div class="kpi"><span>Shopping 商品卡片</span><strong>${productCardList.length}</strong></div>
  </div></div></section>
  <section class="card"><h2>意图簇清单（剥离 site: 后聚簇，Jaccard ≥ 0.4）</h2><div class="body"><ul class="q-list">${clusterItemsHtml}</ul></div></section>
  <section class="card"><h2>域名漏斗（蓝=搜索候选 URL 数 · 绿=最终引用 URL 数）</h2><div class="body">${domainBarsHtml}</div></section>
  <section class="card"><h2>来源 URL 明细（候选池 vs 最终引用）</h2><div class="body">
    <div class="toolbar">
      <input id="q" type="search" placeholder="筛选域名、标题或 URL">
      <select id="f"><option value="all">全部来源</option><option value="cited">仅已引用</option><option value="uncited">仅候选未引用</option><option value="card">仅商品卡片</option></select>
      <span id="cnt" class="muted"></span>
    </div>
    <div class="table-wrap"><table><thead><tr><th>页面 / URL</th><th>域名</th><th>候选出现</th><th>引用状态</th></tr></thead><tbody id="tb">${sourceRowsHtml}</tbody></table></div>
  </div></section>
  <section class="card"><h2>各轮工具调用轨迹与完整回答（点击展开 · 搜索动作 ${webActionSummary.search_calls} / 结果批 ${webActionSummary.result_batches} / 读页 ${webActionSummary.open_page_calls}）</h2><div class="body">${runAnswersHtml || '<p class="muted">暂无回答记录。</p>'}</div></section>
</main>
<script>
(()=>{const q=document.getElementById('q'),f=document.getElementById('f'),rows=[...document.querySelectorAll('#tb tr')],cnt=document.getElementById('cnt');
function run(){const kw=q.value.trim().toLowerCase(),fv=f.value;let n=0;for(const r of rows){const ok=r.textContent.toLowerCase().includes(kw)&&(fv==='all'||(fv==='card'?r.dataset.card==='true':r.dataset.status===fv));r.hidden=!ok;if(ok)n++;}cnt.textContent=n+' / '+rows.length+' 条';}
q.addEventListener('input',run);f.addEventListener('change',run);run();})();
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(dir, "report.html"), html, "utf8");

console.log(
  `intent clusters: ${list.length} (高频 ${list.filter((q) => q.tier === "high").length})，urls: ${urlSources.length} (cited ${urlSources.filter((u) => u.cited_runs > 0).length})，domains: ${domains.length} → ${path.join(dir, "question-list.md")} & report.html`
);
