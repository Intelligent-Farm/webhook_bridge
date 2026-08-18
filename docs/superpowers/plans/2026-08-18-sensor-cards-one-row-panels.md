# 传感器卡片一排化与分区面板堆叠 — 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 六个传感器卡片缩小并在宽屏一排放置，主内容区改造为「分区面板堆叠」结构，为未来设备控制/其他监测面板预留可复用、解耦的扩展机制。

**Architecture:** 纯 HTML/CSS 改动。通用面板三件套（`.panel`/`.panel-header`/`.panel-body`）+ 传感器专属网格 `.sensor-grid`（≥1280px 六列一排，窄屏 auto-fit 回落）。卡片 DOM 与 JS 零改动。

**Tech Stack:** Flask 渲染模板 + 原生 CSS（无构建步骤、无 JS 改动、无测试框架）。

**测试说明（计划级约定）：** 本仓库无任何前端自动化测试设施，本次为纯 CSS/HTML 变更——引入测试框架违背 YAGNI。所有任务的「验证」步骤 = 启动 Flask 后在浏览器手动检查（具体检查项见各任务 Verify 步骤；Task 6 为全量回归清单）。

## Global Constraints

- **卡片 DOM 不得改动**（`id`/`data-type`/`aria-*` 全保留）→ JS 零改动（main.js 仅绑定 `.card` 类与元素 ID）
- **JS 零改动**：main.js 保持 `v=2.3.0` 不 bump；仅 dashboard.css `v=2.4.0 → 2.5.0`（dashboard.html 第 12 行）
- **断点**（spec 已确认）：默认 `repeat(6, 1fr)`；`@media (max-width: 1280px)` → `repeat(auto-fit, minmax(190px, 1fr))`；`@media (max-width: 768px)` → 单列
- **紧凑化目标值**（spec 已确认）：`.gauge-svg` 175→120px；`.card` padding 18→14px；`.card-header h3` 15.5→14px；`.sensor-icon` 40→32px；`.value` 33→26px；`.unit` 12→10px；`.status-badge` 12→11px；`.range-hint` 11.5→10.5px；`.stat-label` 11→10px；`.stat-val` 14→12.5px；移除 ≤1024px 的 gauge 150px 与 value 28px 覆盖
- **配色一律 `var()` 令牌**（base.css `:root`），不新增硬编码颜色
- **主内容区滚动**：`.main-content` 增加 `max-height: calc(100vh - 8px); overflow-y: auto;`（面板超高时内部滚动，侧栏 sticky 不受影响）
- **提交警告**：工作区存在上一批「弹窗宽度统一」未提交修改，且涉及同一批文件（dashboard.html、dashboard.css、CLAUDE.md）。每次提交仅 `git add` 本任务列出的文件路径——若上一批尚未提交，其改动会随本任务的文件一并入库；如需分开，先请用户提交上一批
- **行号参考**：以下行号基于当前工作区文件状态（含上一批未提交修改），执行时以 `old_string` 精确匹配为准，行号漂移无碍

---

### Task 1: dashboard.html — 面板结构改造 + 版本号

**Files:**
- Modify: `frontend/templates/dashboard.html`（第 12、121-122、393 行区域）

**Interfaces:**
- Produces: HTML 结构 `.panel > .panel-header + .panel-body.sensor-grid`（Task 2 的 CSS 三件套依赖此结构）；`#sensor-panel-title` 供 `aria-labelledby` 引用；CSS 引用 `?v=2.5.0`

- [ ] **Step 1: 替换网格容器开头（现 121-122 行）**

`old_string`：
```html
            <!-- Cards Grid -->
            <div class="grid" role="region" aria-label="传感器监控卡片区">
```
`new_string`：
```html
            <!-- 分区面板:传感器监测(六卡一排;未来面板复用 .panel 三件套) -->
            <section class="panel" role="region" aria-labelledby="sensor-panel-title">
                <div class="panel-header">
                    <h2 id="sensor-panel-title">传感器监测</h2>
                </div>
                <div class="panel-body sensor-grid">
```

