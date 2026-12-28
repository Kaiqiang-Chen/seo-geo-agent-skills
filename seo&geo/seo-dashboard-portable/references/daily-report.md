# SEO / GTM（Go-To-Market 全渠道增长）日报迁移

> 注：本文中的 **GTM** 指 **Go-To-Market（全渠道增长日报）**，不是 Google Tag Manager。

本包封装生成、校验、预览、卡片结构与投递状态。**不会因为安装 Skill 就创建定时任务、上传图片或发送群消息。**新公司的发送目标、身份、渠道（`provider` 默认为 `"none"`）和定时安排都要重新配置，当前 `daily.delivery.enabled=false` 且 recipients 为空。

## 适配原则

本模块沉淀了一套经过生产验证的 SEO / GTM 日报固定模板与六阶段日更门禁流程。内置 `card.draft.json` 默认输出飞书 Card 2.0 交互卡片结构；使用 Slack、企业微信、Discord 或邮件的团队可直接消费同目录生成的 `audit.json` 与 `preview.html` 自行转换投递格式。迁移时统一采用“日报”口径，GTM 保留单张综合图和 2＋2＋1 结构；内容媒体（如 Medium/LinkedIn）归入内容媒体引荐，AI 助手直接引荐归入 GEO。

## 运行

从模板目录执行（目标输出目录必须不存在，保留每次审计记录）：

```
node daily.mjs --kind seo --input daily-demo.json --date 2026-09-15 --out reports/seo-demo
node daily.mjs --kind seo --input snapshot.json --date YYYY-MM-DD --out reports/seo-YYYY-MM-DD
```

GTM 模板需先由业务数据适配器按 `references/data-contract.md` 产出单日 `gtm-snapshot.json`，再生成日报：

```
node daily.mjs --kind gtm --input gtm-snapshot.json --date YYYY-MM-DD --out reports/gtm-YYYY-MM-DD
```

`--date` 是来源的**目标完整数据日**。日报标题为次日；排程的运行日和来源 UTC/PT 数据日要分别记录。换时区后由适配器确定完整桶，不能拿机器日期硬减一天。输出：

- `preview.html`：实际可打开的日报预览和独立截图区域。
- `card.draft.json`：固定结构的飞书 Card 2.0 草稿，img_key 为 null，不能发送。
- `audit.json`：来源日期、输入 SHA-256、门禁结果、完整行动证据、生成时间。
- 只有 live 数据门禁及图片验收通过后才产生 `card.json`。

既有 GSC 同步默认是 28 日快照，不能当日业务漏斗。日报允许 GSC 展示自己的最新完整窗口，但 `channels`、`landing` 或 GTM 业务模块必须是目标单日且对比前一日。仅接 GSC 时可以看 SEO 看板，无法据此编出包含业务转化的完整日报。

## SEO 冻结结构

卡片元素严格顺序：

`markdown → img → markdown → img → collapsible_panel → markdown → collapsible_panel → markdown`

1. 非品牌获客漏斗：首访归因 UV、注册、注册率及百分点、激活/付费。channels 在日报输入中必须只包含确认的非品牌代理口径/对应明确归属的人群，不能把全部自然搜索当真实非品牌。
2. 页面与搜索表现：窗口搜索落地 UV/注册/注册率；与首访 Cohort 区分；页面变化、Top10/其余、GSC 最新完整窗口与品牌/非品牌口径。
3. DR 与外链：DR、有效高 DR dofollow、引用域名、backlinks、24h/7d lost、原因与恢复建议、排名关键词及 Volume/KD 来源。

字段用数据契约的 columns/rows 扩展，未接入留占位，不自行删块。`visibility` 接 DR/数量，`backlinks` 接来源明细，`keywords` 接供应商排名；Lost 正文名单默认只列 DR≥40，底层保留全部证据。

Top10 按 UV DESC、page ASC；只用每位窗口用户唯一归属页面的完整列表，不能从各页独立 UV 相加推总量。两个折叠面板默认收起、blue-50、blue-100 边框、连续白底、透明行。异常/机会默认各 Top3、每类最多2项；完整优先级/证据/判断/动作/风险/验收/执行人保留 audit，卡片只展示精简页面与动作。最近改动 28天、非目标语言、小样本进入观察池；被 suppressedSources 排除的结论不能进入日报。

## GTM 冻结结构

