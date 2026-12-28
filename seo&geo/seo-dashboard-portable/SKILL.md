---
name: seo-dashboard-portable
description: >-
  创建或迁移可跨公司的 SEO & GEO 数据看板（v2），内置 A/B 分区 Scoreboard、品牌信任验证 vs 品牌导航拆分、多平台内容分发、GEO 多轮采样稳定度、外链高质过滤、关键词多期热力矩阵、GSC 直连与自动化日报门禁。
  Portable zero-dependency SEO & GEO dashboard (Node 22+) with GSC sync, A/B scoreboard, brand_nav vs brand_trust split, cannibalization detection, clean-backlink filter, keyword heatmap, and idempotent daily report gates.
---

# 可迁移 SEO & GEO 看板（v2）

交付一套**零 npm 依赖、开箱即跑**的独立 SEO / GEO 工作台，完整保留经过生产验证的口径防线、模块结构与行动闭环。模板不依赖任何特定公司的仓库、登录系统、数据库或第三方付费订阅，适用于 SaaS、独立站电商、工具站与内容站。

## 快速上手

1. 阅读 [迁移与模块覆盖表](references/migration.md)，了解各模块的数据源边界与验收标准。
2. 收集目标站点的域名、品牌词正则、信任验证词正则（可选）、目标市场/语言、页面路径规则及可用数据源权限；缺权限时先直接运行虚构演示，未接入模块自动标 `未接入` 不填 0。
3. 运行脚手架初始化独立工程（目标目录必须不存在，自动跳过任何旧快照、密钥或本地报告）：
   ```bash
   python3 scripts/scaffold.py \
     --dest /path/to/my-seo-dashboard \
     --company "YourBrand" \
     --domain brand.example \
     --brand-pattern "yourbrand|品牌名"
   ```
4. 在生成目录运行 `node server.mjs` 打开本机预览（内置浅/深主题切换、`? 口径速查`、关键词排名热力色阶、外链高质过滤）。按需修改 `company.json` 调整市场、页面路径分类与 `brandTrustPattern`。
5. 接入真实数据前阅读 [数据契约](references/data-contract.md)：
   - 已有 GSC 服务账号只读权限时，运行 `GSC_SERVICE_ACCOUNT_FILE=/secure/sa.json node sync-gsc.mjs` 自动拉取总量、查询、页面、**页面类型拆解**、**品牌导航 vs 品牌信任验证只读拆分**、每日趋势与**含多页分流检测的机会候选**；
   - 其他数据源（GA4 / PostHog / 订单库 / 外链 / 多平台分发 / GEO 探针）按统一快照契约写入独立适配器，`sync-gsc.mjs` 同步时会自动保留同域名下已接入的非 GSC 模块。
6. 运行 `node --test` 和 `node validate.mjs snapshot.json`，并在桌面/移动端实测筛选、排序、断源提示与口径说明。

## 核心口径红线（迁移不变项）

- **A/B 分区与跨口径标 `≈`**：顶层摘要区分「A 组：主动增长贡献（非品牌搜索 + 多平台分发 + 可选免费商品/应用列表［电商或应用商店适用］）」与「B 组：自然搜索全盘对账（非品牌 + 品牌导航 + 品牌信任验证 + 待归类）」。跨口径参考汇总必须标 `≈`，不得替代单一源原始总盘。
- **品牌信任验证只读拆分**：`reviews / legit / scam` 等购前口碑词从品牌词中只读拆出（`brand_trust` vs `brand_nav`），用于评估品牌信任防守，**绝不改变非品牌总计**；匿名查询差额也不得直接归非品牌。
- **缺失 ≠ 0，零基数不硬算环比**：每个模块保留独立窗口、对比窗口、时区、来源与完整性状态。未接入、未采集（如社媒平台内曝光）或行缺失一律保留 `null` 显示 `—`，严禁补 0；每日趋势通过 `pairedCompare` 按日期配对跳过缺失日计算环比。
- **外链质量与 DR 滞后**：DR 变动通常滞后 2–4 周，建议按月观察趋势；新增外链默认支持过滤 `nofollow` 与高垃圾分（如 `spamScore >= 60`）看有效高质 Dofollow 域。
- **GEO 口径分列**：AI 到站引荐（区分对话引用 vs 购物卡）、多轮独立采样稳定度（区分浏览器实测主口径 vs API 近似对照）与搜索引用分开展示，不把提及与到站人数画成同一漏斗。
- **机会与多页分流隔离**：保留异常与机会 Top 3 不凑数；自动过滤品牌词、Prompt 式超长口语问句、小样本与 28 天内刚改动的观察期页面，同时识别同 Query 下 `>= 2` 个页面各占 `>= 20%` 曝光的「多页分流（Cannibalization）」。
- **严格隔离与生产鉴权**：新工程绝不继承旧公司的凭据、接收群或业务目标。内置 `server.mjs` 仅绑定 `127.0.0.1` 作本机预览；**生产部署必须前置身份认证与权限白名单（如 OAuth / SSO / 反向代理鉴权），严禁公网无登录静态暴露经营与订单数据**。

## 自动化日报

生成或迁移每日/每周播报时读取 [日报规则](references/daily-report.md)。内置 `daily.mjs` 可基于同一快照生成结构化卡片草稿与 HTML 预览，`report-state.mjs` 提供按公司/日期/接收群的原子互斥幂等锁与回读状态机。演示命令：
`node daily.mjs --kind seo --input daily-demo.json --date 2026-09-15 --out reports/seo-demo`
