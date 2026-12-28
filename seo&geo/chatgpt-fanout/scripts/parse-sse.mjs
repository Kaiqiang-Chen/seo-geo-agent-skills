// ChatGPT SSE 流离线/在线统一解析器（纯 Node ESM，零外部依赖）
// 用法（CLI 离线重解析）：
//   node parse-sse.mjs <sse文件或fanout目录> [--out <fanout-results.json>]
// 也可作为模块 import { parseSseText, normalizeUrl, splitSiteQuery, makeSseFilename } from "./parse-sse.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE_RE = /(?<!\S)site([:.])(\S+)/gi;

export function makeSseFilename(handle, query, run) {
  const hSlug = String(handle || "job").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "job";
  const qSlug = String(query || "q").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "q";
  const hash = crypto.createHash("sha1").update(`${handle || ""}|${query || ""}`).digest("hex").slice(0, 8);
  return `${hSlug}-${qSlug}-${hash}-r${run}.sse.txt`;
}
const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
]);

export function safeDomain(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function normalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const u = new URL(rawUrl);
    for (const k of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(k.toLowerCase()) || k.toLowerCase().startsWith("utm_")) {
        u.searchParams.delete(k);
      }
    }
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
      u.pathname = u.pathname.slice(0, -1);
    }
    return u.toString();
  } catch {
    return rawUrl.trim();
  }
}

export function splitSiteQuery(rawQuery) {
  const query = String(rawQuery || "").trim();
  const siteDomains = [];
  const siteFilters = [];
  let match;
  SITE_RE.lastIndex = 0;
  while ((match = SITE_RE.exec(query)) !== null) {
    const kind = match[1] === ":" ? "site_filter" : "domain_mention";
    const target = match[2].replace(/[),.;]+$/, "");
    siteDomains.push(target.toLowerCase());
    siteFilters.push({ kind, domain: target.toLowerCase(), token: match[0] });
  }
  const cleanQuery = query.replace(SITE_RE, " ").replace(/\s+/g, " ").trim();
  return {
    raw_query: query,
    clean_query: cleanQuery || query,
    is_site_query: siteDomains.length > 0,
    site_domains: [...new Set(siteDomains)],
    site_filters: siteFilters,
    google_search_url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
  };
}

export function classifyCitationKind(rawUrl, fallbackKind = "cite") {
  if (!rawUrl || typeof rawUrl !== "string") return fallbackKind;
  try {
    const u = new URL(rawUrl);
    const content = (u.searchParams.get("utm_content") || "").toLowerCase();
    const medium = (u.searchParams.get("utm_medium") || "").toLowerCase();
    const campaign = (u.searchParams.get("utm_campaign") || "").toLowerCase();
    if (content === "product_card" || medium === "feed" || campaign === "openai_catalog") {
      return "product_card";
    }
  } catch {
    // ignore invalid URL
  }
  return fallbackKind;
}

function isImageAssetUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return true;
  if (rawUrl.includes("images.openai.com/")) return true;
  try {
    const p = new URL(rawUrl).pathname.toLowerCase();
    return /\.(png|jpe?g|webp|gif|svg|ico)$/.test(p);
  } catch {
    return false;
  }
}

function hasChatgptUtm(rawUrl) {
  try {
    return new URL(rawUrl).searchParams.get("utm_source") === "chatgpt.com";
  } catch {
    return typeof rawUrl === "string" && rawUrl.includes("utm_source=chatgpt.com");
  }
}