- 核心结论：确定性事实，不把相关性写成渠道因果。
- 唯一综合图：最近7日 UV/注册趋势 + 全部原子渠道表。零渠道保留，原子渠道合计与总量核对，父级只展示不重复相加。报告数据源应传入可显示的渠道层级列。
- 2＋2＋1：漏斗质量 / 结构重点；非品牌 SEO / UGC与技术巡检；今天只做3件事，不足不凑。默认不写执行人。
- SEO 内先站内非品牌代理 Cohort，再GSC；付费订单由后端为准。投放可选模块必须保留窗口/币种一致的 CPA/CAC。
- Sitemap 日报默认只看最近7天新增URL；不因为日报扫描整个站。

## 数据与历史门禁

`company.daily` 可配置必需来源、允许滞后和读取有效期。必需模块必须 status=ok；单日模块窗口与上期严格匹配。GSC 与外链可以有独立来源日，但不得跨越允许滞后、冒称昨日。缺数据默认停发完整日报，保留 draft 和恢复方案。

GTM 另外验证数据水位、原子渠道 MECE、总览/渠道/归因一致性及历史回退已审计。适配器必须用事实证据给出 health，不能为了通过门禁设置 true：

- 注册骤降超过80%而UV跌幅不足50%，或注册小于此前至少4个同星期样本中位数60%时，先查数据异常。样本不足4个才退回前6日中位数。
- 聚合视图日期覆盖不代表账户/订单数据已完整；需要源数据水位跨过目标日且批次一致。
- 历史 PV/注册/激活/付费回退必须逐指标解释；默认凡出现未解释的历史指标回退一律停发完整日报并停在草稿排查。
- 发送前回读业务源；保留数值、批次ID、截止日、排除规则版本、历史差异审计引用。不能仅信本地状态文件。

## 图片与最终卡片

SEO 图取预览中 `#daily-funnel`、`#daily-landing` 元素；GTM 取 `#daily-composite` 元素。使用当前环境允许的浏览器元素截图工具，100%缩放，不夹导航；缺元素截图能力时停在草稿，不拿整页图冒充。PNG 必须逐图检查中文字形、表头、日期、单位、裁切；之后通过已授权飞书接口上传。

图片 manifest 示例（字段值必须来自本轮，不填演示 key）：

```
{
  "companyDomain":"new-company.example", "kind":"seo", "dataDate":"YYYY-MM-DD",
  "snapshotHash":"audit.json 中的 SHA-256",
  "images": {
    "funnel":{"path":"/absolute/funnel.png","sha256":"实际哈希","imageKey":"实际上传返回值","visualVerified":true,"captureType":"element","elementId":"daily-funnel"},
    "landing":{"path":"/absolute/landing.png","sha256":"实际哈希","imageKey":"实际上传返回值","visualVerified":true,"captureType":"element","elementId":"daily-landing"}
  }
}
```

GTM 只放 composite。用新的输出目录再次运行 daily.mjs 并加 `--media manifest.json`。门禁验证域名/种类/数据日/输入哈希、PNG签名与哈希、人工视觉验收标记、对应元素及唯一新img_key。视觉标记只能由实际看图的 Agent/人写，程序不能验证中文是否可读。最终卡片需在新公司飞书测试群经授权实测；本包未执行真实上传/发送。

## 投递与补偿

按团队实际协作渠道接入授权 CLI/API（如 Slack、邮件、企业微信或飞书；若接飞书需在目标环境单独配置全新应用凭据与群目标，不复用其他环境配置）。仅在用户明确要求发送或已批准定时任务覆盖该目标时发送。

`report-state.mjs` 提供 claim / verifyReceipt：身份键为公司域名×日报种类×数据日×接收群，**不包含快照hash**，避免数据变化引发同日报重复发送。相同身份同时只能claim一次；状态sending/失败不确定时先查目标群，不盲目重发。

发送后读取目标消息，核对群、interactive、日期、完整组件顺序、图key、链接和deleted=false；对规范化后的完整卡片 JSON（与 `daily.mjs` 生成 `audit.cardHash` 时一致，即 `JSON.stringify(card)`）计算 SHA-256，与 `audit.cardHash` 一致后，才能提供 `readbackVerified=true` 的 receipt。一群成功另一群失败时只补缺失群。只收到send成功响应不算完成。

新建排程默认关闭。授权迁移排程后，先检查现有任务防重复，再用当前平台自动化工具创建/更新；执行工作目录按用户当前项目约定。运行步骤：preflight（查目标群/锁）→ collect（逐源）→ validate → dashboard_verified → render/images → delivery_verified。每阶段记录同日证据hash；重启从首个未完成且证据仍有效的阶段继续。定时补偿有界重试（每次瞬时失败最多3次）；当天一条健康告警按已授权对象发送；不跨日复用旧图、key、结论或完成状态。
