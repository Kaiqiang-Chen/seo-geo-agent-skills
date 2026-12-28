---
name: seo-competitor-growth-timeline
description: >-
  跨品类通用的独立站 SEO 竞品增长时间轴与因果归因调研工作流：通过选站分层、免费轨（RDAP/WHOIS + Wayback CDX）与受控付费轨（DataForSEO + 花费账本）双轨采集、
  拐点页面 Wayback 快照取证、三层数据除水分、四类 2x Retina 归因图渲染与交互式学习看板，输出结构化复盘。
  Industry-agnostic competitor SEO growth timeline & causal attribution workflow: free RDAP/Wayback + budgeted DataForSEO collection, 3-layer denoising, 2x Retina attribution charts, and interactive HTML playbook.
---

# SEO 竞品增长时间轴与因果归因调研法

将「看站 · 搜索为主 · 时间：它是怎么一步步起来的」沉淀为可跨任意独立站/SEO 赛道复用的 6 步闭环标准流程，用一手历史证据回答三个核心问题：**谁真的靠搜索做起来了？它究竟做了哪几步动作？我们该学什么、避什么、90 天怎么超车？**

---

## 核心心智模型（五步还原 + 三曲线因果）

1. **五步还原框架**：`① 域名注册时间` → `② 首次上线时间` → `③ 流量增长曲线` → `④ 页面历史变化` → `★ ⑤ 历史 SERP 变化`。
2. **三曲线因果规律**：
   - **外链（Referring Domains）先行**：往往在起量前 2–4 个月率先抬升；
   - **排名（Top 10 词数 / 核心词 SERP）阶梯跃升**：随外链积累并叠加关键页面改版（改 Title/H1、上博客、补集合页）冲入首页；
   - **自然流量（Organic ETV）滞后爆发**：紧随改版与首页突破出现「起量窗口」，进入高位平台。
3. **两类必查异常信号**：
   - **短时间内获得巨大流量**（核查是否真黑马，还是寄生垃圾页/品牌事件/采集脉冲）；
   - **域名很新，排名却很靠前**（核查外链打法、精准大词落地页结构或老域名跳转）。

---

## 执行前 4 条硬红线

1. **免费轨先行 + 付费先报预算**：先跑完 RDAP/WHOIS 与 Wayback CDX；调用任何付费 API（如 DataForSEO 官方 API 或兼容聚合代理）前，**必须按站点数 × 实测单价估算总费用、设定预算硬熔断上限，并获得用户当次确认**；每次付费请求前后查余额写入花费账本。
2. **不经三层除水分不下结论**：严禁直接把第三方工具裸 ETV / RD 当作真实增长；必须跑完「全库脉冲降噪 → Top50 品牌词占比量化 → Top30 获流页寄生子域/无关垃圾页排查」三道门禁。
3. **视觉盲检与双端实测隔离执行**：所有 2x Retina 归因图必须派轻量多模态模型/子代理（如 Gemini Flash、GPT-4o-mini 等轻量视觉通道）分批盲检（避免在主长会话中直接批量加载大图撑爆上下文）；交互 HTML 看板必须用 Playwright 完成桌面（`1440×900`）+ 移动（`390×844`）双端零报错、零横向溢出、零断图实测。
4. **跨品类零硬编码 & 零密钥**：每个新赛道独立实例化 `project_config.json` 与 `sites.json`，绝不混用其他赛道域名/词库；API Key 仅通过环境变量读取，严禁写入配置文件、脚本、文档或 Git 仓库。

---

## 标准 6 步工作流

### Step 1：选站分层、建配置与预算报批

1. **选站分层（建议 8–12 站）**：覆盖 5 类增长原型，确保既有正面样板也有反面教材：
   - **老牌标杆（`legacy`）**：建站 ≥3 年、体量显著领先的行业头部（确认天花板与护城河）；
   - **新锐黑马（`benchmark`）**：近 1–2 年内从 0 拉起非品牌自然流量的高增长站（最核心抄作业对象）；
   - **停滞反面站（`stagnant`）**：上线半年以上但自然流量长期贴底（诊断为什么做不起来）；
   - **疑似注水/特殊驱动站（`trap`）**：短时异动、疑似站外品牌拉动或黑帽寄生页注水的样本；
   - **我方基线（`us`）**：本方站点，用于同屏对标差距与起量阶段定位。
2. **初始化赛道配置**：复制并填写模板 [project-config.template.json](./resources/project-config.template.json) 与 [sites.template.json](./resources/sites.template.json)，明确：
   - 目标市场（`location_code`、`language_code`）、历史数据区间与 3–5 个核心商业大词；
   - 每个站点的 `group`、`brand_tokens`（品牌词识别词根）及时间轴起点。