- [ ] **Step 2: 替换网格容器结尾（现 392-395 行）**

`old_string`：
```html
                </section>
            </div>

        </main>
```
`new_string`：
```html
                </section>
                </div>
            </section>

        </main>
```
（注意：`old_string` 含尾部空行与 `</main>`，保证唯一匹配最后一张卡片后的收尾，而非中间卡片的 `</section>`。）

- [ ] **Step 3: dashboard.css 版本号 bump（第 12 行）**

`old_string`：`filename='css/dashboard.css') }}?v=2.4.0"`
`new_string`：`filename='css/dashboard.css') }}?v=2.5.0"`
（base.css 行不动；main.js 行不动。）

- [ ] **Step 4: 验证**

运行：`cd backend && python app.py`
检查：浏览器打开 `http://localhost:5000/dashboard`，DevTools Elements 面板确认六张卡片嵌套于 `section.panel > div.panel-body.sensor-grid`；页面无 Jinja 报错；Network 面板确认 `dashboard.css?v=2.5.0` 返回 200（CSS 尚未改，样式暂未变化属正常）。

- [ ] **Step 5: 提交**

```bash
git add frontend/templates/dashboard.html
git commit -m "feat: 传感器卡片区改为分区面板结构(六卡容器),dashboard.css v=2.5.0"
```

---

### Task 2: dashboard.css — 面板三件套 + 传感器网格 + 主内容区滚动

**Files:**
- Modify: `frontend/static/css/dashboard.css`（274-286 行 `.main-content`；535-545 行 `.grid`）

**Interfaces:**
- Consumes: Task 1 的 `.panel`/`.panel-header`/`.panel-body.sensor-grid` 结构
- Produces: `.panel`/`.panel-header h2`/`.panel-body`/`.sensor-grid` 样式，供 Task 4 断点与未来面板复用；`.main-content` 内部滚动容器

- [ ] **Step 1: `.main-content` 改为纵向堆叠 + 内部滚动（现 274-286 行）**

`old_string`：
```css
/* 主内容区:透明容器;白色卡片由 .grid 承担(顶边与顶栏底边重合,顶角圆角向外突出) */
.main-content {
    flex: 1;
    min-width: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0;
    background: transparent;
    margin-right: 8px;
    margin-bottom: 8px;
    min-height: calc(100vh - 8px);
}
```
`new_string`：
```css
/* 主内容区:透明容器;纵向堆叠面板(面板超高时内部滚动,侧栏 sticky 不受影响) */
.main-content {
    flex: 1;
    min-width: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    background: transparent;
    margin-right: 8px;
    margin-bottom: 8px;
    min-height: calc(100vh - 8px);
    max-height: calc(100vh - 8px);
    overflow-y: auto;
}
```

- [ ] **Step 2: `.grid` 替换为面板三件套 + `.sensor-grid`（现 535-545 行）**

`old_string`：
```css
/* ── 5. 传感器卡片网格 ───────────────────────────────────────────────── */
.grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(296px, 1fr));
    gap: 20px;
    /* 白卡片:从顶栏底边起,四角圆角;左右超出内缩顶栏,顶角圆角向外突出 */
    background: #FFFFFF;
    border-radius: 16px;
    flex-grow: 1;
    padding: 22px 26px;
}
```
`new_string`：
```css
/* ── 5. 分区面板与传感器卡片 ─────────────────────────────────────────── */
/* 通用面板三件套:白底圆角,主内容区纵向堆叠;未来设备控制/监测面板直接复用 */
.panel {
    background: #FFFFFF;
    border-radius: 16px;
    padding: 18px 22px;
    flex-shrink: 0;
}

.panel-header {
    margin-bottom: 14px;
}

.panel-header h2 {
    font-size: 17px;
    font-weight: 800;
    color: var(--ink-900);
    letter-spacing: 0.3px;
}

.panel-body { min-width: 0; }

/* 传感器面板专属网格:宽屏一排六卡;窄屏回落见 §17 响应式 */
.sensor-grid {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 12px;
}
```

