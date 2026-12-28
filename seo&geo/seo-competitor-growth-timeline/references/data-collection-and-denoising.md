# 双轨采集、拐点取证与三层除水分详规

本参考文档细化 Step 1–Step 3 的接口参数、成本核算、缓存防脏机制、Wayback 拐点比对与三层除水分算法。

---

## 一、选站分层矩阵（Step 1）

在启动采集前，按业务原型将 8–12 个目标域名填入 `sites.json`，避免只看头部大站产生幸存者偏差：

| 分层 (`group`) | 建议数量 | 选取标准 | 核心调研价值 |
|---|---:|---|---|
| `legacy` 老牌标杆 | 1–2 站 | 注册 ≥3 年、体量显著领先赛道均值 | 摸清行业流量天花板、长期词库与品牌护城河 |
| `benchmark` 新锐黑马 | 2–4 站 | 近 1–2 年起量、非品牌词占比高、排名爬升快 | **核心抄作业样本**：还原从 0 到起量的动作顺序 |
| `stagnant` 停滞反面 | 2–3 站 | 注册并上线 ≥6 个月，但自然流量长期贴底（如 ETV < 10） | 诊断「做了站却没流量」的共性短板（缺外链/缺专题页/无博客） |
| `trap` 疑似注水/特殊站 | 1–2 站 | 流量曲线异常暴涨、短时冲高或疑似靠站外品牌/垃圾页拉动 | 防止误抄假增长样本，提炼避坑红线 |
| `us` 我方基线 | 1 站 | 本方独立站 | 同屏校准所处阶段、外链/内容/排名差距与 90 天破局切口 |

---

## 二、免费轨采集规范（RDAP/WHOIS + Wayback CDX）

免费轨脚本不消耗任何付费额度，先跑完并输出 `free_baseline.json`（顶层键为域名）：

### 1. 域名注册信息（RDAP 优先，WHOIS 兜底）
- 请求：`GET https://rdap.org/domain/{domain}`（`timeout=15`）
- 提取字段：
  - `events` 中匹配 `registration`、`last changed`、`expiration`（截取 `YYYY-MM-DD`）；
  - `entities` 中 `role == "registrar"` 对应 `vcardArray` 的注册商名称。
- **兜底降级**：若 RDAP 返回非 200 或缺失 `registered_at`，降级调用本机 `whois {domain}`（`timeout=15`），正则匹配 `Creation Date | Created On | Created | Registration Time`。
- 节拍控制：单域名 RDAP 请求后 `sleep(0.5)`；异常记入 `rdap.error` 字段后继续跑下一域名，不中断批处理。

### 2. Wayback CDX 双查询（首页月历史 + 全站目录发现）
端点均为 `https://web.archive.org/cdx/search/cdx`：

1. **首页历史快照（`timeout=30`）**
   - 参数：`url={domain}`, `output=json`, `fl=timestamp,original,statuscode,mimetype,digest,length`, `filter=mimetype:text/html`, `collapse=timestamp:6`（按 `YYYYMM` 每月折叠 1 条）。
   - **首页改版自动初筛算法**：遍历 `statuscode == "200"` 的相邻两月快照，满足以下双条件时记入 `homepage_digest_changes`：
     ```python
     abs(cur_len - prev_len) / max(prev_len, 1) >= 0.35 and abs(cur_len - prev_len) >= 3000
     ```
2. **全站 URL 发现（`timeout=35`）**
   - 参数：`url={domain}/*`, `output=json`, `fl=timestamp,original,statuscode,mimetype`, `filter=statuscode:200`, `filter=mimetype:text/html`（使用 `doseq=True` 传双 `filter`）, `collapse=urlkey`, `limit=4000`。
   - 产出字段：
     - `sitewide_monthly_new_urls`：各月首次出现 URL 计数（观察内容铺量节奏）；
     - `top_prefixes`：按路径首段聚合 Top 15 目录前缀（如 `/products`、`/collections`、`/blogs`）及每个目录的 `first_ym`（首次出现年月）。
- 节拍控制：单域名 Wayback 查询完成后 `sleep(1.0)`，避免触发 archive.org 限流。

---

## 三、付费轨采集规范（DataForSEO 官方或兼容代理 + 预算熔断 + 花费账本）

### 1. 认证与安全规范
- 默认底座 URL：`https://api.dataforseo.com`（使用官方 Basic Auth，或按需切换为兼容 DataForSEO 接口协议的第三方聚合代理）。
- 密钥读取顺序：优先 `os.getenv("DATAFORSEO_API_TOKEN")`（或对应环境变量）；若未注入，再按配置读取用户指定的本地 `.env` 文件（建议权限设为 `chmod 600`）。**严禁将任何密钥打印到 stdout、写入账本或提交进 Git。**

