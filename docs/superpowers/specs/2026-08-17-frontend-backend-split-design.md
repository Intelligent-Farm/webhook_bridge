# 前后端目录拆分 + 前端 ES Modules 解耦 — 设计文档

日期：2026-08-17
状态：已获用户批准

## 背景与目标

webhook_bridge 前端约 4,900 行代码中，`dashboard.js`（1913 行）是一个无模块化的大文件：8 个 `DOMContentLoaded`、所有函数/变量挂全局、SSE 处理器直接改 Chart.js 内部数据、toast 在 dashboard.js 与 utils.js 双份实现且签名不一致、API URL 全部硬编码。

目标：
1. 前后端代码分装两个文件夹（`backend/` + `frontend/`）
2. 解耦臃肿的前端代码（原生 ES Modules）
3. 分步骤进行，每步独立验证、独立提交、可回滚

## 已确认的决策

| 决策点 | 选择 | 理由 |
|---|---|---|
| 拆分目的 | 仅整理代码结构，Flask 继续统一服务 | 不引入构建工具、不独立部署，改动最小 |
| 解耦机制 | 原生 ES Modules（`<script type="module">`） | 显式依赖关系、无需构建工具、现代浏览器原生支持 |
| 工作区未提交改动 | 先提交做检查点 | 重构从干净基线开始，可回退 |
| 验证方式 | 手工验证清单 | 不引入测试基础设施，范围最小 |
| 目录结构 | `backend/` + `frontend/`（templates 与 static 都在 frontend/） | 边界最清晰；代价是启动命令与路径锚定改动 |
| 阈值双份（getStatusDetails vs routes/ai.py RANGES） | 本次不动 | 保持纯结构重构、行为零变化；记入后续优化项 |

## 目标结构

```
webhook_bridge/
├── backend/
│   ├── app.py  config.py  core/  routes/
│   ├── requirements.txt  .env.example  init_users_table.sql
│   └── test_mqtt.py
├── frontend/
│   ├── templates/   (dashboard.html, login.html, register.html)
│   └── static/      (css/ js/ img/ fonts/)
├── logs/  .env  .gitignore  CLAUDE.md  README.md
```

## 后端改动（仅 3 处路径锚定，逻辑零改动）

- **app.py**：`PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))`；
  `Flask(__name__, template_folder=os.path.join(PROJECT_ROOT,'frontend','templates'), static_folder=os.path.join(PROJECT_ROOT,'frontend','static'))`
- **config.py**：`load_dotenv(os.path.join(PROJECT_ROOT, '.env'))`（原依赖启动时 CWD）
- **core/logger.py**：`LOG_FILE_PATH` 默认值锚定 `os.path.join(PROJECT_ROOT, 'logs', 'webhook.log')`
- `url_for('static')`、`render_template` 自动经新目录解析，无需改

## 前端模块划分

```
static/js/
├── utils/
│   ├── icons.js      # ICON_SPRITE 解析、iconUse、TOAST_ICONS
│   ├── toast.js      # 唯一 showToast，兼容 2 参/3 参
│   └── api.js        # 所有 API 路径集中一处
├── auth/
│   ├── captcha.js    # 验证码刷新（登录/注册共用）
│   ├── login.js
│   └── register.js
└── dashboard/
    ├── main.js       # 唯一入口：import 全部并 init
    ├── gauges.js     # SVG 仪表盘 + getStatusDetails
    ├── chart.js      # 趋势图 + 十字线插件 + CSV 导出
    ├── sse.js        # EventSource + 35s watchdog
    ├── logs.js       # 日志终端 + localStorage
    ├── ai-chat.js    # AI 对话逻辑
    ├── ai-panel.js   # AI 窗口管理 + FAB 拖拽
    ├── settings.js   # 设置弹窗（资料/密码）
    └── chrome.js     # 侧栏折叠、用户菜单、退出登录、Esc 全局键
```

解耦关键接口：
- `chart.js` 导出 `appendLivePoint(data)`：SSE 不再直接改 `currentChart.data`
- `logs.js` 导出 `addLog()`：gauges/SSE/ai-chat import 调用
- `toast.js` 单一实现（`arguments` 判断兼容两种签名），dashboard 与 auth 页共用
- 8 个 DOMContentLoaded 合并为 main.js 一个 init（type=module 天然 defer）

模板改动：
- dashboard.html：内联配置块保留（`window.ICON_SPRITE`、`window.logoutUrl`），退出登录逻辑移入 chrome.js，script 改 type="module"
- login.html / register.html：去掉 `onclick="refreshCaptcha()"` 改为 JS 绑定，script 改 type="module"
- 删除旧文件 dashboard.js / utils.js / login.js / register.js
- 统一 cache-busting `?v=` 版本号：全部 bump 到同一新值（如 `v=2.1.0`），消除 dashboard 页与 auth 页版本不一致

保持不动：CSS 单文件（19 节组织良好，拆分引入级联风险）；getStatusDetails 阈值逻辑原样搬移；localStorage 键名原样（`systemLogs`、`aiPanelState`、`aiFabPos`、`sidebarCollapsed`）；后端逻辑零改动。

## 实施步骤

| 步骤 | 内容 | 验证 |
|---|---|---|
| 0 | 提交检查点（1a6aec0）；写本设计文档并提交 | 基线干净 |
| 1 | git mv 拆目录 + 3 处路径锚定 + CLAUDE.md 更新 | 逐页检查，行为与重构前一致 |
| 2 | ES Modules 化 + 模板改造 + 统一 ?v= | 逐页功能清单 |
| 3 | 收尾提交；后续优化项记入 CLAUDE.md | — |

## 验证清单（步骤 1、2 后各跑一遍）

1. `cd backend && python app.py` 无报错，`/health` 200
2. 登录页：字体/图标、验证码显示与刷新、错误 toast、登录跳转
3. 注册页：同登录页
4. 仪表盘：test_mqtt.py 发数据 → 6 个仪表盘实时更新、状态灯、健康灯、时钟
5. SSE：重启后端 → 断开提示与自动恢复
6. 趋势图：各时间档、多指标、实时追加点、十字线、CSV 导出
7. 日志终端：实时写入、localStorage 恢复、清空、导出、状态联动
8. AI 面板：拖拽/缩放/记忆、FAB 拖拽吸附、提问、202 重试、markdown
9. 设置：改用户名/密码、退出登录
10. 浏览器控制台无报错

## 后续优化项（本次不做）

- 阈值双份统一：后端把 RANGES 以 JSON 注入模板（`window.RANGES`），前端 getStatusDetails 改读单一数据源
- CSS 拆分评估：评估按页面/组件拆 style.css 的收益与级联风险
