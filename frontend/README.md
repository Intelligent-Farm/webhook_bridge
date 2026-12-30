# 智农云枢前端（AgroPulse Frontend）

基于 **React 19 + TypeScript + Vite + Tailwind CSS v4 + Recharts** 的智慧农业监测与控制单页应用，生产构建产物输出至 `dist/` 由 Flask 同源托管。

## 启动与构建

```powershell
# 安装依赖
npm --prefix frontend install

# 本地开发（5173 端口，自动代理 /api 与 /auth 到后端 5000）
npm --prefix frontend run dev

# 生产构建（输出至 frontend/dist）
npm --prefix frontend run build
```

## 页面与核心交互

- **账户认证（`/login`、`/register`）**：Session Cookie 鉴权、一次性图形验证码、资料与密码修改、退出登录。
- **URL 视图同步**：主工作空间 4 个视图与 URL 查询参数双向同步，刷新保持当前页面并支持浏览器前进/后退：
  - 监测概览：`/dashboard`
  - 全部趋势：`/dashboard?view=trends`
  - 告警中心：`/dashboard?view=alerts`
  - 监测日志：`/dashboard?view=logs`
- **监测概览**：
  - 6 项环境指标卡片（含后端统一阈值状态、24h 均值/极值与单路传感器故障标记）、节点在线/补传/离线心跳状态；
  - 5 路执行器远程控制面板（支持手动控制、硬件 ACK 状态同步、手/自动模式切换、阈值回差联动规则管理与控制审计历史）；
  - 传感数据导出弹窗（支持指标自由勾选、一键排除故障通道、快捷时间预设与精确日期范围 CSV 导出）。
- **全部趋势**：6 项指标成对并行查询与实时追加，缺失点保持 `null` 断开曲线与面积填充，点击任意卡片原地放大查看。
- **告警中心**：支持状态、指标、等级、待确认、日期时间范围筛选与分页，支持共享确认备注、事件时间线、规则时长配置与跳转告警时段趋势。
- **监测日志**：对接后端 PostgreSQL 持久化日志，支持五级日志等级、六大业务模块、快捷时间预设与精确时间范围、关键词检索、JSON 详情展开、实时追踪及按筛选条件导出 CSV / TXT。
- **AI 农事助手与主题**：边缘吸附胶囊入口、三轮上下文对话、排队重试与取消；支持明暗主题切换、可调宽/折叠侧边栏与移动端响应式布局。

## 测试与验证

```powershell
npm --prefix frontend test
npx --prefix frontend tsc --noEmit --noUnusedLocals --noUnusedParameters
npm --prefix frontend run build
```

本地离线 UI 预览可使用 `backend/tests/preview_server.py`（访问 `http://127.0.0.1:5055/__preview`，仅使用模拟数据，不可用于生产）。
