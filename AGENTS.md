# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Project Overview

Webhook bridge for the smart farm monitoring system (智慧农业监测系统) - the upper-computer (上位机) backend. Receives sensor data via MQTT webhook from EMQX, stores it in PostgreSQL, and serves a real-time dashboard with SSE push updates. Also provides user authentication and an AI farming-assistant chat panel backed by an external LLM API.

## Build and Run

**Run the Flask app** (listens on 0.0.0.0:5000, debug off):
```bash
cd backend
python app.py
```

**Test with MQTT mock data** (publishes random sensor data to EMQX topic `farm/sensor/collect` every 5s):
```bash
python backend/test_mqtt.py
```

Install dependencies: `pip install -r backend/requirements.txt` (project includes a local `venv/` at repo root).

**Environment configuration:**
- Copy `.env.example` to `.env`
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` have defaults; `DB_PASSWORD` must be set
- `SECRET_KEY` required for Flask sessions (generate: `python -c "import secrets; print(secrets.token_hex(32))"`)
- AI (optional): `AI_API_KEY` (comma-separated for multi-key round-robin), `AI_MODEL_NAME` (default `glm-4.7-flash`), `AI_API_BASE_URL` (default Zhipu AI `https://open.bigmodel.cn/api/paas/v4`), `AI_TIMEOUT`
- Device control MQTT: `MQTT_HOST`, `MQTT_PORT`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_CONTROL_TOPIC` (default hardware topic `farm/control/set`), `MQTT_KEEPALIVE`
- Optional: `LOG_FILE_PATH` (default `logs/webhook.log`, rotates at 10 MB × 5 backups)

## Code Architecture

### Directory Structure

```
webhook_bridge/
├── backend/                     # Flask 后端
│   ├── app.py                # Entry: init logger + DB pool, register blueprints + middleware; serves ../frontend/dist/assets
│   ├── config.py             # All config from .env via python-dotenv (DB_CONFIG, AI_CONFIG, SECRET_KEY); .env/logs anchored to project root
│   ├── core/
│   │   ├── db.py            # psycopg2 SimpleConnectionPool (min 1 / max 10), per-request conn via Flask g
│   │   ├── device_control.py # 串行发布严格单设备 MQTT 控制指令（QoS 1）
│   │   ├── alert_engine.py   # 持续超限/恢复/升级的纯状态机
│   │   ├── alert_store.py    # 告警、计时状态、规则与共同确认的 PostgreSQL 持久化和行锁
│   │   ├── sse.py           # SSE client queue registry + broadcast_sse()
│   │   ├── ranges.py        # 传感器阈值 band 表单一数据源（AI 提示词 + window.RANGES 注入共用）
│   │   └── logger.py        # Console + rotating-file logging; log_info/log_warning/log_error helpers
│   ├── routes/
│   │   ├── api.py           # Sensor ingestion, SSE stream, latest/stats/trend/export queries
│   │   ├── ai.py            # AI farming assistant (SYSTEM_PROMPT, concurrency control)
│   │   ├── alerts.py        # 告警列表/详情/摘要/共同确认/规则；写入带 CSRF 与版本校验
│   │   ├── auth.py          # Login/register/logout, PIL captcha, profile & password management
│   │   ├── middleware.py    # Global before_request login check (whitelist) + root redirect
│   │   └── views.py         # /dashboard page + /health
│   ├── test_mqtt.py         # MQTT mock data generator (paho-mqtt)
│   └── init_users_table.sql # users table DDL (run manually, not auto-migrated)
├── frontend/                 # React + TypeScript + Vite SPA
│   ├── src/
│   │   ├── api/             # Flask 契约、CSV URL、AI 排队重试
│   │   ├── hooks/           # Session、SSE、数据快照、主题、侧栏、日志
│   │   ├── lib/             # 阈值判定、趋势转换、错误与 UI ID
│   │   ├── pages/           # AuthPage、Dashboard
│   │   ├── components/     # 原生 dialog、主题按钮与 dashboard 功能模块
│   │   ├── types/          # Sensor、Range、Trend 等类型
│   │   ├── App.tsx         # 页面路由与认证保护
│   │   └── index.css       # Tailwind v4 令牌与响应式明暗主题
│   ├── public/assets/      # 本地字体
│   ├── tests/              # Vitest / Testing Library 契约及行为测试
│   └── dist/               # 构建产物，由 Flask 提供 /assets 与 SPA 页面
├── frontend_legacy/          # 旧版存档，仅供功能参考
├── docs/                    # 设计文档（docs/superpowers/specs/）
└── logs/                    # 运行日志（轮转：10 MB × 5）
```

### Data Flow

1. **Ingestion** (`/api/sensor_data`, POST) - called by EMQX webhook:
   - Actual data may be nested in a `payload` field (JSON string or object)
   - Fields: `temp`, `air_humi`, `soil_humi`, `light`, `ph`, `co2`, `time` (Unix timestamp)
   - Inserts into `sensor_data` (`to_timestamp()` conversion), then `broadcast_sse()` to all clients

2. **Real-time Push** (`/api/stream`):
   - One bounded queue per client (maxsize=10); initial and 25s named heartbeat events keep connections alive and are visible to JavaScript
   - Broadcast uses non-blocking `put_nowait()` (silently drops when a client's queue is full)
   - Frontend runs a 35s watchdog to detect silent half-open connections (EventSource `onerror` may not fire)

3. **Dashboard Updates**:
   - `useDashboardData` loads `/api/latest`, `/api/stats`, `/api/ranges`, refreshes every 30s, and accepts SSE readings without overwriting newer data with older snapshots.
   - 六张指标卡片展示读数、后端阈值状态和 24h 均值/最低/最高；缺失读数、阈值未知、连接断开与读数过期分别展示。
   - 主页面原趋势区域改为五设备远程控制台，向 `farm/control/set` 发送 `{"device":"fan","state":1}` 形式的单设备指令；只显示最近成功下发状态，不冒充硬件回执。
   - 点击指标卡片切换至“全部趋势”并直接放大对应指标，保留指标与趋势联动。卡片不保存选中状态，绿色细边框仅在鼠标悬浮时显示；键盘焦点保留可访问提示。
   - 侧栏“全部趋势”切换整个主面板并同时显示六张图，共用时间范围且默认“实时”，各自独立刻度；点击任意图表卡片会在主面板内放大，再返回六图网格。由于 API 每次最多两个指标，按三组请求。
   - 侧栏支持拖动调宽 200–336px、键盘调宽、双击恢复默认和折叠，保存至 localStorage；手机使用图标侧栏。
   - AI、日志和设置采用原生 `dialog`，处理焦点、Esc 和背景隔离；AI 入口是可拖动并吸附主面板左右边缘的胶囊，位置保存在 localStorage。桌面端停靠后只露出助手图标，悬浮、聚焦或拖动时展开，触屏端保持完整可点击入口。环境观察栏与远程设备控制栏等高，消息过多时栏内独立滚动。全部趋势是主面板视图。日志按用户保存在浏览器，最多 200 条。

### Auth & Middleware

- SPA shell、认证入口、静态资源、`/api/ranges`、`/api/sensor_data` 和 `/health` 可公开访问；传感器查询、导出、SSE 和 AI API 由服务端 Session 鉴权。资料、密码和退出接口自身检查 Session。
- Session cookie carries `session['user_id']` (permanent, 24h lifetime); unauthenticated private API requests get 401; React redirects unauthenticated dashboard users to `/login`
- Login/register require a 4-char PIL-generated captcha image stored in session (case-insensitive check, consumed on use)
- Passwords hashed with `werkzeug.security.generate_password_hash`

### Alert Center

- 首次部署需运行 `python backend/init_alerts.py`（幂等增量建表），然后重启 Flask；上报与告警同一事务提交。
- 六指标默认持续超限60秒触发、连续正常30秒恢复，一般/严重复用 `core/ranges.py`。规则按指标启停、设置1–86400秒，不编辑阈值。
- 时间连续性同时检查源时间和接收时间；间隔或过期超过35秒重置未完成计时，重复/乱序不推进，未来超过5秒不参与判断。缺失/断流不能恢复已有告警。
- 同指标同方向异常合并，严重持续达标后升级并重新待确认；正常达标恢复。已确认不等于恢复。已登录用户共同确认和修改规则，保存人员/时间/备注与变更记录。
- 规则行锁统一序列化上报、规则和确认写入；`version`防止旧确认覆盖升级、旧规则覆盖新设置。确认人保留首次结果。
- 侧栏全部趋势下有告警中心，顶栏连接和主题间有铃铛，环境观察有快捷入口；待确认计数包括已恢复记录。详情、确认和规则使用原生dialog。告警时段链接扩展AllTrends的自定义日期参数，默认仍实时。
- SSE新增`alerts`命名事件，不能送入传感器数据；首次加载静默，实时按id/version去重通知，15秒/重连/可见时查询补偿。现有SSE仅单进程广播，多进程下靠查询同步。
- `GET /api/alerts`、`/summary`、`/<id>`、`/rules`；`POST /api/alerts/<id>/ack`；`PUT /api/alerts/rules`。所有告警API鉴权，写入另验`X-Alert-CSRF`。
- 后端测试 `test_alert_engine.py`/`test_alert_routes.py`；真实数据库测试 `test_alert_database.py` 仅显式提供 `ALERT_TEST_DSN` 才执行，独立schema自动清理。

### AI Assistant (`/api/ai/ask`)

- Fetches the latest sensor row, formats it as natural-language context using the `RANGES` table (in routes/ai.py), and sends it with a long greenhouse-expert `SYSTEM_PROMPT` to an OpenAI-compatible chat completions API
- Concurrency control: per-user lock (429 if user already has an active request) + a semaphore sized to the number of API keys (202 "queue full" otherwise); keys selected round-robin
- 保留最近三个完整 user/assistant 问答，当前传感器问题放在历史之后。前端每 3s 重试 202、最多 20 次，可取消等待；请求超时依据 `/api/ai/status`，其他错误不自动重发。使用 react-markdown 渲染。

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/sensor_data` | POST | Ingest sensor data (from EMQX webhook) |
| `/api/stream` | GET | SSE real-time data stream |
| `/api/devices/control` | POST | Validate and publish one MQTT device command |
| `/api/latest` | GET | Latest sensor reading |
| `/api/stats` | GET | 24h aggregation (avg/min/max) |
| `/api/trend` | GET | Historical trend data (time-bucketed) |
| `/api/export` | GET | CSV export with date filtering (max 10000 rows) |
| `/api/ai/ask` | POST | AI farming advice based on current sensor data |
| `/api/ai/status` | GET | AI configuration status |
| `/auth/captcha` | GET | Captcha PNG image |
| `/auth/login` | POST | Login |
| `/auth/register` | POST | Register |
| `/auth/logout` | POST | Logout |
| `/auth/status` | GET | Session status |
| `/auth/profile` | GET / PUT | Get / update username |
| `/auth/password` | PUT | Change password |
| `/auth/login_page` | GET | Login page |
| `/auth/register_page` | GET | Register page |
| `/health` | GET | Health check |
| `/dashboard` | GET | Dashboard UI |