- [ ] **Step 3: 验证**

检查：刷新 `/dashboard`——白色面板内出现「传感器监测」标题；六张卡片应已呈一排（网格已生效，卡片尚未紧凑化，内容可能偏挤，属预期中间态）；DevTools 确认 `.main-content` 计算样式 `overflow-y: auto`。

- [ ] **Step 4: 提交**

```bash
git add frontend/static/css/dashboard.css
git commit -m "feat: 面板三件套(.panel/.panel-header/.panel-body)与.sensor-grid六列网格,主内容区改为面板堆叠+内部滚动"
```

---

### Task 3: dashboard.css — 卡片紧凑化（全部目标值）

**Files:**
- Modify: `frontend/static/css/dashboard.css`（§5 卡片区各规则）

**Interfaces:**
- Consumes: Task 2 的 `.sensor-grid`
- Produces: 紧凑卡片视觉（数值见 Global Constraints），无新类名

- [ ] **Step 1: `.card` 与 `.card-header` 收紧**

三处 `old_string` → `new_string`：

```css
    padding: 18px;
```
（`.card` 块内，现 551 行）→
```css
    padding: 14px;
```

```css
.card-header {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 10px;
}
```
→
```css
.card-header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
}
```

```css
    font-size: 15.5px;
    font-weight: 700;
    color: var(--ink-900);
}
```
（`.card-header h3` 块内，现 626-630 行；`old_string` 前两行保证与 h3 块唯一匹配）→
```css
    font-size: 14px;
    font-weight: 700;
    color: var(--ink-900);
}
```

- [ ] **Step 2: `.sensor-icon` 缩小（现 610-613 行）**

```css
    width: 40px;
    height: 40px;
    border-radius: 12px;
```
→
```css
    width: 32px;
    height: 32px;
    border-radius: 10px;
```

- [ ] **Step 3: 仪表盘缩小**

```css
.gauge-area {
    display: flex;
    justify-content: center;
    padding: 4px 0 10px;
}
```
→
```css
.gauge-area {
    display: flex;
    justify-content: center;
    padding: 2px 0 8px;
}
```

```css
.gauge-svg {
    width: 175px;
    height: 175px;
    display: block;
}
```
→
```css
.gauge-svg {
    width: 120px;
    height: 120px;
    display: block;
}
```

- [ ] **Step 4: 数值与单位字号**

```css
.value {
    font-size: 33px;
```
→
```css
.value {
    font-size: 26px;
```

```css
.unit {
    font-size: 12px;
```
→
```css
.unit {
    font-size: 10px;
```

- [ ] **Step 5: 状态行与统计胶囊**

```css
.status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
}
```
→
```css
.status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
}
```

```css
.status-badge {
    padding: 4px 12px;
    border-radius: 999px;
    font-size: 12px;
```
→
```css
.status-badge {
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 11px;
```

```css
.range-hint {
    font-size: 11.5px;
```
→
```css
.range-hint {
    font-size: 10.5px;
```

```css
.daily-stats {
    display: flex;
    gap: 8px;
}
```
→
```css
.daily-stats {
    display: flex;
    gap: 6px;
}
```

```css
    padding: 8px 4px;
```
（`.stat-pill` 块内，现 739 行）→
```css
    padding: 6px 4px;
```

```css
.stat-label { font-size: 11px; color: var(--ink-500); }
.stat-val { font-size: 14px; font-weight: 700; color: var(--ink-900); }
```
→
```css
.stat-label { font-size: 10px; color: var(--ink-500); }
.stat-val { font-size: 12.5px; font-weight: 700; color: var(--ink-900); }
```

- [ ] **Step 6: 验证**

检查：宽屏（≥1280px 窗口）下六卡一排、间距 12px；每张卡片内容完整（图标+标题、仪表盘 120px、数值+单位、状态徽章、24h均/最高/最低）；仪表环填充与数值无错位；SSE 数据推送时数值跳动正常（可同时运行 `python backend/test_mqtt.py` 观察）。

- [ ] **Step 7: 提交**

