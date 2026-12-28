# 数据契约 v1

模板 `company.json` 仅放非秘密配置。`snapshot.json` 是汇总数据，不放用户邮箱、个人订单或凭据。模板 Web 服务只允许读取固定公开文件，不开放目录浏览。

每份快照：`schemaVersion:1, mode:live|demo, generatedAt:ISO timestamp, sections:[]`。
每个 section：`id,title,status,source,observedAt,window:{start,end},previousWindow:{start,end},timezone,scope,columns,rows`。
status 取 `ok|partial|missing|error`；无日期/无权限时用 missing/error，rows 为空。columns 包含 `key,label,type(text|number|percent|position|url|date),previousKey?,higherIsBetter?`。percent 的值为 0..1，环比显示百分点。number 为相对百分比，排名为名次差（下降为改善）。前期为 0 显示基数为 0，不输出 Infinity。

rows 的每一项与 columns 匹配，未知数值为 null，不以 0 补缺失。旧期缺行只有在确认完整覆盖且确实无记录时才可置 0；模板 GSC 对查询/页面缺行保留 null，因为平台内部限制也可能漏行；日期/总量可确认覆盖后才补 0。每个表下方固定展示时间范围、来源、对象/公式、时区。scope 必须描述聚合方法与抽样/匿名查询/行数限制。

模板 demo.json 给出了全部结构例子；所有数值均为合成数据，界面固定显示演示标记。真实同步从空模板生成，不读取 demo。

## GSC 内置接入

`GSC_SERVICE_ACCOUNT_FILE` 指向新公司 JSON 凭据，需站点 Search Console 只读权限。`company.gsc.property` 为 sc-domain 或 URL-prefix；country 为三字母代码 usa 或空（全市场），与界面目标市场一致。脚本仅访问 Google OAuth/Search Console 官方端点；不消耗商业 SEO 工具额度。使用前仍核验新账号权限/配额。

模块请求彼此独立，失败模块标 error，其余可用。按 date 找 latest final date；同源当前/上期各取 totals、query、page、query×page、date。query/page 分页，上限在配置指定；全局总量不可由 top queries 加总代替。数据窗口按 GSC PT 日，不拿业务 UTC 日期替换。

机会阈值是可修改的启发式，不是搜索引擎规则：低 CTR、接近首页（页面下降由后续适配器补充）。先过滤品牌词、目标页面语言、观察期；同页面保留最强候选。候选必须人工核验 SERP、搜索意图及页面，不能直接自动改标题/合并 URL。GSC 没有可靠语言过滤参数，使用新公司的页面语言配置，并披露局限。

## 其他连接器实现要求

- PostHog/其他分析：过滤内部/机器人/付费来源；对每位首访用户固化渠道。时间窗内 UV 不等于新增 UV。品牌判定不能从缺失 query 推导。
- 业务数据库：user_id、注册时间、激活事件、真实 paid 订单、去重订单 ID、退款/币种与截止时间。先确定人群再算转换率；收入与成本使用同样人群和币种。
- GA4：property 与 timezone 必须现场核验；sessions/users 独立列，不与 PostHog UV 合并。未校准转化事件不替代数据库实绩。
- 外链/关键词：优先已有合法导出/API；每行 source URL、读取日期、market、US/global volume、KD、供应商品牌。主动提交/付费/客座/免费导航由记录库证据判定，缺记录是待核验。
- 收录：sitemap 总量、实际已检查数量、已收录数量、错误数、检查区间；抽样比例不能称全站收录率。URL Inspection 不是请求收录 API。
- GEO：AI 提及、引用 URL、站内引荐三种对象单列；必须记录问题集/平台/时间/样本，不用 GA4 流量替代提及。
- CWV：URL/origin、移动/桌面、CrUX 实地/实验室、28 天窗口、p75 单位；无 CrUX 数据不是性能为 0。
- actions：priority、evidence、judgement、action、prerequisite、acceptance、owner、sourceUrl、observedAt；仅有少量证据不凑 Top 3。

## 新增 v2 业务模块契约（完全向后兼容 `schemaVersion: 1`）

- **`scoreboard`（A/B 分区核心指标摘要）**：A 组列主动增长贡献（非品牌、免费列表、多平台分发），若给出跨口径参考汇总行必须在指标名标 `≈`；B 组列自然搜索全盘拆解（非品牌 + 品牌导航 + 品牌信任验证 + 待归类），用于管理层一屏对账。
- **`brand`（含 `brand_nav` / `brand_trust` 只读拆分）**：保留 `品牌命名查询` 与 `非品牌命名查询` 主行，同时依据 `company.brandTrustPattern` 只读拆出 `brand_nav` 与 `brand_trust`（如 `reviews / legit / scam`），不改动非品牌总计。
- **`page_types`（页面类型拆解）**：按 `company.pageTypes` 聚合活跃页数、点击、曝光、CTR 与曝光加权均排，便于快速对比博客/工具/商品/集合/对比页的产出。
- **`organic_share`（自然搜索占全站占比）**：记录自然搜索占全站会话/访客比例及同期对比，若存在已知数据异常期必须在 `scope` 明示。
- **`distribution`（多平台内容分发）**：按渠道列「发布量 → 平台内曝光 → 站内 UTM 点击 → CTR → 关键转化」；**未采集到平台内曝光时必须置 `null`（显示 `—`），严禁填 0**。
- **`geo_consensus`（GEO 多轮采样稳定度与引用）**：区分对话引用 vs 购物卡、浏览器实测主口径 vs API 近似对照，记录稳定高频命中率与引用域名分布。
- **`keyword_ranks`（核心词多期排名热力矩阵）**：固定追踪 Top N 非品牌核心词的多期名次变化（列类型 `position`，前端自动渲染 Top 1–3 / 4–10 / 11–20 色阶）。
- **`backlinks`（有效高质 Dofollow 过滤）**：除 `NEW/LOST/ALL`、`dr`、`follow`（取值统一规范为 `"dofollow" | "nofollow" | "unknown"`）外支持可选 `spamScore` 列，配合 `company.backlinkQuality.spamScoreThreshold`（默认 60）一键过滤低质站；DR 趋势建议按月观察并提示 2–4 周滞后。

## 生产接入

以服务端适配器形成同一快照或按模块 API。重查询离线计算/独立缓存，不放共享大路由；缓存键含公司、市场、过滤条件和时间窗口，401/403 不无限重试，429/5xx 有界重试且保留旧快照。配置 source freshness 阈值，页面显示更新时间与过期提示。定时任务使用新公司约定时区，不继承机器时区。上线需认证、授权、密钥管理；本机预览服务器不是生产服务器。

接口参数核验：参考 [Google Search Analytics 官方 API 文档](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)（使用前请复核最新参数说明）。其明确不保证返回所有行，分页完整不等于全量查询覆盖。

组合接入时，真实快照必须带 companyDomain，与 company.json 的 domain 相同。GSC 同步会保留这个域名下已接入的其他模块及其原始时间戳；不同公司或演示快照不继承。不要仅更名公司配置后沿用原 snapshot.json。
