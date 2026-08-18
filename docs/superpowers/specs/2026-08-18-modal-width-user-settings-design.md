# 弹窗宽度统一与用户设置入口重构 — 设计文档

日期：2026-08-18
状态：已获用户批准

## 背景与目标

用户三点需求：

1. 历史趋势分析弹窗加宽（当前 `1100px` 上限，要求按屏宽自适应，不要固定 px）
2. 设置弹窗与日志弹窗的宽度统一为趋势分析弹窗的大小（「大小」按宽度理解，高度保持各自内容规则）
3. 「用户设置」放入头像下拉框（仅入口菜单，表单仍留在设置弹窗）；顶部齿轮按钮保留，未来作为系统设置入口，当前点击为占位提示

布局方案参考开源生态主流做法：头像下拉 = 用户信息头部 + 设置类入口 + 底部退出登录（ruixenui account-menu、elizaOS user-menu 等）；宽弹窗 + 小表单采用「左导航 + 右内容」GitHub 设置页风格（shadcn Settings blocks 同款），右栏表单居中窄幅（Ant Design 宽容器窄表单惯例）。

## 已确认的决策

| 决策点 | 选择 | 理由 |
|---|---|---|
| 加宽方式 | `max-width: 94vw` 按屏宽自适应，不设固定 px | 用户明确选择；遮罩 24px 边距 + 3vw 余量，任意分辨率自适应 |
| 统一范围 | 三弹窗（chart/log/settings）尺寸统一 94vw × 94vh 固定；高度由主体区 flex 填充（图表、终端、设置布局均 `flex: 1`） | 用户验证后追加要求「高度增加并固定在 94vh」；桌面/移动端 `max-height` 保留为短屏防溢出兜底 |
| 下拉形态 | 仅「用户设置」入口菜单项，点击打开设置弹窗（默认用户信息页） | 表单嵌下拉框过宽且悬停/失焦易误关，不符合开源惯例 |
| 齿轮按钮 | 保留，点击 `showToast('提示', '系统设置开发中，敬请期待', 'info')` 占位 | 未来作为系统设置入口 |
| 设置弹窗布局 | 左导航（用户信息/修改密码）+ 右内容（表单内芯 480px 居中） | GitHub 设置页风格，信息层级清晰，后续系统设置项可扩展 |
| 模块解耦 | chrome.js 与 settings.js 互不引用；`userSettingsEntry` 绑定放 main.js（唯一组合根），由它调用 `closeUserMenu()` + `openSettingsModal()` | 用户要求注意解耦；main.js 已是全部浮层的接线点 |
| 版本号 | dashboard.css `v=2.3.0 → 2.4.0`；main.js `v=2.2.0 → 2.3.0` | 遵循项目统一 cache-busting 惯例 |

## 改动明细

### 1. dashboard.css

- 删除三条分体规则（现 761-763 行）：

  ```css
  #chartModal .modal-content   { max-width: 1100px; }
  #logModal .modal-content     { max-width: 960px; }
  #settingsModal .modal-content { max-width: 560px; }
  ```

  合并为一条统一规则：

  ```css
  #chartModal .modal-content,
  #logModal .modal-content,
  #settingsModal .modal-content { max-width: 94vw; height: 94vh; }
  ```

- 高度填充：`.modal-body` 改为 flex 纵列容器；`.chart-container`（原 `height: min(60vh,540px)`）、`.log-terminal`（原 `min(52vh,440px)`）、`.settings-layout` 均改 `flex: 1` 填满 94vh 弹窗剩余高度；桌面/移动端原有 `max-height` 规则保留为短屏防溢出兜底
- §9 设置弹窗重构：删除 `.settings-tabs` / `.tab-btn` 水平胶囊规则，新增：
  - `.settings-layout`（flex 两栏，撑满弹窗）
  - `.settings-nav`（约 180px、右侧发丝线、垂直导航）
  - `.settings-nav-btn`（纵向按钮；激活态品牌渐变 + 阴影，视觉语言对齐原 tab-btn 激活态）
  - `.settings-content` 内表单内芯：`max-width: 480px; margin: 0 auto;` 居中窄幅
- 用户下拉新增 `.user-dropdown-settings` 菜单项样式（与 `.user-dropdown-logout` 同构：图标 + 文字居中，中性色文字、品牌色 hover 底）
- 移动端媒体查询（≤768px）：`.settings-nav` 收窄至 ~110px，表单内芯 `max-width: 100%`