export function cleanFallbackMarkdown(raw) {
  let s = String(raw || "");
  if (!s) return "";
  // Convert ChatGPT private-use url markers: \ue200url\ue202Label\ue202https://...\ue201 -> [Label](https://...)
  s = s.replace(/\ue200url\ue202([^\ue201\ue202]+)\ue202([^\ue201\ue202]+)\ue201/g, "[$1]($2)");
  // Strip private-use component tokens such as image_group / cite / entity / products / navlist
  s = s.replace(/\ue200[^\ue201]*\ue201/g, "");
  s = s.replace(/[\ue200-\ue202]/g, "");
  // Unescape common escaped markdown/HTML entities from DIL fallbackMarkdown
  s = s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\\([\\$.*#():\[\]])/g, "$1");
  return s.replace(/\n{3,}/g, "\n\n").trim();
}

export function parseSseText(sseText, meta = {}) {
  const text = String(sseText || "");
  const lines = text.split(/\r?\n/);

  const resolvedModels = new Set();
  const fallbackModels = new Set();
  const fanoutQueries = [];
  const fanoutQuerySet = new Set();
  const imageQueries = [];
  const imageQuerySet = new Set();
  const userMessages = [];

  // search_sources: keyed by normalized_url
  const searchSourceMap = new Map();
  // componentResults snapshot (latest resolved value per component id)
  const componentResults = new Map();
  // fallback legacy citations / safe_urls
  const legacyCitations = [];
  const chatgptUtmUrls = new Set();
  const reasoningActions = new Set();
  const webCallMap = new Map(); // id -> { id, role, action_type, queries, result_count, urls, reasoning_title }
  let currentMsgId = "";
  let currentMsgIsWebRun = false;
  let synthWebIdx = 0;
  let fallbackMd = "";
  let partsText = "";

  const ensureWebCall = (id, role = "", reasoningTitle = "") => {
    const key = id || `web-${++synthWebIdx}`;
    if (!webCallMap.has(key)) {
      webCallMap.set(key, {
        id: key,
        role: role || "tool",
        action_type: "web_run_trigger",
        queries: [],
        result_count: 0,
        urls: [],
        reasoning_title: reasoningTitle || "",
      });
    } else if (reasoningTitle && !webCallMap.get(key).reasoning_title) {
      webCallMap.get(key).reasoning_title = reasoningTitle;
    }
    return webCallMap.get(key);
  };

  const applyWebActionFromObj = (callObj, obj) => {
    if (!obj || typeof obj !== "object") return;
    if (typeof obj.reasoning_title === "string" && obj.reasoning_title.trim() && !callObj.reasoning_title) {
      callObj.reasoning_title = obj.reasoning_title.trim();
    }
    if (obj.search_model_queries && Array.isArray(obj.search_model_queries.queries)) {
      callObj.action_type = "search";
      for (const q of obj.search_model_queries.queries) {
        if (typeof q === "string" && q.trim() && !callObj.queries.includes(q.trim())) {
          callObj.queries.push(q.trim());
        }
      }
    }
    if (Array.isArray(obj.search_result_groups) && obj.search_result_groups.length) {
      if (callObj.action_type === "web_run_trigger") callObj.action_type = "search_results";
      for (const g of obj.search_result_groups) {
        callObj.result_count += Array.isArray(g?.entries) ? g.entries.length : 0;
      }
    }
    const openTarget = obj.open_url || (obj.action?.type === "open_page" ? obj.action.url : "");
    if (typeof openTarget === "string" && openTarget) {
      callObj.action_type = "open_page";
      if (!callObj.urls.includes(openTarget)) callObj.urls.push(openTarget);
    }
    if (obj.action?.type === "find_in_page") {
      callObj.action_type = "find_in_page";
    }
  };

  const addSearchSource = (entry) => {
    if (!entry || typeof entry !== "object") return;
    const rawUrl = entry.url;
    if (!rawUrl || typeof rawUrl !== "string" || isImageAssetUrl(rawUrl)) return;
    const norm = normalizeUrl(rawUrl);
    const prev = searchSourceMap.get(norm);
    const domain = (entry.attribution || safeDomain(rawUrl)).replace(/^www\./, "").toLowerCase();
    const item = {
      url: rawUrl,
      normalized_url: norm,
      domain: safeDomain(rawUrl) || domain,
      title: entry.title || prev?.title || "",
      snippet: entry.snippet || prev?.snippet || "",
      attribution: entry.attribution || prev?.attribution || "",
      result_type: entry.result_type || prev?.result_type || "web",
      pub_date: entry.pub_date ?? prev?.pub_date ?? null,
    };
    searchSourceMap.set(norm, item);
  };

  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const it of node) walk(it);
      return;
    }

    if (typeof node.resolved_model_slug === "string" && node.resolved_model_slug) {
      resolvedModels.add(node.resolved_model_slug);
    }
    if (typeof node.model_slug === "string" && node.model_slug) {
      fallbackModels.add(node.model_slug);
    }
    if (typeof node.default_model_slug === "string" && node.default_model_slug) {
      fallbackModels.add(node.default_model_slug);
    }

    // User message & web.run message envelope
    if (node.message && typeof node.message === "object") {
      const m = node.message;
      const role = m.author?.role || "";
      const name = m.author?.name || "";
      const rec = m.recipient || "";
      currentMsgIsWebRun = name === "web.run" || rec === "web.run";
      currentMsgId = m.id || (currentMsgIsWebRun ? `web-${++synthWebIdx}` : "");

      if (role === "user" && Array.isArray(m.content?.parts)) {
        for (const pt of m.content.parts) {
          if (typeof pt === "string" && pt.trim()) userMessages.push(pt.trim());
        }
      }
      if (role === "assistant" && name !== "web.run" && rec !== "web.run") {
        if (typeof m.metadata?.model_dil_v2?.fallbackMarkdown === "string" && m.metadata.model_dil_v2.fallbackMarkdown) {
          fallbackMd = m.metadata.model_dil_v2.fallbackMarkdown;
        }
        if (Array.isArray(m.content?.parts) && typeof m.content.parts[0] === "string" && m.content.parts[0]) {
          partsText = m.content.parts[0];
        }
      }
      if (currentMsgIsWebRun) {
        const wc = ensureWebCall(currentMsgId, role, m.metadata?.reasoning_title || "");
        applyWebActionFromObj(wc, m.metadata);
      }
    }

    // Answer text patches (fallbackMarkdown + content/parts/0)
    if (node.p === "/message/metadata/model_dil_v2/fallbackMarkdown" && typeof node.v === "string") {
      if (node.o === "replace") fallbackMd = node.v;
      else if (node.o === "append") fallbackMd += node.v;
    }
    if (node.p === "/message/content/parts/0" && typeof node.v === "string") {
      if (node.o === "replace") partsText = node.v;
      else if (node.o === "append") partsText += node.v;
    }

    // Track web.run action patches on the active web.run message (or standalone search_model_queries/search_result_groups)
    if (node.p && typeof node.p === "string" && node.p.startsWith("/message/metadata") && currentMsgIsWebRun) {
      const wc = ensureWebCall(currentMsgId);
      if (node.p === "/message/metadata/search_model_queries") applyWebActionFromObj(wc, { search_model_queries: node.v });
      else if (node.p === "/message/metadata/search_result_groups") applyWebActionFromObj(wc, { search_result_groups: node.v });
      else if (node.p === "/message/metadata" && node.v && typeof node.v === "object") applyWebActionFromObj(wc, node.v);
    }

    // Fan-out search queries
    if (node.type === "search_model_queries" && Array.isArray(node.queries)) {
      if (!currentMsgIsWebRun) {
        const wc = ensureWebCall(currentMsgId && webCallMap.has(currentMsgId) ? currentMsgId : "");
        applyWebActionFromObj(wc, { search_model_queries: node });
      }
      for (const q of node.queries) {
        if (typeof q === "string" && q.trim() && !fanoutQuerySet.has(q.trim())) {
          fanoutQuerySet.add(q.trim());
          fanoutQueries.push(q.trim());
        }
      }
    }

    // Image search queries (explicitly kept separate from text fan-out)
    if (typeof node.image_search_query === "string" && node.image_search_query.trim()) {
      const iq = node.image_search_query.trim();
      if (!imageQuerySet.has(iq)) {
        imageQuerySet.add(iq);
        imageQueries.push(iq);
      }
    }

    // Candidate search_result_groups
    if (node.type === "search_result_group" && Array.isArray(node.entries)) {
      for (const entry of node.entries) addSearchSource(entry);
    }

    // Reasoning action hints (open_page / searching site / etc.)
    if (typeof node.reasoning_title === "string" && node.reasoning_title.trim()) {
      reasoningActions.add(node.reasoning_title.trim());
    }

    // JSON Patch ops for opGenui/componentResults
    if (typeof node.p === "string") {
      const m = node.p.match(/opGenui\/componentResults\/([^/]+)(?:\/(.*))?$/);
      if (m) {
        const cid = m[1];
        const subpath = m[2] || "";
        if (!subpath && node.v && typeof node.v === "object" && !Array.isArray(node.v)) {
          componentResults.set(cid, node.v);
        } else if (subpath && node.v && typeof node.v === "object" && !Array.isArray(node.v)) {
          const cur = componentResults.get(cid) || {};
          if (subpath === "state") cur.state = { ...(cur.state || {}), ...node.v };
          componentResults.set(cid, cur);
        }
      } else if (node.p.endsWith("opGenui/componentResults") && node.v && typeof node.v === "object" && !Array.isArray(node.v)) {
        for (const [cid, val] of Object.entries(node.v)) {
          if (val && typeof val === "object" && !Array.isArray(val)) {
            componentResults.set(cid, val);
          }
        }
      }
    }

    // Full opGenui envelope
    if (node.opGenui && typeof node.opGenui === "object" && node.opGenui.componentResults && typeof node.opGenui.componentResults === "object") {
      for (const [cid, val] of Object.entries(node.opGenui.componentResults)) {
        if (val && typeof val === "object" && !Array.isArray(val)) {
          componentResults.set(cid, val);
        }
      }
    }

    // Legacy citations array
    if (Array.isArray(node.citations)) {
      for (const c of node.citations) {
        if (c && typeof c === "object" && typeof c.url === "string") {
          legacyCitations.push(c);
        }
      }
    }

    // Track explicit utm_source=chatgpt.com URLs (excludes AsyncImage sources which lack utm_source)
    if (typeof node.full_url === "string" && hasChatgptUtm(node.full_url) && !isImageAssetUrl(node.full_url)) {
      chatgptUtmUrls.add(node.full_url);
    }
    if (Array.isArray(node.safe_urls)) {
      for (const su of node.safe_urls) {
        const u = typeof su === "string" ? su : su?.url;
        if (typeof u === "string" && hasChatgptUtm(u) && !isImageAssetUrl(u)) {
          chatgptUtmUrls.add(u);
        }
      }
    }
    if (typeof node.p === "string" && /safe_urls(\/\d+)?$/.test(node.p)) {
      const vals = Array.isArray(node.v) ? node.v : [node.v];
      for (const su of vals) {
        const u = typeof su === "string" ? su : su?.url;
        if (typeof u === "string" && hasChatgptUtm(u) && !isImageAssetUrl(u)) {
          chatgptUtmUrls.add(u);
        }
      }
    }

    for (const v of Object.values(node)) {
      if (v && typeof v === "object") walk(v);
    }
  };

  for (const line of lines) {
    if (!line.startsWith("data: ")) continue;
    const payload = line.slice(6).trim();
    if (!payload || payload === "[DONE]" || !payload.startsWith("{")) continue;
    try {
      const obj = JSON.parse(payload);
      walk(obj);
    } catch {
      // Truncated / partial JSON line; skip safely
    }
  }

  // Fallback regex extraction when SSE was truncated mid-JSON
  if (!fanoutQueries.length) {
    for (const m of text.matchAll(/"search_model_queries","queries":(\[[^\]]*\])/g)) {
      try {
        for (const q of JSON.parse(m[1])) {
          if (typeof q === "string" && q.trim() && !fanoutQuerySet.has(q.trim())) {
            fanoutQuerySet.add(q.trim());
            fanoutQueries.push(q.trim());
          }
        }
      } catch {
        // ignore
      }
    }
  }

  // Aggregate cited_sources from opGenui componentResults (<Cite> & <Link>), legacy citations, and product_card / utm URLs
  const citedMap = new Map(); // normalized_url -> info
  const addCited = (rawUrl, title = "", kind = "cite", increment = 1) => {
    if (!rawUrl || typeof rawUrl !== "string" || isImageAssetUrl(rawUrl)) return;
    const actualKind = classifyCitationKind(rawUrl, kind);
    const norm = normalizeUrl(rawUrl);
    const prev = citedMap.get(norm);
    const domain = safeDomain(rawUrl);
    if (prev) {
      prev.citation_count += increment;
      if (!prev.title && title) prev.title = title;
      if (!prev.citation_kinds.includes(actualKind)) prev.citation_kinds.push(actualKind);
    } else {
      citedMap.set(norm, {
        url: rawUrl,
        normalized_url: norm,
        domain,
        title: title || searchSourceMap.get(norm)?.title || "",
        citation_count: increment,
        citation_kinds: [actualKind],
      });
    }
  };

  for (const comp of componentResults.values()) {
    const st = comp?.state;
    if (!st || typeof st !== "object") continue;
    // Ignore image_v2 / AsyncImage component states
    if (Array.isArray(st.images) || st.frame_aspect_ratio) continue;
    if (Array.isArray(st.items)) {
      for (const it of st.items) {
        if (it && typeof it.url === "string") {
          addCited(it.url, it.source_label || it.title || "", "cite", 1);
        }
      }
    } else if (typeof st.url === "string") {
      addCited(st.url, st.title || st.source_label || "", "link", 1);
    }
  }

  // Legacy citations (if opGenui did not record that URL)
  for (const c of legacyCitations) {
    const norm = normalizeUrl(c.url);
    if (!citedMap.has(norm)) {
      addCited(c.url, c.title || "", "cite", 1);
    }
  }

  // Product cards & remaining explicit utm_source=chatgpt.com URLs (e.g. inline <Link url={turn...product...}/>)
  const productCardUrls = [];
  for (const rawUrl of chatgptUtmUrls) {
    const kind = classifyCitationKind(rawUrl, "cite");
    if (kind === "product_card") productCardUrls.push(rawUrl);
    const norm = normalizeUrl(rawUrl);
    if (!citedMap.has(norm)) {
      addCited(rawUrl, "", kind, 1);
    } else if (kind === "product_card" && !citedMap.get(norm).citation_kinds.includes("product_card")) {
      citedMap.get(norm).citation_kinds.push("product_card");
    }
  }

  // Combine search_sources and cited_sources into unified funnel `sources`
  const sourcesMap = new Map();
  for (const [norm, ss] of searchSourceMap.entries()) {
    sourcesMap.set(norm, {
      url: ss.url,
      normalized_url: norm,
      domain: ss.domain,
      title: ss.title,
      in_search_sources: true,
      cited: false,
      citation_count: 0,
      citation_kinds: [],
    });
  }
  for (const [norm, cs] of citedMap.entries()) {
    const existing = sourcesMap.get(norm);
    if (existing) {
      existing.cited = true;
      existing.citation_count = cs.citation_count;
      existing.citation_kinds = cs.citation_kinds;
      if (!existing.title && cs.title) existing.title = cs.title;
    } else {
      sourcesMap.set(norm, {
        url: cs.url,
        normalized_url: norm,
        domain: cs.domain,
        title: cs.title,
        in_search_sources: false,
        cited: true,
        citation_count: cs.citation_count,
        citation_kinds: cs.citation_kinds,
      });
    }
  }

  const sources = [...sourcesMap.values()];
  const searchSources = [...searchSourceMap.values()];
  const citedSources = [...citedMap.values()];

  const model = resolvedModels.size ? [...resolvedModels] : [...fallbackModels];
  const userMessage = userMessages[0] || "";
  const query = meta.query || userMessage || "";
  const normQ = (s) => String(s || "").trim().replace(/\s+/g, " ");
  const userMsgVerified = query
    ? userMessages.some((um) => normQ(um) === normQ(query))
    : userMessages.length > 0;

  const queryDetails = fanoutQueries.map(splitSiteQuery);
  const searchSourceDomains = [...new Set(searchSources.map((s) => s.domain).filter(Boolean))];
  const citedDomains = [...new Set(citedSources.map((s) => s.domain).filter(Boolean))];

  const inferredComplete =
    meta.complete !== undefined
      ? Boolean(meta.complete)
      : text.includes("[DONE]") || text.includes("message_stream_complete") || text.includes('"is_complete":true');

  const isInvalid =
    meta.unpersonalized === false ||
    !inferredComplete ||
    userMsgVerified === false ||
    Boolean(meta.fatal_error);

  const status = isInvalid
    ? "invalid"
    : fanoutQueries.length > 0
      ? "ok"
      : "zero_search";

  const webCalls = [...webCallMap.values()];
  const actionCounts = {};
  for (const wc of webCalls) {
    actionCounts[wc.action_type] = (actionCounts[wc.action_type] || 0) + 1;
  }
  if (imageQueries.length) {
    actionCounts.image_search = imageQueries.length;
  }
  const unexposedWebActions = [];
  if (fanoutQueries.length > 0 && !actionCounts.open_page) {
    unexposedWebActions.push("open_page/find_in_page not exposed in web UI SSE stream");
  }
  const rawAnswer = fallbackMd || partsText;
  const answerMarkdown = cleanFallbackMarkdown(rawAnswer);

  return {
    handle: meta.handle || "",
    query,
    run: meta.run ?? null,
    sse_file: meta.sse_file || "",
    unpersonalized: meta.unpersonalized ?? true,
    complete: inferredComplete,
    url: meta.url || "",
    status,
    model,
    user_message: userMessage,
    user_msg_verified: userMsgVerified,
    fanout_queries: fanoutQueries,
    query_details: queryDetails,
    image_queries: imageQueries,
    web_calls: webCalls,
    action_counts: actionCounts,
    unexposed_web_actions: unexposedWebActions,
    search_source_domains: searchSourceDomains,
    cited_domains: citedDomains,
    search_sources: searchSources,
    cited_sources: citedSources,
    product_card_urls: [...new Set(productCardUrls)],
    sources,
    answer_markdown: answerMarkdown,
    reasoning_actions: [...reasoningActions],
    error: isInvalid ? (meta.error || "invalid-run") : "",
  };
}