```bash
git add frontend/static/css/dashboard.css
git commit -m "style: 传感器卡片紧凑化(gauge 175→120px,文字/间距按比例缩小)"
```

---

### Task 4: dashboard.css — 响应式断点体系

**Files:**
- Modify: `frontend/static/css/dashboard.css`（§17 响应式，1634-1646 与 1692 行区域）

**Interfaces:**
- Consumes: Task 2 的 `.sensor-grid`、Task 3 的紧凑尺寸
- Produces: 1280/768 两级断点；1200 块中 `.grid` 残留清除；1024 块过时覆盖清除

- [ ] **Step 1: 新增 ≤1280px 断点，并清理 ≤1200px 块中的 `.grid` 行（现 1634-1639 行）**

`old_string`：
```css
/* ── 17. 响应式 ──────────────────────────────────────────────────────── */
@media (max-width: 1200px) {
    .grid { grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); }
    .summary-glance-row { gap: 8px; }
    .glance-pill { padding: 7px 11px; }
}
```
`new_string`：
```css
/* ── 17. 响应式 ──────────────────────────────────────────────────────── */
@media (max-width: 1280px) {
    /* 传感器网格:窄屏回落,单卡最小 190px(自动 3/2 列) */
    .sensor-grid { grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); }
}

@media (max-width: 1200px) {
    .summary-glance-row { gap: 8px; }
    .glance-pill { padding: 7px 11px; }
}
```

- [ ] **Step 2: ≤1024px 块移除过时覆盖（现 1641-1646 行）**

`old_string`：
```css
@media (max-width: 1024px) {
    .sidebar { width: 220px; padding: 20px 14px; }
    .main-header { flex-direction: column; align-items: flex-start; }
    .gauge-svg { width: 150px; height: 150px; }
    .value { font-size: 28px; }
}
```
`new_string`：
```css
@media (max-width: 1024px) {
    .sidebar { width: 220px; padding: 20px 14px; }
    .main-header { flex-direction: column; align-items: flex-start; }
}
```

- [ ] **Step 3: ≤768px 块 `.grid` 行替换为面板/网格移动端规则（现 1692 行）**

`old_string`：`    .grid { grid-template-columns: 1fr; padding: 14px; gap: 14px; }`
`new_string`：
```css
    .panel { padding: 14px; }
    .sensor-grid { grid-template-columns: 1fr; gap: 14px; }
```

- [ ] **Step 4: 验证**

检查（DevTools 响应式模式拖动窗口宽度）：
- ≥1280px：六列一排
- 1100px 左右：单卡 ≥190px，自动回落（约 4/3 列）
- 900px 左右：约 3/2 列
- ≤768px：单列堆叠，面板内边距 14px，仪表盘仍 120px（不再有 150px 中间档）
- 侧栏 sticky、顶栏折行等既有行为无回归

- [ ] **Step 5: 提交**

```bash
git add frontend/static/css/dashboard.css
git commit -m "fix: 传感器网格断点重构(≥1280六列/≤1280 auto-fit回落/≤768单列),清理过时gauge覆盖"
```

---

### Task 5: CLAUDE.md — 面板结构说明与扩展约定

**Files:**
- Modify: `CLAUDE.md`（Directory Structure 的 dashboard.css 行；Data Flow 第 3 条；新增「前端扩展约定」小节）

**Interfaces:**
- Produces: 未来添加面板/组件的书面约定（新面板复用 `.panel` 三件套；新交互走新 JS 模块由 main.js 初始化）

- [ ] **Step 1: Directory Structure 中 dashboard.css 描述更新**

`old_string`：`│       └── css/dashboard.css # 仪表盘专属（原 §3–§19 其余部分；须晚于 base.css 加载）`
`new_string`：`│       └── css/dashboard.css # 仪表盘专属（§5 分区面板 .panel 三件套 + 传感器卡片；须晚于 base.css 加载）`

- [ ] **Step 2: Data Flow 第 3 条追加面板布局说明**