### 2. dashboard.html

- 用户下拉框：分隔线与退出按钮之间插入：

  ```html
  <button id="userSettingsEntry" class="user-dropdown-settings" role="menuitem" title="用户设置">
      <span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="{{ url_for('static', filename='img/icons.svg') }}?v=1.0.0#icon-user"/></svg></span> 用户设置
  </button>
  ```
  （结构与 `logoutBtn` 同构，图标换 `icon-user`，与相邻代码注释风格一致）

- 设置弹窗：`.settings-tabs` 两按钮 → `.settings-layout` 两栏结构（左 `.settings-nav` 两个 `.settings-nav-btn` 带 `data-tab`，右 `.settings-content`）；`panel-profile` / `panel-password` 及各输入框 ID（`currentUsername`、`newUsername`、`saveUsernameBtn`、`oldPassword`、`newPassword`、`confirmPassword`、`savePasswordBtn`）全部保留
- 版本号：CSS 两条 link → `v=2.4.0`；main.js → `v=2.3.0`

### 3. JS

- **settings.js**：
  - `openSettingsModal` 改为导出（供 main.js 调用）
  - 齿轮按钮绑定由 `openSettingsModal` 改为占位 toast（`showToast` 已导入）
  - `switchSettingsTab` 选择器 `.tab-btn` → `.settings-nav-btn`；面板切换逻辑不变
  - 其余（fetchUserProfile / saveUsername / savePassword / closeSettingsModal / 遮罩点击关闭）零改动
- **chrome.js**：零改动
- **main.js**：
  - 新增 import `openSettingsModal`
  - 绑定 `userSettingsEntry` 点击 → `closeUserMenu()` + `openSettingsModal()`

### 4. 文档改动

- `CLAUDE.md`：
  - 前端目录树 settings.js / chrome.js 描述微调（设置弹窗左导航结构、下拉用户设置入口、齿轮占位）
  - Frontend Tech Stack 或目录注释同步弹窗宽度统一说明与版本号 `v=2.4.0`

## 错误处理与风险

- **下拉悬停误关**：`userSettingsEntry` 点击先 `closeUserMenu()` 再开弹窗；若先开弹窗下拉仍悬停可见，会叠在遮罩上（遮罩 z-index 1200 > 下拉），无视觉冲突
- **循环依赖**：settings.js 与 chrome.js 互不 import，唯一依赖方向是 main.js → 两者，无环
- **94vw 极端屏**：超宽屏（4K/带鱼屏）弹窗会很大——用户明确选择自适应无上限；若后续需要可再加 `min(94vw, Npx)` 上限
- **94vh 溢出**：94vh + 遮罩上下 48px 内边距在屏高 ≥800px 时恰好不溢出；更矮窗口由 `.modal-content` 既有 `max-height` 规则（桌面 `calc(100vh - 48px)` / 移动 `calc(100vh - 20px)`）兜底收紧
- **移动端**：≤768px 现有 `.modal { padding: 10px }` 下 94vw 仍不溢出；设置左导航收窄规则兜底
- **子模块缓存**：ES 子模块（settings.js）无独立 cache-buster，沿用仓库现状（只 bump main.js 入口版本）

## 验证清单

1. 启动 `app.py` 登录后人工检查：
   - 趋势弹窗：点击任意卡片，弹窗尺寸 ≈ 94vw × 94vh（明显宽高于原 1100px），图表随弹窗增高、十字线/CSV 导出可用
   - 日志弹窗：尺寸与趋势弹窗一致，终端随弹窗增高、过滤/导出/清空可用
   - 设置弹窗：尺寸与趋势弹窗一致，左导航通高、切换「用户信息/修改密码」，右表单居中窄幅；保存用户名、修改密码、Esc 关闭正常
   - 头像下拉：新增「用户设置」入口，点击后下拉收起、设置弹窗打开并默认用户信息页；退出登录仍正常
   - 齿轮按钮：点击出现「系统设置开发中」toast
   - 浏览器 console 无报错、无 404（版本号路径正确）
2. 移动端窗口（≤768px）：三弹窗 94vw 不溢出，设置左导航收窄后表单可用

## 不在本次范围

- 系统设置弹窗本体（齿轮仅占位）
- 弹窗高度统一、日志终端高度调整
- 94vw 的 px 上限（超宽屏场景出现时再加）
- 下拉框内嵌表单 / 子面板形态（已否决）
