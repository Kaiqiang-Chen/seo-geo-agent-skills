---
name: chatgpt-fanout
description: >-
  采集 ChatGPT 真实搜索查询（query fan-out）与搜索候选/引用漏斗用于 FAQ 与 GEO 选题。用户说「采 fan-out / 看 AI 怎么拆这个问题 / FAQ 用真实搜索查询」时使用。
  Capture real ChatGPT web search query fan-out, candidate-vs-citation funnels, and offline HTML/CSV reports from Temporary Chat SSE streams for GEO & FAQ research (read-only, never publishes).
---

# ChatGPT 真实搜索查询与引用漏斗采集

ChatGPT 网页不再展示它实际发出的搜索词。可靠来源只有回答数据流里 `tool:web.run` 消息的 `metadata.search_model_queries.queries`；候选搜索池在 `search_result_groups`；正文实际引用与 Shopping 卡片在 `opGenui/componentResults` 与带 `utm_source=chatgpt.com` 的安全链接中。让模型事后「列出你搜了什么」会得到编造或「看不到」，不能用。

## 采集条件（缺一不可）

1. 带登录态的浏览器自动化环境（标准 Playwright 或任意注入浏览器上下文的自动化运行时），使用已登录的 ChatGPT 账号。
2. `https://chatgpt.com/?temporary-chat=true`。页面须显示「不个性化」按钮和「此聊天不会使用记忆」说明（英文界面对应 Temporary Chat + Personalization off）。临时对话不用记忆、插件和自定义指令，否则账号历史记忆会把答案偏向常用品牌或改用非目标语言。
   - **退出登录即作废**：页面只有「登录 / 免费注册」、没有「不个性化」、输入框是 `textarea[name=prompt]`（没有 `.ProseMirror`）时，说明 ChatGPT 登录态已失效。停下来重新登录，**不要带着未登录会话跑批**——未登录请求不含 `search_model_queries`，整批会采空。批量结果里大量空查询或大量 `waitForSelector timed out: .ProseMirror`，先按本条核对是否退出登录，不要把空查询当成真实结论。
   - **横幅渲染比输入框晚**：`「此聊天不会使用记忆」` / `「此聊天可使用记忆」` 文字比 `.ProseMirror` 晚出现，waitForSelector 到输入框就立即判断个性化状态会误判。先 `waitForFunction` 等横幅文字出现再判断，需要时再走「个性化 → 不个性化」切换。
   - **临时聊天默认仍会个性化**：页面写「此聊天可使用记忆、插件和自定义指令」。每轮发送前点「个性化」菜单，再点 `button:has-text("不个性化")`，读回页面出现「此聊天不会使用记忆」才发送；切不过去的轮记为无效，不发送。
   - **每轮清空输入框并核对**：上一轮没发出去的文字会留在 `.ProseMirror` 里，和下一轮拼在一起（常见串题，如 `best crm for small businessbrand a vs brand b`）。发送前全选删除再 `insertText`，读回输入框内容必须完全等于本轮问题。采完再用 SSE 里 user 消息的原文核对一遍，不一致的轮作废。
   - 发送按钮选择器 `button[aria-label="发送"]`（英文版对应 `Send prompt`）偶尔找不到，失败时改按回车。
3. 模型用默认档。记录 `resolved_model_slug`（若流内未出现则回退记录 `model_slug` / `default_model_slug`）。不要手动调到受限的深度思考档，以免触发限额或偏离普通用户默认体验。
4. 每个问题至少 **3 次独立新对话**。fan-out 每次不同，一次不能当结论。

## 做法

在发送前用 `page.evaluate` 包一层 `window.fetch`，只克隆 `backend-api/f/conversation` 的响应流（SSE）。回答结束后使用 `scripts/parse-sse.mjs` 提取可观测结构：

- **搜索查询与站内限定**：`search_model_queries.queries` 去重，并拆出 `site:` / `site.` 站内限定符（保留 `raw_query` 与剥离后的 `clean_query`，附 Google 搜索验证链接）。
- **候选池 vs 最终引用漏斗**：
  - 搜索候选 URL（`search_sources`）：提取 `search_result_groups[].entries[]` 的完整 URL、标题、域名；
  - 正文实际引用与商品卡片（`cited_sources`）：提取 `opGenui/componentResults` 中 `<Cite>` / `<Link>` 组件与带 `utm_source=chatgpt.com` 的外链，单独标记 Shopping 商品卡片（`utm_content=product_card` / `utm_medium=feed`）；
  - 严格隔离配图检索：回答内嵌 `AsyncImage` 的 `image_search_query` 与配图出处页（无 `utm_source=chatgpt.com`）仅记录到 `image_queries`，**绝不混入**文本 fan-out 或正文引用。
- **工具调用动作与完整回答正文**：提取 `web_calls[]` 与 `action_counts`（区分 `search`、`search_results`、`open_page`/`find_in_page` 及 `image_search`；网页流未暴露读页动作时在 `unexposed_web_actions` 诚实标记），并清洗 `fallbackMarkdown` 还原纯净 `answer_markdown` 正文，便于对照“为什么 AI 最终引用了竞品没引我们”。
- **模型与对话核验**：提取 `resolved_model_slug`（回退 `model_slug` / `default_model_slug`）、核验 SSE 内 `author.role === "user"` 原文与本轮问题一致。不要依赖 SSE 里的 `is_temporary_chat` 字段（该字段仅出现在会话准备接口，主对话流中通常缺失）。
- **截流容错 `AbortError`**：前端在流读完后可能主动 abort fetch signal，克隆分支会随之抛 `AbortError`；`capture.mjs` 在 `reader.read()` 的 `try/catch/finally` 中会完整保存已收 chunks，并以实际结束标记（`[DONE]` / `message_stream_complete`）判断是否采集完整。