### 2. 五大核心端点与单价估算参考

以下单价为基于公开接口文档与常见返回规模的参考估算（不同时间窗、返回行数或官方调价会有浮动，调用前请以服务商最新定价及 `--probe` 探针实测为准）：

| # | 端点路径（POST，除余额外） | 核心参数 | 观测单价参考 (USD) | 用途 |
|---:|---|---|---:|---|
| 0 | 余额查询端点（如 DataForSEO `appendix/user_data` 或代理余额端点） | 无 | `$0` | 每次付费请求前后查余额计算真实扣费 |
| 1 | `/v3/dataforseo_labs/google/historical_rank_overview/live` | `target`, `location_code`, `language_code`, `date_from`, `date_to` | `$0.2088` | 月度自然流量 ETV、Top 10 词数、排名分布演化 |
| 2 | `/v3/backlinks/history/live` | `target`, `date_from`, `date_to` | `~$0.0252` (`0.024–0.027`) | 月度外链域（Referring Domains）与外链总量演化 |
| 3 | `/v3/dataforseo_labs/google/relevant_pages/live` | `target`, `location_code`, `language_code`, `limit=30`, `order_by=["metrics.organic.etv,desc"]` | `~$0.0145` (`0.012–0.016`) | Top 30 获流页（主力内容拆解 + 寄生页排雷） |
| 4 | `/v3/dataforseo_labs/google/ranked_keywords/live` | `target`, `location_code`, `language_code`, `limit=50`, `order_by=["ranked_serp_element.serp_item.etv,desc"]` | `~$0.0167` (`0.012–0.018`) | Top 50 获流词（计算品牌词占比 + 词库结构） |
| 5 | `/v3/dataforseo_labs/google/historical_serps/live` | `keyword`, `location_code`, `language_code`, `date_from`, `date_to` | `~$0.0004` (`0.000–0.0007`) | 核心商业大词近 12 个月 SERP 排位演化 |

- **单站全套估算**：`0.2088 + 0.0252 + 0.0145 + 0.0167 ≈ $0.265/站`；10 站 + 5 核心词约 **`$2.70`**（报预算时按 `$3.0–$3.5` 估算，熔断上限 `--budget` 设为 `$5.0–$6.0`）。

### 3. 探针先行、预算熔断与防脏缓存铁律
1. **探针先行（`--probe`）**：新赛道首次运行务必先跑 1 站 + 1 词探针，确认 HTTP 200、余额扣减准确与数据结构符合预期后再全量跑。
2. **带参数指纹的命中缓存跳过**：缓存文件名必须包含关键查询参数指纹（`location_code`、`language_code`、`date_from`、`date_to`、`limit` 的 8 位 SHA-1 哈希），即 `raw_paid/<prefix>_<domain|slug>_<params_hash8>.json`；仅当路径与参数完全匹配时才复用并标记 `[CACHE]`，修改市场、时间区间或返回行数后自动失效、绝不串读旧数据。
3. **前置保守预算硬熔断**：为每个端点显式配置**保守单次扣费上界** `max_call_cost_usd`（必须高于历史实测波动上限，参考值：`historical_rank_overview = $0.30`、`backlinks/history = $0.04`、`relevant_pages = $0.025`、`ranked_keywords = $0.025`、`historical_serps = $0.002`；且若 `--probe` 实测扣费高于表内上界，自动以 `probe_cost * 1.5` 向上校准）。每次发请求前强制检查 **`spent + max_call_cost_usd > budget_usd`**，一旦将超限立即中止退出。
4. **防脏缓存写入**：
   - 仅当 `http_status == 200` **且** `body["status_code"] == 20000` **且** `body["tasks"][0]["status_code"] == 20000` 时，才写入正式 `.json`；
   - 任何异常状态码改写为 `.err.json`，避免下次续跑误把报错当有效缓存跳过。
5. **实时花费账本（`cost_ledger.json`）**：每次请求前查 `before`，请求后 `sleep(0.3)` 查 `after`，记录 `delta = max(0.0, before - after)`、时间戳、端点、目标、状态码与累计支出，每条调用完即刻写盘。

---

## 四、Wayback 拐点页面取证（`wayback_page_diffs.json`）

光看流量曲线只能知道“何时起量”，必须回到 Wayback 快照看清“改了什么页面”：

1. **锁定取证时间点**：对每个增长黑马、老牌标杆与我方站点，交叉比对三类节点：
   - 流量/Top10 首次显著抬升前后 1–2 个月；
   - 免费轨自动检出的 `homepage_digest_changes` 剧变年月；
   - `top_prefixes` 中 `/blogs`、`/collections`、`/pages` 等核心目录首次出现年月。
