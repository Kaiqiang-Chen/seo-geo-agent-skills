# 四类 2x Retina 归因图与交互式 HTML 学习看板详规

本参考文档细化 Step 4（归因图渲染与视觉盲检）和 Step 5（交互 HTML 看板与双端实测）的技术标准。

---

## 一、四类 2x Retina 归因图规范（Step 4）

### 1. 公共渲染底座
- **渲染管线**：用 Python 生成自包含 HTML + 内联 SVG，通过 Playwright Chromium 打开并按 `device_scale_factor=2` 截图输出 PNG（中间 HTML 放临时目录，不入 Git 仓库）。
- **标准画布**：CSS `1440 × 860 px` → 2x 输出 **`2880 × 1720 px` Retina PNG**。
- **视觉体系**：
  - 背景：深蓝径向渐变 `radial-gradient(circle at 20% 0%, #15294a 0%, #0b162a 55%, #081020 100%)`；
  - 字体栈：`"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Inter", sans-serif`；
  - 四色语义曲线（全套图表统一，绝不乱换色）：
    - 自然流量 ETV：`#ff5a5f`（实线 + 底部渐变填充）
    - 外链域 RD：`#e2e8f0`（虚线 `stroke-dasharray="7,5"`）
    - Top 10 词数：`#38bdf8`（点线 `stroke-dasharray="2,5"` 阶梯折线）
    - 实时跃迁/非月结外推点：`#fbbf24`（虚线 `stroke-dasharray="6,4"`，标签强制带 `*` 说明口径差异）

### 2. 四大类图表结构与适用目的

| 类别 | 文件命名规范 | 核心布局与设计要点 |
|---|---|---|
| **1. 全景对照图** | `00-overview-all-competitors.png` | 左侧主图展示中腰部/新锐站同时间轴 ETV 对比；**体量远超纵轴上限的老牌头部站放顶部独立虚线框（Legacy Callout Bar）**，防止压扁其余曲线；右侧附全量站核心指标紧凑排行表（标出我方高亮行与注水警告标签）。 |
| **2. 单站五步因果时间轴** | `01-<slug>.png` … `NN-<slug>.png` | 自上而下 4 区：① 顶栏标题 + 原型徽章 + 4 KPI（注册日 / 峰值或当前 ETV / RD / 品牌词占比）；② 五步还原卡片（①注册→②上线→③流量→④页面改版→★⑤SERP）；③ 三曲线相对增长 SVG（含高亮「起量窗口」半透明纵带、Wayback 改版里程碑、异常脉冲降噪标注）；④ 底部异常信号胶囊 + 一句话核心归因 + Top 主力获流页列表。 |
| **3. 停滞样本并列诊断** | `NN-stagnant-sites.png` | 2–3 列卡片并排展示停滞反面站；**强制锁定低量级纵轴上限（如 `max_etv = 10`）**放大曲线贴底停滞感，逐站列出注册时长、外链数、博客/专题页缺失诊断与共性反面结论。 |
| **4. SERP 演化与滞后验证** | `NN-serp-evolution-and-lag.png` | 左栏：由 `serp_summary.json` 动态渲染核心商业大词 Bump Chart（标注 Top 10 浅绿安全带，y 轴 Top 1 在上）+ 多核心词最新排名矩阵表；右栏：3–4 站「外链先涨 N 个月 → 排名跃升 → 流量爆发/失血」因果流程图；底栏：3 张 P0/P1 90 天破局行动卡。 |

### 3. 实战防遮挡排版四件套（避坑精华）
1. **顶部 Headroom 预留**：单站三曲线各自按区间最大值归一化后，**仅占用 SVG 绘图区 `86%` 高度**，顶部留 `14%` 缓冲带，防止峰值标注撞上里程碑文字。
2. **里程碑双行交错**：`milestones` 支持 `row: 0 | 1` 错开两层纵坐标（示例：`dot_y` 分别为 `pad_t + 4` / `pad_t + 22`，标签 `lbl_y` 分别为 `pad_t - 26` / `pad_t - 8`），并支持 `anchor`（`start|middle|end`）与水平微调 `dx`。
3. **右端终点防碰撞推开算法**：收集所有曲线最右端终点标签，按原始 `y` 坐标排序，强制相邻两标签满足 **`abs(cur_y - prev_y) >= 23px`**（全景多线图 `>= 20px`），若冲突则向下/向上微调并绘制细牵引线连接真实终点与文本。
4. **脉冲胶囊四方位避让**：降噪脉冲提示标签支持 `pulse_pos: "auto" | "below" | "below_low" | "left"`，避开曲线峰值与右侧终点文字。

### 4. 视觉盲检 Rubric（强制派轻量多模态模型/子代理分批执行）
生成 PNG 后，**严禁在主会话直接批量读取图片**；派轻量多模态模型/子代理（如 Gemini Flash / GPT-4o-mini 等）每次看 3–4 张图，按以下 6 项逐张给 `PASS / FAIL` 与精确修改坐标建议：
1. **无文字遮挡/重叠**：里程碑标签、峰值胶囊、脉冲注释、右侧终点文字互不压字、不压主曲线；
2. **无边界截断**：左右侧文本、底部主力页 URL、表格数字无被裁切或溢出画布；
3. **数字口径自洽**：顶部 KPI、五步卡片、曲线终点标签、底部归因与 `merged_summary.json` 完全一致（实时点是否带 `*` 说明）；
4. **除水分透明**：凡降噪站点均有空心圆点+原始脉冲数值标注；注水站/高品牌词站有清晰警戒标识；
5. **色彩与层级清晰**：深蓝背景下高对比可读，红（流量）/白虚（外链）/蓝点（Top10）语义全套一致；
6. **去硬编码无残留**：图表标题、页脚、案例文字均属当前调研赛道，无历史赛道残词。

