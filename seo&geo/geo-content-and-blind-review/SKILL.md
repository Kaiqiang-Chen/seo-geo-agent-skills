---
name: geo-content-and-blind-review
description: >-
  工程化 GEO / SEO 高引用内容写作、机械预检与异构模型冷启动盲审工作流。覆盖全站防抢词第 0 闸、3 轮非个性化 Query Fan-out 采题、
  结论前置四原则（首表 ≤20%）、品牌名主语归因（戒掉 we/our 丢品牌）、防 AI Overview 零点击截胡、确定性机械预检脚本、
  异构模型物理隔离盲审及 28 天防回退锁。
  End-to-end GEO/SEO content authoring, deterministic pre-check CLI, and cross-model cold-start blind review workflow for research studies, vs/alternatives comparisons, and decision guides.
---

# GEO 内容写作、机械预检与异构盲审工作流

让 AI 搜索引擎（ChatGPT、Perplexity、Google AI Mode / Overviews）稳定引用并准确带上你的品牌名，靠的不是临时跟对话框聊天写文章，而是把**防抢词、一手证据、结构化直出、品牌归因与异构红队审稿**写进确定性工程流程。

## 何时使用

- 新建或实质改版 **原创数据研究页**、**竞品对比页（vs / alternatives）** 或 **商业决策指南页**。
- 发现文章被 AI 引用但**不带品牌名**，或被 AI Overview 摘要吸干点击、导致自然流量下跌时。
- 对存量高排名/上升期页面做优化，需要防止“把本来表现好的页面改废”时。

---

## 核心 7 步工程闭环

### Step 1｜立项与全站防抢词（第 0 闸）
动笔前先核查全站已发布及草稿 URL，强制执行 **1 个核心商业意图 = 1 个唯一主力承接页**：
- **双轨防抢词（测评 vs 对比）**：若站内已有针对某竞品的独立深度测评（`Is <Competitor> Legit / Review`），对比页标题禁用 `Review` / `Legit`，专承接 `vs` / `alternatives` / `pricing`；仅当站内无独立测评页时，对比页才兼带 `Review & vs`。
- **28 天防回退锁（存量改版必查）**：改写任意存量页的 SEO Title、Description 或核心正文前，先回查近期修改记录并拆**改版前后两段 GSC 数据**对比；凡处于 **28 天效果观测期内**且曝光/点击正上升的页面，严禁覆盖其原有效定位。

### Step 2｜一手底账冻结 + 3/3 轮非个性化采题
- **一手底账先行**：涉及多竞品定价、参数、交期或趋势统计时，先冻结结构化台账（`sources.csv` / `vendor-ledger.csv`）并用脚本自动汇总，严禁靠模型记忆或二手转述写数字；分段样本之和必须严格等于总分母。
- **3/3 轮非个性化 AI Search Fan-out**：配合 `chatgpt-fanout` 对核心问题在临时对话 + 关闭个性化下跑满 3 轮，逐轮记录三件套：① 后台拆出的搜索词（`fanout_queries`）、② 候选引用页 URL（`search_sources`）、③ 实际被引用的正文来源（`cited_sources`）。
- **融合真实买前痛点（并做合规转化）**：结合 Google PAA、一线客服高频问题与公开差评定大纲；但**严禁对外将内部未公开客诉当作行业故障率统计**，须转为公开规格、行业机理或可核验政策重证。

### Step 3｜高引用起草（结论前置四原则 + 品牌归因 + 防 AIO 蚕食）
1. **结论前置四原则（倒金字塔）**：
   - 首屏 1–2 句直出核心结论与硬数字，不铺垫空洞行业背景；
   - 核心 H2 小标题直接使用真实用户问句，每节首句加粗直给答案；
   - 核心对比表/数据表尽量前置（长篇研究首表建议落在正文纯文本前 **≤ 20%**；对比页核心数字前置前 **25%–30%**）；
   - 方法论说明、样本局限与免责声明全部后置。
2. **品牌名主语归因（戒掉 `we` / `our`）**：
   - AI 摘录段落时不会带走全站上下文，写 `"We complete onboarding in 24 hours"` 或 `"We ship in 5 business days"` 脱离语境即丢品牌。
   - 关键事实句一律写成 **`[Brand Name] + 具体数字 + 适用范围`**（如 `"[Brand] completes enterprise onboarding in 24 hours across US and EU."`）。
3. **Citation 紧贴 Claim 旁**：
   - 关键论断旁边内联给出数据来源与适用边界，不把所有出处堆在文末；
   - 单段自包含「条件 → 影响 → 建议做法」，防止被搜索摘要截断后丢失前提。