2. **抓取并提取结构化快照 diff**：访问 `https://web.archive.org/web/{ts}id_/{url}`（使用 `id_` 拿原始未改写 HTML），提取并存档如下字段：
   ```json
   {
     "example.com": [
       {
         "ym": "2025-08",
         "ts": "20250814102211",
         "bytes": 78200,
         "title": "...",
         "h1": "...",
         "desc": "...",
         "cms_fingerprint": "shopify",
         "has_blog_link": false,
         "has_coll_link": true
       }
     ]
   }
   ```
3. **常见高价值取证信号**：
   - 首页 `<title>` / `<h1>` 从纯品牌名切换为精准核心商业大词；
   - 导航栏新增博客（`/blogs`）或场景/品类集合页入口；
   - 页面体积大幅重构（如换主题、加 FAQ/买家秀/案例模块、补结构化正文）；
   - 建站底层切换（如单页落地站迁至 Shopify/WordPress 内容矩阵）。

---

## 五、三层数据除水分门禁（Step 3）

合并所有原始数据为 `merged_summary.json` 后，必须逐站完成以下三道清洗与校验，才能进入绘图与归因：

### 门禁 A：全库采集脉冲异常降噪（Pulse Smoothing）
- **成因**：第三方外链/排名库偶尔在特定月份因爬虫扩容或索引重算，导致同 TLD（如 `.com`）站点集体出现同步虚高尖峰。
- **检测算法**：
  1. 先横向扫描所有站点的月度 RD / ETV 曲线，仅当 ≥3 个无关站点在同一 `ym` 同步出现非业务性尖峰时，才手动将该 `ym` 写入 `project_config.json` 的 `pulse_anomalies`（模板默认空数组 `[]`，虚构配置示例：`{"ym": "YYYY-MM", "tld_filter": ".example", "min_delta_over_neighbors": 110}`）；
  2. 对开启降噪的站点序列，若 `ym` 位于中间点（非首尾），计算前后邻月均值 `avg_nb = (prev_v + next_v) / 2.0`；
  3. 当 `cur_v - avg_nb >= min_delta_over_neighbors`（实战参考阈值：`110 RD`；或结合倍数校验如 `>= 1.45x avg_nb`），记下 `pulse_idx` 与 `pulse_raw = cur_v`，曲线绘点取 `round(avg_nb, 1)`。
- **透明度铁律**：必须保留原始值并在图表中用空心灰圈 + `脉冲{raw}已降噪` 注释明示，绝不伪造平滑数据。

### 门禁 B：Top 50 品牌词占比量化（Brand Share）
- **算法**：
  - 读取每个站点的带参数指纹缓存 `raw_paid/top_kws_{domain}_{params_hash8}.json`（最多 50 个按 ETV 降序排列的词）；
  - 用 `sites.json` 中配置的 `brand_tokens`（小写词根列表，含拼写变体）做子串匹配：`any(tok in kw.lower() for tok in brand_tokens)`；
  - 计算：
    ```python
    total_etv = brand_etv + nonbrand_etv
    brand_share_top50_pct = round(brand_etv / total_etv * 100, 1) if total_etv > 0 else None  # None = insufficient_data，严禁当 0.0% 归类
    ```
- **分层判定参考**：
  - **`None`（`total_etv == 0`）**：`insufficient_data`（无有效关键词样本，缺失不等于零，严禁归入非品牌标杆）；
  - **`< 10%`**：纯非品牌搜索拉动（最高优先级 SEO 抄作业样本）；
  - **`10%–40%`**：品牌与非品牌混合增长（拆解时分开看非品牌主力页）；
  - **`> 40%`**：品牌/站外投放/社媒拉动为主（不可直接当作纯 SEO 模板照搬，须在报告中标明“品牌词支撑”）。

### 门禁 C：寄生子域与无关目录垃圾页排查（Parasite / Spam Check）
- **算法**：
  - 遍历每个增长站的带参数指纹缓存 `raw_paid/top_pages_{domain}_{params_hash8}.json`（Top 30 获流页），检查每条 URL 的 `hostname` 与路径主题；
  - 统计两类可疑页面的总 ETV 与占比：
    1. **非主站寄生子域**：如 `oc.example.com`、`news.example.com` 等承载与主营业务毫无关系的内容；
    2. **站内跨品类垃圾目录**：主站目录下批量生成无关行业导流文、泛目录 PDF/HTML 或随机后缀垃圾页（如 `*-xom5.html`）。
- **处置规则**：
  - 若无关/寄生页占 Top 30 获流页 ETV **`>= 15%`**，立即将该站降级标注为 `trap`（注水/高风险站）；
  - 同时回查 `serp_summary.json` 与 `ranked_keywords`，记录其在赛道真正商业大词上的实际排位，彻底戳穿“账面流量漂亮但主词排在第二三页”的假象。