### Trend API Time Buckets

The `/api/trend` endpoint supports preset intervals with automatic bucket selection:

| Unit | Time Range | Bucket Size | Limit |
|------|------------|-------------|-------|
| `30m` | 30 minutes | 5 seconds | 360 |
| `1h` | 1 hour | 10 seconds | 360 |
| `6h` | 6 hours | 1 minute | 360 |
| `12h` | 12 hours | 1 minute | 720 |
| `hour` | 24 hours | 1 minute | 1440 |
| `day` | 7 days | 10 minutes | 1008 |
| `week` | 8 weeks | 1 week | 8 |
| `month` | 12 months | 1 month | 12 |
| `year` | 5 years | 1 year | 5 |
| `live` | Last 60 rows | - | 60 |
| `custom` | User-defined | Dynamic (based on delta) | 1000 |

For custom dates, bucket size adjusts automatically: 2+ days = hourly, >60 days = daily, otherwise = minute.

Missing buckets remain null-filled in Python (`padded_rows`). The shared frontend `TrendChart` preserves missing points as null with connectNulls={false}, leaving gaps in both the curve and gradient fill. Missing values are never replaced with zeros, preserving raw data and CSV semantics. Tooltips label missing values as “暂无数据”; actual measured zeros remain distinguishable. An empty successful response shows “暂无数据” without a zero baseline; request failures show an error instead.

