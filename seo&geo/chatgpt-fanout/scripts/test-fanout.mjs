import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cleanFallbackMarkdown, classifyCitationKind, makeSseFilename, normalizeUrl, parseSseText, splitSiteQuery } from "./parse-sse.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SUMMARIZE = path.join(HERE, "summarize.mjs");
const PARSE_CLI = path.join(HERE, "parse-sse.mjs");

function makeSseLine(obj) {
  return `data: ${JSON.stringify(obj)}\n`;
}

test("splitSiteQuery extracts site: and site. filters cleanly", () => {
  const q1 = splitSiteQuery("site:competitor-a.example pricing items 2026");
  assert.equal(q1.is_site_query, true);
  assert.deepEqual(q1.site_domains, ["competitor-a.example"]);
  assert.equal(q1.clean_query, "pricing items 2026");
  assert.ok(q1.google_search_url.includes("site%3Acompetitor-a.example"));

  const q2 = splitSiteQuery("site.forum.example workflow automation");
  assert.equal(q2.is_site_query, true);
  assert.deepEqual(q2.site_domains, ["forum.example"]);
  assert.equal(q2.clean_query, "workflow automation");
});

test("normalizeUrl strips utm params and trailing slash", () => {
  assert.equal(
    normalizeUrl("https://brand-demo.example/guides/pricing-tiers/?utm_source=chatgpt.com"),
    "https://brand-demo.example/guides/pricing-tiers"
  );
  assert.equal(
    classifyCitationKind(
      "https://competitor-b.example/plans/pro?utm_campaign=openai_catalog&utm_content=product_card&utm_medium=feed&utm_source=chatgpt.com"
    ),
    "product_card"
  );
});

test("parseSseText separates search candidates, opGenui citations, product cards, and falls back on model_slug", () => {
  const sse = [
    makeSseLine({
      v: {
        message: {
          author: { role: "user" },
          content: { content_type: "text", parts: ["best project workflow pricing"] },
          metadata: {},
        },
      },
    }),
    makeSseLine({
      v: {
        message: {
          author: { role: "tool", name: "web.run" },
          metadata: {
            default_model_slug: "gpt-6",
            search_model_queries: {
              type: "search_model_queries",
              queries: [
                "best project workflow pricing 2026",
                "site:brand-demo.example pricing tiers guide",
              ],
            },
            search_result_groups: [
              {
                type: "search_result_group",
                domain: "brand-demo.example",
                entries: [
                  {
                    type: "search_result",
                    url: "https://brand-demo.example/guides/pricing-tiers?utm_source=chatgpt.com",
                    title: "Pricing Tiers Guide",
                    attribution: "brand-demo.example",
                  },
                  {
                    type: "search_result",
                    url: "https://uncited-competitor.example/guide",
                    title: "Uncited Guide",
                    attribution: "uncited-competitor.example",
                  },
                ],
              },
            ],
          },
        },
      },
    }),
    makeSseLine({
      o: "patch",
      v: [
        {
          o: "add",
          p: "/message/metadata/model_dil_v2/appData/opGenui/componentResults/cite1",
          v: {
            status: "resolved",
            state: {
              items: [
                {
                  url: "https://brand-demo.example/guides/pricing-tiers?utm_source=chatgpt.com",
                  source_label: "BrandDemo",
                },
              ],
            },
          },
        },
        {
          o: "replace",
          p: "/message/metadata/safe_urls/0",
          v: "https://competitor-b.example/plans/p1?utm_content=product_card&utm_medium=feed&utm_source=chatgpt.com",
        },
        {
          o: "replace",
          p: "/message/metadata/model_dil_v2/fallbackMarkdown",
          v: "# Pricing &amp; Plans\n\n\ue200cite\ue202turn0search0\ue201Check \ue200url\ue202BrandDemo\ue202https://brand-demo.example/?utm_source=chatgpt.com\ue201.",
        },
      ],
    }),
    "data: [DONE]\n",
  ].join("");

  const res = parseSseText(sse, { handle: "pricing-guide", query: "best project workflow pricing", run: 1 });
  assert.equal(res.status, "ok");
  assert.deepEqual(res.model, ["gpt-6"]);
  assert.equal(res.user_msg_verified, true);
  assert.equal(res.fanout_queries.length, 2);
  assert.equal(res.search_sources.length, 2);
  assert.equal(res.cited_sources.length, 2);
  assert.equal(res.product_card_urls.length, 1);
  assert.equal(res.action_counts.search, 1);
  assert.equal(res.web_calls.length, 1);
  assert.equal(res.web_calls[0].action_type, "search");
  assert.equal(res.answer_markdown, "# Pricing & Plans\n\nCheck [BrandDemo](https://brand-demo.example/?utm_source=chatgpt.com).");

  const cleaned = cleanFallbackMarkdown("Hello \ue200image_group\ue202{\"q\":1}\ue201 world &lt;b&gt;");
  assert.equal(cleaned, "Hello  world <b>");

  const uncited = res.sources.find((s) => s.domain === "uncited-competitor.example");
  assert.equal(uncited.in_search_sources, true);
  assert.equal(uncited.cited, false);

  const citedOwn = res.sources.find((s) => s.domain === "brand-demo.example");
  assert.equal(citedOwn.in_search_sources, true);
  assert.equal(citedOwn.cited, true);
  assert.equal(citedOwn.citation_count, 1);
});