### 已知平台行为与注意事项（截至 2026-11 观测，ChatGPT 改版后请复核）
- 临时对话默认仍可能开启记忆/个性化，采集前需确认横幅出现「不会使用记忆 / won't use memory / Personalization off」；
- 临时对话不会落盘到可事后回读的会话接口（`backend-api/conversation/{id}` 通常返回 404），因此必须实时截流 SSE；
- 横幅渲染通常晚于 `.ProseMirror` 输入框，需先等待横幅文字出现再判断登录态与个性化开关。

原始 SSE 落盘保留（体积大，不入库 git），摘要写 `fanout-results.json`。

## 零搜索结果的处理

百科型/教材型 query（如 `material a vs material b`、`product sizing guide`）在默认档可能不触发文本 web 搜索：在有效轮次（临时+不个性化+user 消息逐轮核对）下 `web.run`、`search_model_queries` 全为 0，仅内嵌 `AsyncImage` 触发 `image_search_query`（配图检索词，不进 FAQ）。**采到 0 条且每轮有效时，`status` 记为 `"zero_search"`，0 本身就是真实结论**：该主题 ChatGPT 默认档当前不联网 fan-out，FAQ 按工作流回退 Google PAA + Reddit 取材，并在结果里记录零搜索的 GEO 含义（仅写长文收录不改变这类词的当前参数回答）。

## 脚本

- `scripts/capture.mjs`：同时支持标准 Playwright（设置 `CHROME_PROFILE_DIR` 指向已登录 ChatGPT 的浏览器 profile 目录后直接 `node capture.mjs`）和自定义注入的浏览器上下文。配置：`FANOUT_JOBS='[{"handle":"topic-a","query":"best project management tool for small teams"}]'`，`FANOUT_RUNS`（默认 3），`FANOUT_OUT`（默认 `fanout-<日期>/`）。已内置：登录态硬检查、横幅等待、关个性化并读回、输入框清空核对、SSE `AbortError` 容错截流、原子写盘与 `progress.log` 断点续跑。产出每轮 `*.sse.txt`（不入 git）和 `fanout-results.json`。
- `scripts/parse-sse.mjs`：纯 Node 离线/在线统一解析模块与 CLI（`node parse-sse.mjs <sse文件或fanout目录>`）。可对着已有 `*.sse.txt` 随时无成本重解析，修复旧结果缺模型或漏漏斗字段的问题，不触碰浏览器。
- `scripts/summarize.mjs <目录> [--reparse]`：把 `fanout-results.json`（加 `--reparse` 可先重解原始 `*.sse.txt`）汇成：
  - `question-list.json` / `question-list.md`：按剥离 `site:` 后的意图簇计数（词重叠 Jaccard ≥ 0.4，≥2 轮出现=高频），新增 `site:` 定向检索表、**域名候选池 vs 最终引用漏斗表**与 ChatGPT Shopping 商品卡片记录；
  - `sources.csv`：带 UTF-8 BOM 与公式注入防护的 URL 级明细表（区分 `in_search_sources_runs` 与 `cited_runs`）；
  - `report.html`：单文件离线可视化报告（支持筛选已引用 / 仅候选未引用 / 商品卡片，每条查询附一键 Google 验证链接，底部可折叠查看各轮工具调用轨迹与完整回答正文）。
- 簇是搜索意图，不是读者问题。进 blog 问题清单前由人改写成问句，再与 PAA、Reddit 合并。

## 怎么用结果

- 出现 2 次以上的搜索意图优先由正文 H2/H3 承接或进 FAQ，问题措辞贴近搜索意图，答案覆盖该意图的每个维度。
- 用**候选池 vs 引用漏斗**诊断页面短板：域名/页面已经进 `search_sources` 但 `cited` 为 0，说明 SEO 可发现性够了，缺自包含结论块、结构化数据或一手产品事实；连 `search_sources` 都没进，优先修索引/关键词排名。
- 引用域名只说明 AI 现在引用谁，不引用其内容。Trustpilot 评分、评论原文、scamadviser / gridinsoft 类分数一律不进正文。
- 搜索词里的价格、订阅、时效是 AI 想核实的方向，不是已核实事实。正文数字仍要一手来源加日期。

## 和现成工具的差异

- **vs 事后读会话接口工具**（`thwismer/chatgpt-fanout-queries`、`LorenzoSchiff/query-fanout-viewer`、`lionkiii/fanout-queries-extractor`）：它们从已保存会话抠字段，但临时对话通常不落可回读接口；我们实时截流 SSE，保真度更高且隔离个人记忆。
- **vs 开源 Responses API 方案**（`JeffLi1993/open-growth-skills/chatgpt-fanout-queries`）：Responses API 稳定且适合无人值守定时监控，但其默认 `tool_choice="required"` 会强行逼出假搜索，掩盖“真实网页用户问时其实 0 搜索”的事实且看不到 Shopping 卡片。因此**内容选题与 FAQ 继续用本 skill 采真实网页流**，同时吸收了它“候选池 vs 最终引用独立计数、`site:` 拆分、离线重解析、CSV 公式防注入、离线 HTML 报告”的工程合同。
