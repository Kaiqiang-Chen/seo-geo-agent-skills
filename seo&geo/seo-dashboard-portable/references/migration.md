# 迁移与覆盖表

本包是可运行的通用 SEO/GEO 看板重建模板，保留核心分析模块与严谨统计口径，用统一快照替换旧系统接口；GSC 可直接接服务账号，其余按目标公司数据系统适配。

| 模块 | 模板 section id | 接入方式 |
|---|---|---|
| 核心指标摘要（A/B 分区 Scoreboard） | scoreboard | 聚合适配器：A 组主动增长贡献（跨口径汇总标 `≈`）+ B 组自然搜索全盘对账（含品牌导航/信任验证/待归类） |
| 自然搜索全站占比 | organic_share | GA4 / 分析平台全站会话占比，支持月度同日对齐对比与异常期标注 |
| 非品牌获客与 SEO 渠道监控 | channels | 分析平台 + 后端身份关联；非品牌只可展示落地页代理口径并标注限制 |
| 多平台内容分发监控 | distribution | 内容台账 + 各社媒平台曝光（未采置 `null` 不填 0）+ UTM 站内点击/CTR/转化 |
| 核心巡检与行动建议 | actions | GSC 规则生成候选（含多页分流识别与 Prompt 长尾过滤），其他适配器补充可追溯结论 |
| OKR 目标与进度 | goals | 新公司基线/承诺/挑战/周期，不带旧季度数字 |
| 站外引荐域名转化 | referrals | 首访归因 + 后端注册；主动提交证据由工作簿维护 |
| 引用域名得失与质量过滤 | backlinks | Ahrefs/Semrush 合规导出或授权 API；保留 NEW/LOST/ALL、DR、follow、spamScore、来源 URL（支持一键过滤有效高质 Dofollow） |
| 站内自然搜索落地页 | landing | 分析平台；与首访 Cohort 分离，窗口访客不相加去重 |
| 页面流量与页面类型拆解 | pages / page_types | GSC 页面维度（`sync-gsc.mjs` 内置自动按 `company.pageTypes` 汇总活跃页数/点击/曝光/加权均排） |
| 品牌 / 品牌信任验证拆分 | brand | GSC query 维度（`sync-gsc.mjs` 内置按 `brandTrustPattern` 只读拆出 `brand_nav` vs `brand_trust`，不改非品牌总计） |
| GSC 机会（含多页分流） | opportunities | 非品牌 query×page，过滤 Prompt 长尾、非目标语言与 28 天观察期；自动识别同 Query 多页分流 |
| 搜索词分布 | queries | GSC query 维度，标注命名查询覆盖限制 |
| 搜索/AI 引擎构成与 GEO 2.0 | engines / geo / geo_consensus | 自然引荐 UV（区分对话 vs 购物卡）+ 多轮采样稳定度（浏览器实测 vs API 近似）+ 搜索引擎 AI 引用 |
| 核心词多期热力矩阵 & 词库 | keyword_ranks / keywords | 固定核心词多期排名热力色阶 + 供应商原始 volume/KD，不以 GSC 替代 |
| 每日趋势 | daily | 模板原生 SVG 展示 GSC 点击与同日配对有效环比；若上游适配器额外输出 `provisional: true` 则以空心点标示未定稿日（内置 `sync-gsc.mjs` 仅拉取 `final` 数据） |
| 站外可见性、收录、CWV | visibility / indexing / cwv | 按源快照导入；收录检查覆盖范围、失败数和时间必须写入 scope |

## 新公司最少需要什么

- 必填：域名、品牌词、市场/语言、内容目录。仅查看演示不需要账号或付费。
- GSC：新站点服务账号已获只读权限；凭据文件只留本机/部署密钥管理。
- 转化：访客身份与业务用户的关联方式；注册、激活、付费定义和内部排除规则。
- 可选：GA4、PostHog、数据库、外链/关键词工具、GEO 探针、飞书或其他记录库。没有则显示未接入。
- 目标：新周期基线、目标和指标负责人；不复用旧公司的数字。

## 运行

模板仅需 Node.js 22+；scaffold 需要 Python 3。无 npm install、CDN、框架或数据库依赖。

```
node server.mjs
node --test
node validate.mjs snapshot.json
GSC_SERVICE_ACCOUNT_FILE=/secure/new-company-sa.json node sync-gsc.mjs
```

服务监听 127.0.0.1:8787，可通过 PORT 改端口。**生产部署严禁无登录直接暴露静态经营/订单数据，必须前置身份认证与访问白名单（如 SSO / OAuth / 反向代理鉴权）并开启 gzip 压缩**。页面每次加载读磁盘快照，按钮可刷新；切换 demo / snapshot.json，支持浅/深主题切换与内置口径速查。配置模块可逐个禁用。界面表格可排序和全文筛选，手机横向表格在容器内滚动。

GSC 同步成功才原子替换 snapshot.json；失败保留上次文件，以来源日期提醒过期。同步默认拉最近最终数据的 28 天及之前等长窗口，分页设置上限，截断明确记录；GSC 仍受匿名查询与平台行数限制，不能声称所有搜索词完整。

迁移时先拿一段真实导出验证，再接定时采集，最后接生产认证与部署。不自动创建任务或部署，避免把原任务目的地、旧账号和发送对象一起搬过去。

## 验收

1. 干净目录无旧仓库仍能启动；网络断开演示也能展示。
2. 没有凭据仍能用演示，真实模式显示缺失而不是套演示数据。
3. GSC 对应窗口与界面一致；总量来自无维度请求，品牌拆分来自 query，页面来自 page，不混算。
4. zero/null/断源/上期为 0/排名下降/百分比与百分点/抓取截断均有明确呈现。
5. 抽查新公司源系统 3 项数值；检查当前与上期人群、时区和过滤条件一致。
6. 实际浏览器验证排序、过滤、刷新、关闭模块、手机布局；异常时提供明确阻塞。
7. 对抗式审查是常规验证之外的独立阶段，由用户决定是否开启。