4. **防 AI Overview 零点击截胡**：
   - **禁止在商业页/对比页顶部硬塞“什么是 XXX”科普摘要**（容易被搜索页直接剧透、拉低点击）；
   - 改放 **3 条可核验差异化卖点 + 多条件选型表 / 计算器 / 一手实测细节**，既给 AI 推荐理由，又给用户必须点进站的动机。
5. **无 JS 纯文本可读兜底**：
   - 价格、规格对比与核心条款必须服务端 HTML 直出（使用真实 `<table>`，不做成无法解析的长图或 JS 滑块）；
   - 若包含交互计算器等前端组件，为其提供 `visually-hidden` 纯文本摘要兜底。

### Step 4｜确定性机械预检（全绿才送审）
在人工或 AI 审稿前，先运行内置脚本 `scripts/check_geo_precheck.py` 过硬门禁：
```bash
python3 scripts/check_geo_precheck.py \
  --file path/to/article.md \
  --brand "YourBrand" \
  --rules-json path/to/rules.json \
  --check-ext-links
```
核心机械检查项：
- **SEO 元数据长度**：`seo_title <= 60` 字符，`seo_description <= 155` 字符；
- **首表前置比例**：研究类文章首张 Markdown/HTML 表格位于正文前 `<= 20%`（可 `--first-table-pct` 调整）；
- **模糊第一人称告警**：扫描含数字/时效/价格的核心事实句中误用 `We / Our / Us` 且未出现 `--brand` 的句子；
- **过期截止日期阻断**：扫描表格中未标 `passed` 的过期截止日（`< today`）；
- **内联链接与 References 1:1 对齐** + 可选 `--check-ext-links` 实测外部链接 `HTTP 200`；
- **HTML 卫生**：拦截社媒官方 `<iframe>`、残留 `<code>`、双重实体转义 `&amp;amp;` 及用户自定义禁用词/敏感词正则。

### Step 5｜异构模型冷启动只读盲审（红队 6 维）
**铁律：写稿模型与审稿模型必须物理隔离，绝不让同一会话自己夸自己。**
将通过机械预检的稿件 + 一手底账交给**冷启动、仅只读权限的异构模型**（例如 Claude 写 → GPT 审，或 Gemini 写 → Claude/GPT 审），强制按 6 维输出结构化挑刺报告（必须指出具体行号/反例，禁止空泛喜好）：
1. **SEO 与防抢词**：Title/Desc/H2 结构、是否与站内已有页面抢同一主词；
2. **GEO 可引用性**：结论前置、每节独立成问答、品牌主语归因、有无自吹榜单风险；
3. **一手事实与政策一致性**：数字与底账是否严丝合缝，价格/交期/售后是否与官网唯一事实源（SSOT）冲突；
4. **去 AI 味与可读性**：剔除套话与空心形容词（不改动已核实数字与政策口径）；
5. **本土语感与排版**：目标市场地道表达、单位双标（如适用）与标点规范；
6. **配图与视觉核验**：确认无破图、无海报脏字遮挡、无未授权人物肖像。

凡存在任一 `P0` 硬伤，必须返修 → 重跑 `check_geo_precheck.py` → 再次冷启动复审，直至 `p0_issues == []` 且结论 `APPROVE`。

### Step 6｜草稿读回 + 无 JS 纯文本真机验收
- 写入 CMS（Shopify / WordPress / Next.js 等）前先备份旧版本，仅存草稿并读回核验；
- 用浏览器或 `curl` / 纯文本转译工具自检：剥离 `<script>`、`<style>` 后，核验核心结论、价格与表格文本 100% 留存且可见图片全部 `naturalWidth > 0 && HTTP 200`。

### Step 7｜授权上线与多引擎收录闭环
- 经人工确认发布后，做无 Cookie `HTTP 200` 复测；
- 同步提交 Google Search Console 与 **Bing Webmaster Tools / IndexNow**（确保同时覆盖 Google AI Mode 与 ChatGPT 底层索引池）；
- 补齐站内单向内链（信息文 → 枢纽页 → 商业主承接页）。

---

## 可选自定义规则文件（`rules.json` 示例）

```json
{
  "banned_patterns": [
    { "name": "overclaim_best", "pattern": "\\bworld'?s\\s+best\\b", "severity": "WARN" },
    { "name": "internal_leak", "pattern": "\\bquestions\\s+we\\s+receive\\b", "severity": "P0" }
  ],
  "forbidden_terms": [
    "internal-codename",
    "old-support@example.com"
  ]
}
```