3. **付费预算估算与报批（硬门禁）**：
   - 按实战单价参考估算（截至 2026-12 通过 DataForSEO 生态实测，4 项站点接口合计约 **`$0.265/站`** + 每个核心词历史 SERP **`<$0.001`**，10 站 + 5 词全套约 `$2.7–$3.2`；实际请以服务商当期官方定价及 `--probe` 探针实测为准）。
   - 向用户汇报预估费用、接口清单与 `--budget` 硬熔断值（建议设为预估价的 1.5–2 倍），**获确认后才进入付费采集**。详细端点与单价见 [data-collection-and-denoising.md](./references/data-collection-and-denoising.md)。

### Step 2：双轨采集与拐点快照取证

1. **免费轨采集（零成本基线）**：
   - 查询 RDAP（失败或缺失注册日期时自动降级本机 `whois`），拿到域名注册/更新/到期日与注册商。
   - 查询 Wayback CDX 首页月折叠快照（`collapse=timestamp:6`）与全站 `200 text/html` URL 样本（`collapse=urlkey, limit=4000`），输出 `free_baseline.json`：
     - 自动初筛首页字节剧变点（相邻有效月 `|Δbytes|/prev >= 35%` 且 `|Δbytes| >= 3000`）；
     - 聚合全站 Top 15 路径前缀及其首次出现年月（定位 `/blogs`、`/collections`、`/tools` 等模板上线时间）。
2. **付费轨采集（先探针后全量）**：
   - 本 Skill 提供完整的端点契约与配置模板（不强绑特定厂商 SDK）；在生成或运行本地采集脚本时，推荐实现 `--probe` 与 `--budget` 两个 CLI 契约参数：先运行 `--probe` 模式只测 **1 站 + 1 核心词**，核验返回状态、余额扣减与缓存落盘正常后再跑全量。
   - 采集 5 个核心端点：`historical_rank_overview`（月度 ETV / Top10 词数）、`backlinks/history`（月度 Referring Domains）、`relevant_pages`（Top 30 获流页）、`ranked_keywords`（Top 50 获流词）、`historical_serps`（核心大词历史排名）。
   - **缓存与记账铁律**：已有合法缓存直接跳过；仅当 `http=200` 且返回体 `status_code=20000` 且 `tasks[0].status_code=20000` 才写入正式 `.json`，失败写入 `.err.json` 防脏缓存；每次付费调用前后查余额，实时持久化 `cost_ledger.json`。
3. **Wayback 拐点页面取证**：
   - 结合 ETV/RD/SERP 拐点年月与首页剧变年月，定向抓取关键站拐点前后的 Wayback HTML 快照，提取 `title`、`h1`、`meta description`、建站框架指纹、是否含博客入口/核心集合入口、页面字节数，落盘为 `wayback_page_diffs.json`，用一手快照证实“究竟改了什么”。

### Step 3：合并清洗与三层除水分门禁

汇总双轨数据产出 `merged_summary.json` 与 `serp_summary.json`，并**逐站强制过三道门禁**（完整算法与阈值见 [data-collection-and-denoising.md](./references/data-collection-and-denoising.md)）：

1. **门禁 A · 全库采集脉冲降噪**：检查同一月份是否出现跨站/同 TLD 同步异常尖峰；若某月数值较前后邻月均值陡增超过配置阈值（如 `>= +110 RD`），用邻月均值平滑趋势线，但必须在数据与图表中保留原始值并明确标注「脉冲已降噪」，**严禁静默覆盖原值**。
2. **门禁 B · Top 50 品牌词占比量化**：基于 `brand_tokens` 计算 `brand_share_top50_pct = brand_etv / (brand_etv + nonbrand_etv) * 100`。高品牌占比站（如 `>40%`）归因需标明「站外/品牌认知拉动」，避免团队误把广告投流或社媒种草当纯 SEO 模板抄袭。
3. **门禁 C · 寄生子域与无关目录垃圾页排查**：审阅每个增长站的 Top 30 获流页 Host 与 URL 语义，统计非主业务子域名或无关主题垃圾页的 ETV 占比。一旦占比异常（`>= 15%`），立即标记为 `trap`（注水/风险站），并核查其核心商业词自然排名以还原真实业务实力。

### Step 4：四类 2x Retina 归因图渲染与视觉盲检

统一采用 **HTML + SVG → Playwright Chromium（`1440×860`，`device_scale_factor=2` → 输出 `2880×1720` PNG）** 渲染四类核心图表（完整色板、坐标与防遮挡参数见 [charts-and-learning-dashboard.md](./references/charts-and-learning-dashboard.md)）：

1. **全景对照图（1 张）**：主图展示中腰部与新锐站多线演化，超出纵轴量级的老牌头部站放顶部独立呼出条（防止压扁其他曲线），右侧配全量站核心指标排行表。
2. **单站五步时间轴归因图（重点站各 1 张）**：固定四层布局——顶部标题与 4 KPI → 五步时间轴卡片 → 三曲线相对增长 SVG（纵轴 `86%` headroom + 高亮起量窗口 + 双行交错里程碑 + 防碰撞右端终点牵引线 + 降噪脉冲空心标注）→ 底部异常信号胶囊、一句话归因与主力获流页。
3. **停滞样本并列诊断图（1 张）**：将停滞反面站并排对比，锁定低量级纵轴（如 `0–10 ETV`）放大贴底特征，直指建站后长期停滞的共性病因。
4. **核心词 SERP 演化与外链滞后图（1 张）**：左侧由 `serp_summary.json` 动态绘制核心大词 Bump Chart（标注 Top 10 绿带）与多核心词最新排名矩阵；右侧呈现「外链先涨 → 排名跃升 → 流量滞后爆发/失血」实证因果链；底部给 3 张 P0/P1 行动卡。

