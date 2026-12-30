# AGENTS.md

本文件为 `webhook_bridge`（智农云枢上位机）工程架构与开发协作指南。

## 项目定位

`webhook_bridge` 是智慧农业监测与控制系统的上位机全栈仓库：
- **后端（`backend/`）**：Flask + PostgreSQL (TimescaleDB) + EMQX (Webhook & `paho-mqtt`) + SSE 实时推送。
- **前端（`frontend/`）**：React 19 + TypeScript + Vite + Tailwind CSS v4 + Recharts SPA，生产构建产物输出至 `frontend/dist/` 由 Flask 同源托管。

## 目录结构

```text
webhook_bridge/
├── backend/
│   ├── app.py                     # 入口：初始化日志、ThreadedConnectionPool、monitoring_logs 建表、启动规则同步与蓝图注册
│   ├── config.py                  # 从根目录 .env 加载 DB / MQTT / AI / SECRET_KEY / LOG_FILE_PATH 配置
│   ├── init_users_table.sql       # 用户表 DDL
│   ├── init_alerts.sql / .py      # 环境告警与规则表幂等初始化
│   ├── init_device_control.sql/.py# 设备控制状态、控制日志与自动联动规则表幂等初始化
│   ├── init_monitoring_logs.sql   # 监测日志表 DDL（应用启动时也会自动确保创建）
│   ├── core/
│   │   ├── db.py                  # ThreadedConnectionPool(1..10) + Flask g 请求级复用 + 损坏连接自动丢弃
│   │   ├── logger.py              # 控制台 + UTF-8 轮转文件日志（10MB × 5）
│   │   ├── sse.py                 # 单进程 SSE 队列注册表与命名事件广播（alerts / device_ack / device_command / automation_update）
│   │   ├── ranges.py              # 六项传感器阈值单一数据源
│   │   ├── sensor_health.py       # 5 位硬件健康掩码解析、物理量程清洗与健康 SQL 片段生成
│   │   ├── trend_service.py       # 趋势时间桶计算、空桶补 null 与自定义跨度校验
│   │   ├── alert_engine.py        # 持续超限/升级/恢复纯状态机
│   │   ├── alert_store.py         # 告警持久化、行锁序列化与共享确认
│   │   ├── device_control.py      # 串行 MQTT 发布单设备指令与边缘规则 Retained 同步
│   │   ├── device_control_store.py# 设备确认态与控制审计日志持久化
│   │   ├── automation_engine.py   # 回差（滞回）+ 冷却防抖自动联动纯评估引擎
│   │   ├── automation_store.py    # 联动配置持久化、并发加锁评估与自动指令派发
│   │   └── log_store.py           # monitoring_logs 五级持久化、SAVEPOINT 安全写入、多维分页统计、导出与滚动清理
│   ├── routes/
│   │   ├── api.py                 # /api/sensor_data、/api/stream、/api/latest、/api/stats、/api/trend、/api/export、/api/ranges
│   │   ├── devices.py             # /api/devices/status、/api/devices/history、/api/devices/control、/api/control_ack
│   │   ├── automation.py          # /api/automation、/mode、/rules（带 _edge_sync_lock 序列化 DB 提交与 MQTT 同步）
│   │   ├── alerts.py              # /api/alerts/*（写操作校验 X-Alert-CSRF 与乐观锁 version）
│   │   ├── logs.py                # /api/logs、/api/logs/export、/api/logs/client
│   │   ├── ai.py                  # /api/ai/ask、/api/ai/status（查询后立即释放数据库连接，不跨 LLM 长请求占连接）
│   │   ├── auth.py                # /auth/*（一次性图形验证码、登录注册、资料与密码修改）
│   │   ├── middleware.py          # 全局 before_request 鉴权（放行 OPTIONS 预检与公开白名单）
│   │   └── views.py               # SPA 入口分发（/、/dashboard、/login、/register）与 /health
│   └── tests/                     # unittest 单测套件（test_*.py）与本地离线 UI 预览脚本（preview_server.py）
└── frontend/
    ├── src/
    │   ├── api/                   # client、auth、sensor、devices、alerts、logs、ai
    │   ├── hooks/                 # useAuth、useDashboardData、useSensorStream、useDeviceControl、useAlerts、useSidebar、useTheme
    │   ├── lib/                   # sensors、viewRoute、errors、id
    │   ├── types/                 # index、alerts、logs
    │   ├── pages/                 # AuthPage、Dashboard
    │   └── components/
    │       ├── Modal.tsx          # 原生 <dialog> 模态基座
    │       ├── ThemeToggle.tsx    # 明暗主题切换
    │       └── dashboard/         # Sidebar、SensorCard、DeviceControlPanel、DeviceHistoryPanel、AutomationRulesPanel、
    │                              # AllTrends、TrendChart、AlertCenter、AlertDetails、AlertRules、AlertThresholds、
    │                              # LogsCenter、ExportDataModal、ChatPanel、AssistantCapsule、SettingsPanel
    ├── tests/                     # Vitest + Testing Library 测试套件
    └── dist/                      # 生产构建产物
```

## 关键架构约定与约束

1. **时间戳与时区**：
   - `/api/sensor_data`（SSE 与 `received_at`）、`/api/latest`、`/api/alerts/*` 与 `/api/logs` 均输出带时区偏移的 ISO-8601 字符串，确保跨时区浏览器解析一致。
2. **传感健康与历史补传隔离**：
   - 采集端上报 5 位 `health` 掩码（bit0 光照、bit1 温湿度、bit2 土湿、bit3 CO₂、bit4 pH）；后端按掩码与物理量程清洗故障通道为 `NULL`，统计/趋势/CSV 均自动排除故障值且不补零。
   - 采集时间落后服务端超过 15 秒的记录判定为网关离线补传（`is_backfill=true`），正常入库与推送前端，但跳过实时告警与自动联动。
3. **数据库连接安全**：
   - 使用 `ThreadedConnectionPool`，请求结束由 `@app.teardown_appcontext` 自动回滚并归还（损坏连接自动丢弃）；长耗时外部调用（如 `/api/ai/ask`）必须在请求外部 API 前主动 `close_db()`。
   - 监测日志写入通过 `record_monitoring_log_safe()` 使用 `SAVEPOINT` 保护主事务，绝不影响传感器入库或设备控制主流程。
4. **单进程内存态约束**：
   - `core/sse.py` 的客户端队列与 `routes/api.py` 的 `_ingest_state` 为进程内状态，部署须保持**单 worker 多线程**模式。
5. **前端视图与 URL 同步**：
   - 主工作空间包含 4 个视图：`overview`（`/dashboard`）、`trends`（`?view=trends`）、`alerts`（`?view=alerts`）、`logs`（`?view=logs`），通过 `lib/viewRoute.ts` 与浏览器历史栈同步，刷新保持当前视图且不依赖后端通配路由。
   - 模态弹窗均使用原生 `<dialog>`（`Modal.tsx`），不使用未安装的 shadcn/ui。

## 常用开发与验证命令

```powershell
# 后端单元测试
.\.venv\Scripts\python.exe -m unittest discover -s backend\tests -p "test_*.py" -v

# 前端测试、类型检查与构建
Set-Location frontend
npm test
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
npm run build
```

## 线上部署（`122.51.36.76`）

- 远端目录：`/home/dean3002/Code/webhook_bridge`
- 服务守护：`systemd` 托管 `webhook_bridge.service`（端口 `5000`）
- 同步后端源码与 `frontend/dist/` 后，通过 `sudo -n /usr/bin/systemctl restart webhook_bridge.service` 重启并检查 `/health`。
