# CSS 三文件拆分（style.css → base / auth / dashboard）— 设计文档

日期：2026-08-18
状态：已获用户批准

## 背景与目标

`style.css` 为 2114 行、19 分节单文件，同时承载登录/注册页与仪表盘全部样式，且存在大量硬编码颜色。CLAUDE.md「后续优化（未实施）」已列 CSS 拆分评估项。

目标：拆为 **base.css（全站共享）+ auth.css（登录/注册）+ dashboard.css** 三文件；同时将硬编码颜色收敛为 `:root` 令牌，实现配色单一来源。工作区未跟踪的 `split_css.py`（一次性迁移脚本：按行区间切分 + 颜色转换 + 审计）已就绪，行区间已逐段核对与当前 `style.css` 吻合。

## 已确认的决策

| 决策点 | 选择 | 理由 |
|---|---|---|
| 拆分粒度 | 三文件 base/auth/dashboard（按 split_css.py 方案执行） | 共享层与页面层分离；脚本已就绪、区间已验证 |
| 颜色收敛 | 硬编码 hex/rgba → base.css `:root` 令牌；rgba 用 `color-mix` 表达透明度 | 配色单一来源，改配色只改一处 |
| 白名单例外 | 纯白 `#FFFFFF`、白叠加 `rgba(255,255,255,x)`、中性黑 `rgba(0,0,0,x)`、select 下拉箭头 data-URI | 无法或不宜引用变量 |
| 模板接线 | login/register = base + auth；dashboard = base + dashboard；版本号 `v=2.2.0 → v=2.3.0` | 遵循项目统一 cache-busting 惯例 |
| 旧文件处置 | 执行后删除 `style.css`（git 可恢复）与 `split_css.py`（一次性脚本） | 避免双数据源与死代码 |
| 验证方式 | 脚本审计输出核对 + 启动应用人工视觉检查三页 | 项目无前端测试基建，沿用上轮惯例 |

## 文件构成（自 style.css 原分节）

**base.css**（全站共享，必须最先加载）：
- 字体、§1 设计令牌（含新增约 33 个令牌）、§2 基础重置
- 全局表单控件（原 §7 片段；认证页/趋势图/日志/设置四处共用）
- `modalIn` 关键帧（原 §6；`.modal-content` 与 `.auth-card` 共用）
- `.form-group`（原 §9）、Toast（原 §10）、通用滚动条（原 §16）
- 文件头级联契约注释：必须于页面文件之前 `<link>` 加载；配色一律 `var()` 引用本文件 `:root`

**auth.css**（登录/注册专属）：
- §14 登录/注册
- `.auth-brand h1 svg` 尺寸（原 §18，仅认证页使用）
- 移动端 `.auth-card` 收紧（原 §17 相关规则重写为独立媒体查询）

**dashboard.css**（仪表盘专属）：
- 其余全部 §3–§19；`.log-terminal` 滚动条深色覆盖须晚于 base 通用滚动条规则
- §19 JS↔CSS 契约清单更新一行：Toast 契约（`toast.hiding` 依赖 `toastOut` 动画）实现已随 §10 移至 base.css

## 颜色收敛规则

- 新增令牌组：色阶扩展（amber/red/green/sky/ink 系列）、表面与装饰（`--card-bg-hover`/`--chart-bg`/`--gauge-track`/`--shadow-green`/`--decor-green`）、状态徽章三态（`--status-good/warning/alert` 的 bg/fg）、AI 消息文本、传感器霓虹 6 色（`--sensor-*`）
- `rgba(r,g,b,a)` → `color-mix(in srgb, var(--token) N%, transparent)`，数学等价；未映射颜色直接 `SystemExit` 报错，无静默残留
- base.css 的 `:root` 定义块本身不参与替换（防止 `--emerald-400: #34D399` 自引用）
- 脚本审计输出每个新文件的剩余 hex/rgba 列表，须全部落在白名单内

## 模板改动

- `dashboard.html`：`css/style.css` 一条 link → `css/base.css` + `css/dashboard.css` 两条（base 在前）
- `login.html` / `register.html`：→ `css/base.css` + `css/auth.css`
- 三处版本号统一 `v=2.3.0`

## 文档改动

- `CLAUDE.md`：目录树 css 条目改为三文件描述；Frontend Tech Stack 补级联契约一句；移除「后续优化（未实施）」中的 CSS 拆分条目

## 对后续扩展的收益

- **配色/主题扩展**：改配色只改 base.css `:root` 一处；将来若重做暗色主题（v2.0 restyle 时移除），只需加一套令牌覆盖，无需在 2114 行中逐处替换
- **新增页面**：新开 page 专属 css + 复用 base 共享层即可，无需在单文件里找插入位置
- **共享控件**：表单/Toast/滚动条一处修改、四个使用处同时生效，且与页面专属规则物理隔离，无级联纠缠
- **级联顺序显式化**：约束从「19 节隐式顺序」简化为「base 先于页面文件」，新增规则的插入位置无需猜测
- **diff/审查面变小**：auth 改动只 diff auth.css，dashboard 改动只 diff dashboard.css

## 错误处理与风险

- **行区间漂移**：本次会话已逐段核对脚本区间与当前 `style.css` 分节标记吻合
- **级联顺序**：link 顺序 + 文件头契约注释双重保证
- **color-mix 兼容性**：Chrome 111+ 及现代浏览器均支持；部署环境为现代浏览器
- **视觉偏差**：hex→令牌为逐字节等值映射，rgba→color-mix 为数学等价变换，理论零视觉变化；人工视觉检查兜底
- **脚本不可重入**：一次性脚本执行后删除；重跑需先 git 恢复 `style.css`

## 验证清单

1. 运行 `python split_css.py`：核对三文件行数与剩余 hex/rgba 审计输出全在白名单内
2. 抽查拼接一致性：三文件按 link 顺序拼接后与 `style.css` 内容一致（除颜色替换与文件头注释）
3. 启动 `app.py` 人工检查：
   - 登录/注册页：表单、验证码、按钮、移动端宽度（`.auth-card` 收紧）
   - 仪表盘：侧边栏折叠、传感器卡片/仪表环、趋势弹窗、日志终端、Toast、AI 面板拖拽/吸附、响应式
   - 三页浏览器 console 无 404（link 路径正确）
4. 删除 `style.css` 与 `split_css.py` 后再次刷新三页确认无引用缺失

## 不在本次范围

- 深色主题、组件级进一步拆分（如 gauges.css）——三文件粒度已满足当前收益，组件级拆分收益递减
- CSS 压缩/构建步骤——项目坚持无构建
- 新增页面样式——YAGNI