function inferMetaFromFilename(filename) {
  const base = path.basename(filename, ".sse.txt");
  const m = base.match(/^(.*)-r(\d+)$/);
  return {
    slug: m ? m[1] : base,
    run: m ? Number(m[2]) : 1,
  };
}

function runCli() {
  const target = process.argv[2];
  if (!target) {
    console.error("usage: node parse-sse.mjs <sse-file-or-dir> [--out <json-path>]");
    process.exit(1);
  }
  const outIdx = process.argv.indexOf("--out");
  const explicitOut = outIdx >= 0 ? process.argv[outIdx + 1] : null;
  const stat = fs.statSync(target);

  if (stat.isFile()) {
    const raw = fs.readFileSync(target, "utf8");
    const info = inferMetaFromFilename(target);
    const parsed = parseSseText(raw, { run: info.run });
    if (explicitOut) {
      fs.writeFileSync(explicitOut, JSON.stringify(parsed, null, 2) + "\n");
    } else {
      console.log(JSON.stringify(parsed, null, 2));
    }
    return;
  }

  const dir = target;
  const existingPath = path.join(dir, "fanout-results.json");
  const existingByFile = new Map();
  const existingBySlugRun = new Map();
  const oldRecords = [];
  if (fs.existsSync(existingPath)) {
    try {
      const old = JSON.parse(fs.readFileSync(existingPath, "utf8"));
      if (Array.isArray(old)) {
        for (const r of old) {
          oldRecords.push(r);
          if (r.sse_file) existingByFile.set(path.basename(r.sse_file), r);
          const slug = String(r.query || "").replace(/\W+/g, "-").replace(/^-|-$/g, "");
          existingBySlugRun.set(`${slug}|${r.run}`, r);
        }
      }
    } catch {
      // ignore malformed old results
    }
  }

  const sseFiles = fs.readdirSync(dir).filter((f) => f.endsWith(".sse.txt")).sort();
  if (!sseFiles.length) {
    console.error(`no *.sse.txt files found in ${dir}`);
    process.exit(1);
  }

  const results = [];
  const matchedOld = new Set();
  for (const file of sseFiles) {
    const info = inferMetaFromFilename(file);
    const old = existingByFile.get(file) || existingBySlugRun.get(`${info.slug}|${info.run}`) || null;
    if (old) matchedOld.add(old);
    const sseText = fs.readFileSync(path.join(dir, file), "utf8");
    const rec = parseSseText(sseText, {
      handle: old?.handle || path.basename(dir),
      query: old?.query || "",
      run: old?.run ?? info.run,
      sse_file: file,
      unpersonalized: old ? old.unpersonalized : true,
      complete: old?.complete,
      url: old?.url || "",
      fatal_error: old?.error && !String(old.error).includes("empty-fanout") ? old.error : "",
    });
    results.push(rec);
  }
  // Preserve prior records that have no SSE file on disk (e.g. pre-send invalid/failed runs or archived runs)
  for (const old of oldRecords) {
    if (!matchedOld.has(old)) results.push(old);
  }

  const outPath = explicitOut || existingPath;
  const tmpOut = `${outPath}.tmp`;
  fs.writeFileSync(tmpOut, JSON.stringify(results, null, 2) + "\n");
  fs.renameSync(tmpOut, outPath);
  const ok = results.filter((r) => r.status === "ok").length;
  const zs = results.filter((r) => r.status === "zero_search").length;
  const inv = results.filter((r) => r.status === "invalid").length;
  console.log(`reparsed ${results.length} runs (ok=${ok}, zero_search=${zs}, invalid=${inv}) → ${outPath}`);
}

const isMain =
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  runCli();
}