Note: month/year buckets use `date_trunc()`, all others use `time_bucket()` — which requires the TimescaleDB extension on PostgreSQL.

### PostgreSQL Schema

```sql
CREATE TABLE sensor_data (
    time TIMESTAMP,
    temp FLOAT,
    air_humi FLOAT,
    soil_humi FLOAT,
    light FLOAT,
    ph FLOAT,
    co2 FLOAT
);

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

Note: `sensor_data.time` uses `to_timestamp()` conversion from Unix timestamp on insert. The `users` table is created via `init_users_table.sql`.

### Frontend Tech Stack (React + Tailwind + Recharts)

- **React 19 + TypeScript + Vite**：SPA 与按功能懒加载，全面替代 Jinja2 页面。
- **Tailwind CSS v4 + CSS 语义令牌**：白色/鼠尾草绿为默认主题，可切换深色；本地字体，不依赖 Google Fonts。
- **Recharts**：共用 `components/dashboard/TrendChart.tsx`，独立刻度平滑曲线、曲线同色渐变面积、缺失点断开曲线及填充、整段无有效读数显示“暂无数据”且不补零、SSE 实时追加。
- **原生 dialog**：模态焦点管理与键盘访问；当前未安装 shadcn/ui，文档不可将其描述为已实现。
- **Flask Cookie Session**：开发由 Vite 代理 `/api`、`/auth`，生产由 Flask 同源托管。
- 使用与验证详情见 `frontend/README.md`。测试预览位于 `backend/tests/preview_server.py`，不可用于生产部署。

### Frontend Visual & Interaction Guidelines

- 保持白色／鼠尾草绿与对应深色主题；卡片、按钮、输入框、弹窗、图表悬浮提示统一使用 CSS 语义令牌、圆角和阴影。
- 导航选中项只用浅色背景与文字颜色强调，不添加左侧竖线或 `inset` 阴影。
- 全部趋势及放大视图的时间选择、刷新、返回按钮直接排列，不添加包裹工具栏的长条背景和边框。
- 界面保持精简：侧栏底部说明卡片已删除；设备面板不显示 MQTT 说明、主题标签／图标、单设备与 state 格式说明；页脚不显示数据来源及刷新周期说明；全部趋势不显示六指标／独立刻度／补零说明长句。缺失值提示只显示“暂无数据”，不显示“按 0 展示”。
- 全局 Sonner 通知跟随明暗主题，先展开展示，约 3.8 秒后收起消失，关闭按钮位于提示框内部右侧。
- 侧栏折叠／展开使用宽度过渡，拖动调宽时禁用过渡；页面、弹窗进入和卡片悬浮使用轻量动效。遵循 `prefers-reduced-motion`，实时数据更新不反复播放曲线动画。

### Frontend Development & Build

```bash
# 进入前端目录
cd frontend

# 本地开发 (5173 端口，带后端 /api、/auth 代理)
npm run dev

# 生产环境打包 (输出至 frontend/dist，由 Flask 或 Nginx 直接托管)
npm run build
```