---

## 二、交互式 HTML 学习看板规范（Step 5）

### 1. 定位与自包含策略
- **定位**：不是冷冰冰的数据堆砌，而是让团队打开浏览器 3 分钟就能看懂**「学什么、避什么、怎么超车」**的决策与抄作业工作台。
- **单文件结构**：HTML / CSS / JS / 结构化 JSON 数据全部内联写入单个 `index.html`，PNG 图表通过相对路径（如 `../screenshots/<run-dir>/`）引用，方便直接本地双击或托管静态预览。
- **数据解耦原则**：看板脚本应从 `merged_summary.json` + `serp_summary.json` + 人工/LLM 精编的 `insights.json` 动态组装渲染，避免把赛道文案和 SERP 排位写死在模板代码中。

### 2. 六大核心板块与交互设计
1. **Hero + 4 项顶层结论 KPI**：一眼交代调研站点规模、核心黑马标杆、最大避坑样本与我方破局窗口。
2. **一、竞品做得最好的 N 招（`LEARN_PLAYBOOK`）**：卡片栅格，每张卡含 `tag`（策略分类）、`title`、`who`（标杆站点）、`proof`（一手数据/快照证据）、`how`（我方落地动作高亮条）。
3. **二、千万别误学的真陷阱（`AVOID_TRAPS`）**：红框警戒卡，字段 `site`、`trap`（表面假象）、`fact`（除水分实测真相）、`lesson`（避坑原则）。
4. **三、全景对照与 SERP 演化**：双图 Banner，点击触发全屏 Modal 灯箱查看原图（支持 ESC 键、关闭按钮与点击遮罩退出）。
5. **四、全量站核心数据总表**：
   - 分组筛选按钮：`全部 (all)` / `新锐黑马 (benchmark)` / `老牌标杆 (legacy)` / `我方基线 (us)` / `停滞与注水 (trap/stagnant)`；
   - 点击表头支持按注册年份、峰值 ETV、当前 ETV、外链 RD、Top 10 词数、品牌词占比升降序切换；
   - 宽表包裹在 `.tbl-card { overflow-x: auto; }` 中，移动端局部横向滚动，绝不撑破整页。
6. **五、逐站深拆学习卡 + 六、90 天执行清单**：
   - 站点学习卡随筛选与排序实时联动，每卡展示原型徽章、核心指标、一句话定性、主力吸流 URL 列表、Top 非品牌关键词 Chip、可点击放大的时间轴缩略图；
   - 底部 3 张深色 P0/P1 行动卡，列出具体动作、目标页面/外链节奏与 90 天验收指标。

### 3. 核心 JSON Schema 规范
```json
{
  "LEARN_PLAYBOOK": [
    { "tag": "SEO 架构", "title": "...", "who": "fast-riser.example", "proof": "...", "how": "..." }
  ],
  "AVOID_TRAPS": [
    { "site": "suspected-trap.example", "trap": "...", "fact": "...", "lesson": "..." }
  ],
  "SITES": [
    {
      "domain": "fast-riser.example",
      "group": "benchmark",
      "badge": "纯非品牌黑马",
      "badge_type": "green",
      "reg": "2024-09",
      "peak_etv": 650,
      "now_etv": 650,
      "now_etv_txt": "650",
      "rd": 145,
      "top10": 182,
      "brand_pct": 0.0,
      "one_liner": "...",
      "img": "03-example.png",
      "learn": ["...", "..."],
      "top_pages": [["/collections/...", "ETV 210"]],
      "top_kws": ["keyword a (#2)", "keyword b (#4)"]
    }
  ]
}
```

### 4. Playwright 双端自动化实测门禁
在 `index.html` 生成后，必须通过本地 HTTP 或 `file://` 启动 Playwright Chromium 跑双端验收脚本：

| 验收维度 | 桌面端 (`1440×900`) | 移动端 (`390×844`) | 通过标准 |
|---|---|---|---|
| 运行报错 | 监听 `console(error)` & `pageerror` | 同左 | **0 条报错** |
| 图片完整性 | 遍历所有 `<img>` 检查 `complete && naturalWidth > 0` | 同左 | **100% 加载成功** |
| 布局不溢出 | `document.documentElement.scrollWidth <= window.innerWidth` | 同左（`@media (max-width: 960px)` 自动单列折叠） | **0 横向溢出** |
| 交互可用性 | 点击全部筛选 Tab、点击 2+ 表头排序、点开图灯箱并按 ESC 关闭 | 滑动验证卡片单列堆叠与表格容器内滚动 | **全部响应正确** |
| 视觉抽检 | 截取首屏 + 中段数据表 + 底部行动卡 | 截取首屏 + 站点学习卡 | 派轻量多模态模型/子代理复核 PASS |
