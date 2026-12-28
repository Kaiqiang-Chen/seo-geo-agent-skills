# SEO & GEO Agent Skills

一套经过海外独立站与 SaaS 增长实战打磨的 **SEO & GEO Agent Skills** 开源合集（已全量脱敏、跨行业通用，开箱即可直接运行脚本或接入常用 AI Agent）。

> 把 AI 写内容和做分析的随机性关进工程流程里，才是真正拉得开差距的地方。

---

## 目录一览（`seo&geo/`）

| Skill | 解决的核心问题 | 独特工程设计 | 附带可执行脚本 |
|---|---|---|---|
| [**`chatgpt-fanout`**](seo%26geo/chatgpt-fanout/SKILL.md) | 摸清 AI 后台到底把 1 个用户主问题拆成了哪几条真实搜索词 | 临时对话 + 强制「不个性化」+ 实时截流 SSE 原始 `search_model_queries`；区分候选池 vs 最终引用漏斗与 Shopping 卡片；支持离线重解析与单文件 HTML 报告 | `capture.mjs` / `parse-sse.mjs` / `summarize.mjs` / `test-fanout.mjs` |
| [**`keyword-topic-verdict`**](seo%26geo/keyword-topic-verdict/SKILL.md) | 写之前判断一批选题值不值得做、避免自家多篇文章互抢词 | 1 意图 = 1 主力页第 0 闸；先免费查 sitemap + 90 天 GSC 再受控付费；7 维度优先级打分给出「优化现有页 / 重写 / 新增 / 先研究」明确裁决 | 标准化提示与评估规范 |
| [**`geo-content-and-blind-review`**](seo%26geo/geo-content-and-blind-review/SKILL.md) | 解决 AI 写作爱吹牛、满篇 `we` 丢品牌名、被 AI 摘要截胡点击、把好页面改废 | 结论前置四原则（首表 ≤20%）+ 品牌名主语归因扫描 + 防 AI Overview 蚕食 + 确定性机械预检 + 异构模型冷启动只读 6 维盲审 + 28 天防回退锁 | `scripts/check_geo_precheck.py`（零依赖 Python CLI） |
| [**`guest-post-selection-and-audit`**](seo%26geo/guest-post-selection-and-audit/SKILL.md) | 筛选高质量垂类投稿媒体、避开高 DR 泛内容农场，并在文章上线后自动体检真实线上 HTML | 先盘缺口 Topic 再选站，六重洁净排雷（出链 `<5,000` / 自然流量 `≥30%` / 新页 `site:` 真收录 / 四档评级与选站清单模板）+ 上线后 6 维真实线上 HTML 自动体检 | `scripts/audit_backlink_html.py`（零依赖 Python CLI） |
| [**`seo-competitor-growth-timeline`**](seo%26geo/seo-competitor-growth-timeline/SKILL.md) | 拆解任意赛道竞品到底靠什么起量、谁是真增长谁是注水 | 免费轨（RDAP + Wayback CDX）与受控付费轨双轨采集 + 三层数据除水分（全库脉冲降噪 / 品牌词占比 / 寄生子域垃圾页排查）+ 2x 归因图与学习看板 | 通用配置与分层模板 JSON + 参考详规 |
| [**`seo-dashboard-portable`**](seo%26geo/seo-dashboard-portable/SKILL.md) | 快速搭起跨公司可迁移的 SEO & GEO 看板（v2）与自动化日报体系 | 零 npm 依赖纯 Node 22+；内置 A/B 分区 Scoreboard、品牌信任验证 vs 品牌导航只读拆分、页面类型拆解、多页分流识别、多平台分发、GEO 多轮采样稳定度、外链高质过滤、关键词热力色阶与幂等日报锁 | `scripts/scaffold.py` + 16 个完整模板文件含单测 |

---

## 前置依赖速查表