**视觉盲检门禁**：生成全部 PNG 后，派轻量多模态模型/子代理每批 3–4 张逐一盲检（核查文字遮挡/溢出/重叠、曲线与右侧标注对齐、数字与底账一致）。任一不通过即调整偏移参数重渲并复检，直至 **100% PASS**。

### Step 5：交互式 HTML 学习看板与双端实测

面向团队日常复用，生成单文件自包含交互学习看板 `index.html`（HTML/CSS/JS/JSON 内联，图片用相对路径或 CDN 链接），聚焦**「学什么 / 避什么 / 怎么超车」** 6 大板块（完整结构与数据 Schema 见 [charts-and-learning-dashboard.md](./references/charts-and-learning-dashboard.md)）：

1. Hero 与 4 项顶层结论 KPI；
2. 竞品做得最好的 N 招（每招绑定真实站点证据 +「我方怎么学」落地指令）；
3. 千万别误学的真陷阱红框警戒卡（品牌虚高、寄生垃圾页、停滞反面案例）；
4. 全景对照 + SERP 演化双图入口（点击全屏灯箱放大，支持 ESC/遮罩关闭）；
5. 全量站核心数据总表（支持按原型分组筛选 + 多数值列点击表头升降序）；
6. 随筛选/排序实时联动的逐站深拆学习卡 + 90 天 P0/P1 执行清单。

**Playwright 双端实测门禁**：对 `index.html` 实测桌面 `1440×900` 与移动 `390×844`：
- Console 报错 = 0、Pageerror = 0；
- 全部 `<img>` 加载成功（`naturalWidth > 0`）；
- 无页面级横向溢出（`scrollWidth <= clientWidth`，宽表收容在横向滚动容器内）；
- 筛选、排序与灯箱交互均通过自动化点击验证；
- 截双端首屏与关键板块图交轻量多模态模型/子代理视觉复核。

### Step 6：交付与归档

1. **四段式复盘文档（Markdown / 团队协作文档）（面向业务/管理层）**：按四段极简骨架输出并读回核验所有嵌入图表渲染正常：
   - **一、核心结论**（3–4 条直给数字、分层判断与反常识发现）；
   - **二、核心数据一览**（全量站对比表 + 数据口径与截止日期说明 + 全景图）；
   - **三、关键拆解**（按增长原型逐组复盘，配对应 2x 归因图、停滞图与 SERP 滞后图）；
   - **四、待处理问题与 90 天行动建议**（按 P0/P1 排期，明确负责人与验收里程碑；面向管理层严禁夹带仓库名、PR 号或脚本细节）。
2. **项目仓库归档**：在项目仓库对应目录完整归档脱敏数据底账（含花费账本）、Wayback 拐点记录、全部 2x 归因图、交互 HTML 看板及 Markdown 源稿，并记录明确的数据口径边界（缺失 ≠ 0、实时点加 `*` 区分历史月结、下次复测时间）。

---

## 最终验收清单（6 项全过方可交付）

- [ ] **预算合规**：付费 API 调用前获当次确认，全程留存 `cost_ledger.json`，无超支与密钥泄漏。
- [ ] **取证扎实**：至少对核心拐点站完成 Wayback 前后页快照对比（`wayback_page_diffs.json`），结论有一手页面证据而非猜想。
- [ ] **除水分过关**：三层除水分（全库脉冲降噪、Top50 品牌词占比、Top30 获流页寄生/垃圾页排查）均已量化落账并在报告中透明披露。
- [ ] **图表全过盲检**：四类 2x Retina 归因图经轻量多模态模型/子代理分批盲检 **100% PASS**，无遮挡截断或口径矛盾。
- [ ] **看板双端零错**：交互 HTML 看板通过 Playwright `1440×900` 与 `390×844` 双端实测（0 报错、0 断图、0 溢出、交互正常）。
- [ ] **交付已读回**：四段式复盘文档与内嵌图片已读回核验，仓库数据/图表/看板/源稿归档完整。

---

## 按需查阅参考手册

- 采集端点、实测单价、缓存防脏、Wayback 拐点与三层除水分详规 → [references/data-collection-and-denoising.md](./references/data-collection-and-denoising.md)
- 四类 2x Retina 归因图排版防遮挡、视觉盲检清单与交互 HTML 看板规范 → [references/charts-and-learning-dashboard.md](./references/charts-and-learning-dashboard.md)
- 通用赛道配置模板 → [resources/project-config.template.json](./resources/project-config.template.json) · [resources/sites.template.json](./resources/sites.template.json)
