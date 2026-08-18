# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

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
- Optional: `LOG_FILE_PATH` (default `logs/webhook.log`, rotates at 10 MB × 5 backups)

## Code Architecture

### Directory Structure

```
webhook_bridge/
├── backend/                     # Flask 后端
│   ├── app.py                # Entry: init logger + DB pool, register 4 blueprints + middleware; points template/static folders at ../frontend
│   ├── config.py             # All config from .env via python-dotenv (DB_CONFIG, AI_CONFIG, SECRET_KEY); .env/logs anchored to project root
│   ├── core/
│   │   ├── db.py            # psycopg2 SimpleConnectionPool (min 1 / max 10), per-request conn via Flask g
│   │   ├── sse.py           # SSE client queue registry + broadcast_sse()
│   │   ├── ranges.py        # 传感器阈值 band 表单一数据源（AI 提示词 + window.RANGES 注入共用）
│   │   └── logger.py        # Console + rotating-file logging; log_info/log_warning/log_error helpers
│   ├── routes/
│   │   ├── api.py           # Sensor ingestion, SSE stream, latest/stats/trend/export queries
│   │   ├── ai.py            # AI farming assistant (SYSTEM_PROMPT, concurrency control)
│   │   ├── auth.py          # Login/register/logout, PIL captcha, profile & password management
│   │   ├── middleware.py    # Global before_request login check (whitelist) + root redirect
│   │   └── views.py         # /dashboard page + /health
│   ├── test_mqtt.py         # MQTT mock data generator (paho-mqtt)
│   └── init_users_table.sql # users table DDL (run manually, not auto-migrated)
├── frontend/                    # 前端（仍由 Flask 渲染与服务，原生 ES Modules）
│   ├── templates/           # dashboard.html, login.html, register.html
│   └── static/
│       ├── css/base.css      # 全站共享：字体/令牌/重置/全局表单控件/modalIn/.form-group/Toast/滚动条
│       ├── css/auth.css      # 登录/注册页专属（原 §14 + 认证覆盖）
│       └── css/dashboard.css # 仪表盘专属（§5 白色大板 .panel 三件套 + 传感器卡片；须晚于 base.css 加载）
│       ├── js/              # 原生 ES Modules(无构建步骤),入口经 <script type="module">
│       │   ├── utils/       #   icons.js(雪碧图)/toast.js(唯一 showToast)/api.js(API 路径集中)
│       │   ├── auth/        #   login.js / register.js / captcha.js(登录注册页)
│       │   └── dashboard/   #   main.js 唯一入口 + 9 个功能模块
│       │       ├── main.js      # 初始化全部模块、时钟、卡片/模态框/下拉入口事件绑定、Esc 关闭
│       │       ├── gauges.js    # SVG 仪表盘渲染 + 区间判定(getStatusDetails/updateUI)
│       │       ├── stats.js     # /api/stats 与 /api/latest 拉取、手动刷新
│       │       ├── chart.js     # 趋势图渲染/十字线插件/CSV 导出/appendLivePoint 实时追加
│       │       ├── sse.js       # EventSource 连接 + 35s 心跳看门狗 + 健康度药丸
│       │       ├── logs.js      # 日志终端 addLog/localStorage 持久化/导出
│       │       ├── ai-chat.js   # AI 对话逻辑(/api/ai/ask、202 重试、marked 渲染)
│       │       ├── ai-panel.js  # AI 面板拖拽缩放 + 悬浮球吸附
│       │       ├── settings.js  # 设置弹窗(左导航+右内容:资料/密码;齿轮=系统设置占位)
│       │       └── chrome.js    # 侧栏折叠/用户菜单/退出登录
│       ├── img/icons.svg    # SVG sprite referenced via <use href="#icon-...">
│       └── fonts/           # Self-hosted woff2 fonts
├── docs/                    # 设计文档（docs/superpowers/specs/）
└── logs/                    # 运行日志（轮转：10 MB × 5）
```

### Data Flow

1. **Ingestion** (`/api/sensor_data`, POST) - called by EMQX webhook:
   - Actual data may be nested in a `payload` field (JSON string or object)
   - Fields: `temp`, `air_humi`, `soil_humi`, `light`, `ph`, `co2`, `time` (Unix timestamp)
   - Inserts into `sensor_data` (`to_timestamp()` conversion), then `broadcast_sse()` to all clients