test("parseSseText classifies valid zero-search runs with AsyncImage as zero_search and keeps image domains out of cited", () => {
  const sse = [
    makeSseLine({
      v: {
        message: {
          author: { role: "user" },
          content: { parts: ["workflow architecture overview"] },
          metadata: { default_model_slug: "gpt-6" },
        },
      },
    }),
    makeSseLine({
      v: [
        {
          p: "/message/metadata/model_dil_v2/appData/opGenui/componentResults/img1",
          o: "add",
          v: {
            status: "resolved",
            state: {
              frame_aspect_ratio: "3:4",
              images: [{ url: "https://competitor-c.example/", content_url: "https://cdn.example/x.png" }],
            },
          },
        },
        {
          p: "/message/metadata/content_references",
          o: "append",
          v: [
            {
              type: "hidden",
              safe_urls: ["https://competitor-c.example/", "https://cdn.example/x.png"],
              image_search_query: "workflow architecture diagram",
            },
          ],
        },
      ],
    }),
    "data: [DONE]\n",
  ].join("");

  const res = parseSseText(sse, { handle: "arch-guide", query: "workflow architecture overview", run: 1, unpersonalized: true });
  assert.equal(res.status, "zero_search");
  assert.equal(res.error, "");
  assert.equal(res.cited_sources.length, 0);
  assert.deepEqual(res.cited_domains, []);
  assert.deepEqual(res.image_queries, ["workflow architecture diagram"]);
});

test("summarize.mjs produces funnel JSON, CSV with formula protection, and escaped offline HTML report", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fanout-unit-"));
  try {
    const mkSse = (q1, q2, title) =>
      [
        makeSseLine({
          v: { message: { author: { role: "user" }, content: { parts: ["pricing tiers guide"] } } },
        }),
        makeSseLine({
          v: {
            message: {
              author: { role: "tool", name: "web.run" },
              metadata: {
                resolved_model_slug: "gpt-6",
                search_model_queries: { type: "search_model_queries", queries: [q1, q2] },
                search_result_groups: [
                  {
                    type: "search_result_group",
                    domain: "brand-demo.example",
                    entries: [{ url: "https://brand-demo.example/guides/pricing", title, attribution: "brand-demo.example" }],
                  },
                ],
              },
            },
          },
        }),
        makeSseLine({
          v: [
            {
              o: "add",
              p: "/message/metadata/model_dil_v2/appData/opGenui/componentResults/c1",
              v: { status: "resolved", state: { items: [{ url: "https://brand-demo.example/guides/pricing?utm_source=chatgpt.com" }] } },
            },
            {
              o: "replace",
              p: "/message/metadata/model_dil_v2/fallbackMarkdown",
              v: "Answer body for " + title,
            },
          ],
        }),
        "data: [DONE]\n",
      ].join("");

    // Also include a pre-send failed record without SSE file to verify --reparse preserves it
    fs.writeFileSync(
      path.join(tmpDir, "fanout-results.json"),
      JSON.stringify([{ handle: "pricing-guide", query: "pricing tiers guide", run: 3, status: "invalid", error: "unpersonalized-not-confirmed" }], null, 2)
    );
    fs.writeFileSync(path.join(tmpDir, "pricing-guide-r1.sse.txt"), mkSse("site:brand-demo.example pricing tiers guide", "saas pricing comparison matrix", "=CMD() <script>alert(1)</script>"));
    fs.writeFileSync(path.join(tmpDir, "pricing-guide-r2.sse.txt"), mkSse("pricing tiers annual guide", "saas pricing comparison matrix 2026", "=CMD() <script>alert(1)</script>"));

    execFileSync(process.execPath, [PARSE_CLI, tmpDir], { stdio: "pipe" });
    execFileSync(process.execPath, [SUMMARIZE, tmpDir], { stdio: "pipe" });

    const qJson = JSON.parse(fs.readFileSync(path.join(tmpDir, "question-list.json"), "utf8"));
    assert.equal(qJson.ok_runs, 2);
    assert.equal(qJson.invalid_runs, 1, "reparse must preserve pre-send failed records without SSE");
    assert.equal(qJson.site_queries.length, 1);
    assert.equal(qJson.domain_funnel[0].domain, "brand-demo.example");
    assert.equal(qJson.domain_funnel[0].cite_rate, 1);
    assert.equal(qJson.web_action_summary.search_calls, 2);
    assert.equal(qJson.run_answers.length, 2);

    const csv = fs.readFileSync(path.join(tmpDir, "sources.csv"), "utf8");
    assert.ok(csv.includes('"\'=CMD()'), "formula-starting title must be prefixed with single quote");

    const html = fs.readFileSync(path.join(tmpDir, "report.html"), "utf8");
    assert.ok(!html.includes("<script>alert(1)</script>"), "untrusted title must be HTML escaped");
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html.includes("各轮工具调用轨迹与完整回答"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("makeSseFilename avoids collisions for non-ASCII queries and duplicate queries across handles", () => {
  const a = makeSseFilename("page-a", "团队协作软件怎么选", 1);
  const b = makeSseFilename("page-a", "团队协作软件价格", 1);
  const c = makeSseFilename("page-b", "best workflow tool", 1);
  const d = makeSseFilename("page-c", "best workflow tool", 1);
  assert.notEqual(a, b);
  assert.notEqual(c, d);
});

test("parseSseText marks incomplete stream and mismatched user query as invalid", () => {
  const incompleteSse = makeSseLine({
    v: { message: { author: { role: "user" }, content: { parts: ["real query"] } } },
  });
  const res1 = parseSseText(incompleteSse, { handle: "h", query: "real query", run: 1 });
  assert.equal(res1.status, "invalid");
  assert.equal(res1.complete, false);

  const pollutedSse =
    makeSseLine({
      v: { message: { author: { role: "user" }, content: { parts: ["leftover text real query"] } } },
    }) + "data: [DONE]\n";
  const res2 = parseSseText(pollutedSse, { handle: "h", query: "real query", run: 1 });
  assert.equal(res2.user_msg_verified, false);
  assert.equal(res2.status, "invalid");
});
