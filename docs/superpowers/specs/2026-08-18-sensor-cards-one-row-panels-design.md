# 传感器卡片一排化与分区面板堆叠 — 设计文档

日期：2026-08-18
状态：已获用户批准

## 背景与目标

用户两点需求：

1. 六个传感器数据卡片缩小一点，放在一排（宽屏下）
2. 未来要在此下方添加其他监测数据与设备控制组件（如排气扇、日光灯开关）——要求代码解耦，后续易扩展

布局结构参考开源社区主流做法：传感器仪表盘紧凑一排放顶部是共性；分区方面，成熟项目普遍采用「分区行/分组」（Node-RED dashboard group、Grafana row、Home Assistant sections），ThingsBoard 则整体网格平铺。结合用户「之后还要加控制组件」的诉求，选定**分区面板堆叠**结构。

## 已确认的决策

| 决策点 | 选择 | 理由 |
|---|---|---|
| 布局结构 | 分区面板堆叠（方案一：面板组件化） | 开源社区验证的主流形态；每类内容一个面板，加新面板零冲突 |
| 卡片内容 | 全保留整体缩小（仪表盘 175px→120px，文字同步缩小） | 用户选择；24h 均/最高/最低统计保留 |
| 响应式 | ≥1280px 固定 6 列一排；768–1280px `auto-fit` 自动回落 3/2 列；≤768px 单列 | 用户选择；沿用现有断点体系 |
| JS 改动 | 零改动 | 卡片仍用 `.card` 类与现有元素 ID（main.js 仅绑定 `.card`）；`.grid` 仅在 CSS 中被引用 |
| 未来组件接入 | 通用面板三件套 + 添加规范写入 CLAUDE.md | 用户要求解耦、易添加；不做 JS 组件注册机制（YAGNI） |
| 版本号 | dashboard.css `v=2.4.0 → 2.5.0` | 遵循项目统一 cache-busting 惯例；main.js 不动（保持 v=2.3.0） |

## 改动明细

### 1. dashboard.html

- 「Cards Grid」区（现 121-122 行 `.grid` 容器）改为面板结构：

  ```html
  <section class="panel" role="region" aria-labelledby="sensor-panel-title">
      <div class="panel-header">
          <h2 id="sensor-panel-title">传感器监测</h2>
      </div>
      <div class="panel-body sensor-grid">
          <!-- 六张卡片 DOM 原样保留（id/data-type/aria 不变） -->
      </div>
  </section>
  ```

- 六张卡片 DOM 完全不动（`#phCard` 等 ID、`data-type`、`aria-label` 均保留），保证 JS 零改动。

### 2. dashboard.css

- 删除 `.grid` 三条规则（现 536-545 行主规则、1636 行 ≤1200px、1692 行 ≤768px），新增通用面板三件套（§5 传感器卡片网格区重构为「面板与卡片」）：

  - `.panel`：白底、圆角 16px、发丝线边框、外边距——外观自原 `.grid` 迁移（`background: #FFFFFF; border-radius: 16px`），但不再 `flex-grow: 1` 撑满
  - `.panel-header`：面板标题区（`h2` 字号/颜色/下边距规范，与卡片 h3 形成层级）
  - `.panel-body`：面板内容区；`.sensor-grid` 为传感器面板专属网格

- `.sensor-grid` 网格与断点：
  - 默认（≥1280px）：`grid-template-columns: repeat(6, 1fr); gap: 12px;`
  - 768–1280px：`repeat(auto-fit, minmax(190px, 1fr))` 自动回落 3/2 列
  - ≤768px：`grid-template-columns: 1fr; gap: 14px;`（继承现移动端规则）
- 卡片紧凑化（现行 → 目标值，按仪表盘 175→120 的约 69% 比例缩放）：
  - `.gauge-svg` 175px → 120px
  - `.card` padding 18px → 14px
  - `.card-header h3` 15.5px → 14px
  - `.sensor-icon` 40px → 32px
  - `.value` 33px → 26px；`.unit` 12px → 10px
  - `.status-badge` 12px → 11px；`.range-hint` 11.5px → 10.5px
  - `.stat-label` 11px → 10px；`.stat-val` 14px → 12.5px
  - 移除 ≤1024px 的 gauge 150px 规则与 `.value` 28px 覆盖，并入新断点体系
- `.main-content` 从「内容撑满不滚动」改为「面板纵向堆叠 + 整体可滚」：`overflow-y: auto`，面板间 `gap` 间距；为将来多面板留出空间

### 3. CLAUDE.md

- 「Data Flow」第 3 条与目录结构中 frontend 描述更新：主内容区 = 分区面板堆叠（首个面板：传感器监测，六卡一排）
- 新增「添加新面板/组件约定」：新面板 = `<section class="panel">` + 专属 body 网格类 + §5 追加少量专属 CSS；新交互 = 新 JS 模块由 main.js 初始化；不修改现有模块

## 解耦与未来扩展约定

- **新监测面板**（其他监测数据）：新增一段 `<section class="panel">`，body 内用自身网格类排卡片/图表；通用外观零改动
- **设备控制面板**（排气扇/日光灯等）：同上；开关卡片形态为 图标 + 名称 + 拨动开关（参考开源惯例），控制交互放新 JS 模块（如 `controls.js`），由 main.js 初始化
- 面板间、面板与卡片间样式边界清晰：通用（`.panel*`）与专属（`.sensor-grid`/`.card`/未来 `.control-card`）分层，互不复用内层类名

## 修订记录

- 2026-08-19（用户验收反馈）：「多面板堆叠」调整为「单一白色大板内部分区」——白板恢复 `flex-grow: 1` 撑满剩余高度（与旧 `.grid` 一致），未来设备控制（补光灯等）组件追加在同一大板内的新分区（`.panel-header` + `.panel-body` 成对）；修复 `.main-header::before` 越界（`right: -24px → -16px`）在 `.main-content` 新增 `overflow` 后产生的横向滚动条；dashboard.css `v=2.5.0 → 2.6.0`

## 验证

- 手动验证（无自动化前端测试体系）：
  - 宽屏（≥1280px）六卡一排、卡片紧凑且内容完整
  - 窗口缩到 1280/1024/768 以下断点回落正常（3/2 列 → 单列）
  - SSE 实时更新、点击卡片打开趋势弹窗、刷新/导出按钮正常（JS 未改，回归确认）
  - 面板超高时主内容区可滚动