| Skill | 必装环境 | 可选外部账号 / 依赖 |
|---|---|---|
| `chatgpt-fanout` | Node.js 22+ | 离线解析/报告零额外依赖；实时采集需 Playwright + 已登录 ChatGPT 的浏览器 profile（设置 `CHROME_PROFILE_DIR`） |
| `keyword-topic-verdict` | 无（纯 Agent 规范） | Google Search Console；付费关键词/SERP API（DataForSEO / Semrush / Ahrefs 等，先报价再调） |
| `geo-content-and-blind-review` | Python 3.9+（标准库，零 `pip install`） | 机械预检零额外依赖；执行完整工作流的第 5 步异构盲审需准备第二家独立 AI 模型 |
| `guest-post-selection-and-audit` | Python 3.9+（标准库，零 `pip install`） | 选站阶段可配合常用 SEO 外链指标工具；上线 HTML 自动体检脚本零账号直接跑 |
| `seo-competitor-growth-timeline` | Python 3.9+ + Playwright（出图/看板验收） | 免费轨零账号；付费轨支持 DataForSEO 官方 API 或兼容聚合代理（先探针 + 预算上限） |
| `seo-dashboard-portable` | Node.js 22+ & Python 3.9+（零 `npm install`） | 演示模式零账号；接入真实 GSC 需 Google Cloud 服务账号只读 JSON |

---

## 快速上手

### 1. 按你使用的 AI Agent 工具安装

```bash
git clone https://github.com/Kaiqiang-Chen/seo-geo-agent-skills.git
cd seo-geo-agent-skills

# 以下使用 cp -Rn 避免覆盖你已有的同名 Skill 定制（如需更新已有同名目录，请先自行备份）
# Claude Code
mkdir -p ~/.claude/skills && cp -Rn "seo&geo/"* ~/.claude/skills/

# Codex / OpenClaw
mkdir -p ~/.agents/skills && cp -Rn "seo&geo/"* ~/.agents/skills/

# Antigravity
mkdir -p ~/.gemini/antigravity-cli/skills && cp -Rn "seo&geo/"* ~/.gemini/antigravity-cli/skills/

# Cursor（无原生 SKILL.md 加载器：直接将需要的 SKILL.md 作为上下文 @ 引用，或复制到项目 .cursor/rules/）
```

### 2. 直接运行内置零依赖脚本示例

```bash
# 1) GEO 稿件发布前机械预检（支持自定义 rules.json 与外链 HTTP 200 实测）
python3 "seo&geo/geo-content-and-blind-review/scripts/check_geo_precheck.py" \
  --file draft.md --brand "YourBrand"

# 2) 投稿/合作文章上线后 6 维真实线上 HTML 自动体检
python3 "seo&geo/guest-post-selection-and-audit/scripts/audit_backlink_html.py" \
  --url "https://publisher.example/post" \
  --brand-domain "brand.example" \
  --brand-name "YourBrand"

# 3) 生成跨公司可迁移 SEO / GEO 看板目录（可选 --timezone 指定业务时区，默认 UTC）
python3 "seo&geo/seo-dashboard-portable/scripts/scaffold.py" \
  --dest ./my-seo-dashboard \
  --company "YourBrand" \
  --domain brand.example \
  --brand-pattern "yourbrand" \
  --timezone "UTC"
```

### 3. 运行内置自动化测试

```bash
node "seo&geo/chatgpt-fanout/scripts/test-fanout.mjs"
cd "seo&geo/seo-dashboard-portable/assets/template" && node --test
```

---

## 免责与使用说明

- 所有 Skill 均遵循**只读调研优先、付费 API 先报价再执行、生产写入须人工当次确认**的安全边界。
- 仓库内所有示例域名、测试夹具均为虚构占位（`example.com` / `*.example`），不含任何真实公司业务数据、凭据或内部路径。
## 交流与联系

欢迎交流海外 SEO / GEO 实战、工具化工作流与独立站增长经验：

- **微信**：`KennethCh_`
- **X (Twitter)**：[@ken_ckq](https://x.com/ken_ckq)

<table>
  <tr>
    <td align="center">
      <img src="assets/wechat-qr.png" alt="WeChat QR Code (KennethCh_)" width="180" /><br />
      <strong>微信：KennethCh_</strong>
    </td>
    <td align="center">
      <img src="assets/x-qr.png" alt="X QR Code (@ken_ckq)" width="180" /><br />
      <strong>X：@ken_ckq</strong>
    </td>
  </tr>
</table>

## License

MIT