2. **Real-time Push** (`/api/stream`):
   - One bounded queue per client (maxsize=10); 25s heartbeat comments keep connections alive
   - Broadcast uses non-blocking `put_nowait()` (silently drops when a client's queue is full)
   - Frontend runs a 35s watchdog to detect silent half-open connections (EventSource `onerror` may not fire)

3. **Dashboard Updates**:
   - Page load fetches `/api/latest` + `/api/stats` (stats re-fetch every 30s), connects to `/api/stream`
   - Sensor cards are hand-rolled SVG ring gauges (stroke-dashoffset); **Chart.js is only used in the trend modal**
   - Status badges evaluate sensor ranges client-side (`getStatusDetails` 读取模板注入的 `window.RANGES`；阈值唯一数据源为 `core/ranges.py`)
   - SSE live points are appended to the trend chart via `chart.js` 的 `appendLivePoint()` 接口 (no direct mutation of chart internals)
   - 趋势/日志/设置三弹窗尺寸统一（94vw × 94vh 固定，图表/终端/设置主体 flex 填充）；用户设置入口在头像下拉框（打开设置弹窗），齿轮按钮为系统设置占位
   - 主内容区为单一白色大板（.panel 撑满剩余高度，与旧版一致）；板内以 .panel-header + .panel-body 成对分区——首个分区「传感器监测」六卡一排（≥1280px 固定 6 列，≤1280px auto-fit 回落，≤768px 单列），卡片为紧凑尺寸（gauge 120px）；未来设备控制等组件追加在同一大板内的新分区；内容超高时主内容区内部滚动

### Auth & Middleware

- Login required for everything except the whitelist in `routes/middleware.py`: `/`, `/auth/*`, `/api/sensor_data` (the EMQX webhook is unauthenticated), `/health`
- Session cookie carries `session['user_id']` (permanent, 24h lifetime); unauthenticated API requests get 401, pages redirect to `/auth/login_page`
- Login/register require a 4-char PIL-generated captcha image stored in session (case-insensitive check, consumed on use)
- Passwords hashed with `werkzeug.security.generate_password_hash`

### AI Assistant (`/api/ai/ask`)

- Fetches the latest sensor row, formats it as natural-language context using the `RANGES` table (in routes/ai.py), and sends it with a long greenhouse-expert `SYSTEM_PROMPT` to an OpenAI-compatible chat completions API
- Concurrency control: per-user lock (429 if user already has an active request) + a semaphore sized to the number of API keys (202 "queue full" otherwise); keys selected round-robin
- Carries up to 3 history turns (trailing assistant message stripped to keep valid message structure); frontend auto-retries 202 after 3s and renders responses as markdown via marked.js

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/sensor_data` | POST | Ingest sensor data (from EMQX webhook) |
| `/api/stream` | GET | SSE real-time data stream |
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

Missing buckets are zero-filled in Python (`padded_rows`) so the chart has continuous time series.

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

### Frontend Tech Stack

- **Chart.js 4.4.0** and **marked.js** via CDN (dashboard.html)
- **Server-Sent Events (SSE)** for real-time push
- **Vanilla JavaScript** - no framework, no build step; **native ES Modules** (`<script type="module">` + import/export, ~16 个模块文件)
- **CSS custom properties** (design tokens) for the single emerald light theme (dark-theme code removed in v2.0 restyle)；样式拆分为 base/auth/dashboard 三文件，级联契约：base.css 必须先于页面文件加载，配色一律 `var()` 引用 base.css `:root` 令牌
- **SVG sprite icons** (`static/img/icons.svg`) via `<use>`; static assets carry `?v=` cache-busting query params (CSS v=2.6.0 / icons.svg v=1.0.0)
- **ARIA attributes** for accessibility; UI state (AI panel position/size, sidebar collapsed, client-side log history) persisted in localStorage
- 页面级配置(图标雪碧图路径、表单/登出 URL、传感器阈值 RANGES)由模板内联 `<script>` 经 `url_for` 注入 `window.*`，JS 模块读取

### 前端扩展约定（添加新分区/组件）

- 新分区（如设备控制、其他监测）= 在唯一白色大板 `.panel` 内追加一对 `.panel-header`（分区标题）+ `.panel-body`（内容区，内放专属网格类如 `.control-grid`）；通用外观零改动，专属样式追加在 dashboard.css §5
- 新交互 = 新 JS 模块（`js/dashboard/xxx.js`），由 main.js 初始化，不修改现有模块；卡片类组件继续沿用 `.card` 类与 `data-type` 机制
- 新增静态资源须携带 `?v=` cache-busting 版本号并同步更新 CLAUDE.md