`old_string`：
```
  - 趋势/日志/设置三弹窗尺寸统一（94vw × 94vh 固定，图表/终端/设置主体 flex 填充）；用户设置入口在头像下拉框（打开设置弹窗），齿轮按钮为系统设置占位
```
`new_string`：
```
  - 趋势/日志/设置三弹窗尺寸统一（94vw × 94vh 固定，图表/终端/设置主体 flex 填充）；用户设置入口在头像下拉框（打开设置弹窗），齿轮按钮为系统设置占位
  - 主内容区为分区面板堆叠（通用 .panel/.panel-header/.panel-body）；首个面板「传感器监测」六卡一排（≥1280px 固定 6 列，≤1280px auto-fit 回落，≤768px 单列），卡片为紧凑尺寸（gauge 120px）；面板超高时主内容区内部滚动
```

- [ ] **Step 3: 新增「前端扩展约定」小节（追加到 Frontend Tech Stack 小节之后）**

在该小节末尾（`window.*`，JS 模块读取` 一行之后）追加：

```markdown

### 前端扩展约定（添加新面板/组件）

- 新面板（如设备控制、其他监测）= `<section class="panel">` + `.panel-header` 标题 + `.panel-body` 内放专属网格类（如 `.control-grid`）；通用外观零改动，专属样式追加在 dashboard.css §5
- 新交互 = 新 JS 模块（`js/dashboard/xxx.js`），由 main.js 初始化，不修改现有模块；卡片类组件继续沿用 `.card` 类与 `data-type` 机制
- 新增静态资源须携带 `?v=` cache-busting 版本号并同步更新 CLAUDE.md
```

- [ ] **Step 4: 验证**

检查：`git diff CLAUDE.md` 审阅三处改动上下文准确、无破坏性误改（注意本文件含上一批未提交修改，diff 会混在一起，只确认本任务三处 `old_string` 已按预期落位）。

- [ ] **Step 5: 提交**

```bash
git add CLAUDE.md
git commit -m "docs: 记录分区面板结构、传感器一排断点与前端扩展约定"
```

---

### Task 6: 全量手动回归

**Files:** 无（验证任务）

**Interfaces:**
- Consumes: Task 1-5 全部产物

- [ ] **Step 1: 启动前后端**

```bash
cd backend && python app.py          # 终端 A
python backend/test_mqtt.py          # 终端 B（模拟传感器数据推送）
```

- [ ] **Step 2: 逐项检查**

| 检查项 | 预期 |
|---|---|
| 宽屏（≥1280px）| 「传感器监测」面板内六卡一排，卡片紧凑、内容完整 |
| 仪表盘 | 120px 圆环，填充比例正确、颜色随状态变绿/琥珀/红 |
| SSE 实时 | test_mqtt 推送时数值/仪表环实时跳动，心跳药丸正常 |
| 点击卡片 | 打开对应指标的趋势弹窗（94vw），无 JS 报错 |
| 刷新/导出按钮 | 功能正常 |
| 断点 | 窗口缩至 <1280 / <768 逐级回落（3/2 列 → 单列） |
| 滚动 | DevTools 给 `.panel` 临时加 `height: 200vh` 后主内容区内部滚动、侧栏 sticky 不动（验完还原） |
| 弹窗/设置/头像下拉 | 上一批「弹窗宽度统一」功能无回归 |

- [ ] **Step 3: 收尾**

```bash
git status   # 确认无本任务遗漏的未提交文件；上一批未提交修改按用户意愿处理
```

---

## Self-Review 记录

- **Spec 覆盖**：面板结构（Task 1+2）、紧凑化数值（Task 3）、断点（Task 4）、CLAUDE.md 约定（Task 5）、spec 验证清单（Task 6）✅
- **占位符**：无 TBD/TODO；所有步骤含精确 `old_string`/`new_string` ✅
- **一致性**：类名 `.panel`/`.panel-header`/`.panel-body`/`.sensor-grid` 在 HTML（Task 1）与 CSS（Task 2/4）间一致；断点 1280/768 与 spec 决策表一致；版本号 v=2.5.0 与 spec 一致 ✅
