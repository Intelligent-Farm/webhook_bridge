# webhook_bridge（智农云枢上位机）

智慧农业物联网监测与控制系统上位机平台，基于 **Flask + PostgreSQL (TimescaleDB) + EMQX + React 19 + TypeScript + Vite** 构建，通过 EMQX Webhook 与 MQTT 双向桥接 STM32 LoRa / NB-IoT 下位机，提供实时环境监测、多周期趋势分析、异常告警中心、全链路监测日志、五路设备远程控制、云边协同自动阈值联动与 AI 农事助手。

---

## 核心功能模块

- **监测概览（`/dashboard`）**：
  - 6 项环境指标卡片（空气温度、空气湿度、土壤湿度、光照强度、土壤 pH、CO₂ 浓度）与 24 小时均值/极值统计；
  - 传感器硬件健康掩码（5 路独立故障识别与异常通道清洗，防止传感器掉线伪造 0 值污染统计与趋势）；
  - 采集节点在线状态（15 秒超时离线判定）与网关 W25Q64 断网历史缓存补传识别（补传期间自动跳过实时告警与自动联动）；
  - 自定义传感数据导出弹窗（支持任意指标组合勾选、一键排除故障通道、快捷时间预设与精确起止日期 CSV 导出）。
- **远程控制与云边协同自动联动**：
  - 5 路执行器通道（`fan` / `pump` / `light` / `valve` / `relay`）支持手动远程开关、硬件 ACK 闭环回执确认与控制审计历史；
  - 支持全局「手动 / 自动联动」模式切换与带回差（滞回）+ 冷却防抖的阈值联动规则增删改；
  - 每次模式或规则变更自动以 Retained 消息发布至 MQTT `farm/control/rules`，同步落盘到网关 W25Q64 以便断网边缘自治。
- **全部趋势（`/dashboard?view=trends`）**：
  - 6 项指标实时与多周期历史聚合（`live` / `30m` / `1h` / `6h` / `12h` / `24h` / `7d` / `8w` / `12m` / `5y` / 自定义区间）；
  - 缺失时间桶保留为 `null` 并断开曲线与渐变填充，避免将无数据误绘为 0。
- **异常告警中心（`/dashboard?view=alerts`）**：
  - 服务端持续超限状态机（默认连续超限 60 秒触发、连续正常 30 秒恢复），支持一般/严重分级升级、多人共享确认与备注、自定义规则时长及跳转告警时段趋势。
- **监测日志中心（`/dashboard?view=logs`）**：
  - PostgreSQL `monitoring_logs` 持久化全链路事件（传感采集、设备控制、自动联动、环境告警、账户安全、系统运行）；
  - 支持五级日志等级（`严重` / `错误` / `警告` / `信息` / `调试`）、日期时间范围与快捷预设、模块筛选、关键词搜索、结构化 JSON 详情展开、实时追踪及按筛选条件导出 CSV / TXT（最高 10,000 条）。
- **AI 农事助手与账户安全**：
  - 接入 OpenAI 兼容接口，结合最新健康传感器数据提供农事诊断建议，支持多 API Key 轮询与排队防抖；
  - Session Cookie 鉴权、一次性图形验证码、用户名/密码管理与深浅色主题切换。

---

## 快速启动与部署

### 1. 环境准备

复制配置模板并填写 PostgreSQL、Session 密钥、MQTT 及可选 AI 参数：

```powershell
Copy-Item backend\.env.example .env
```

安装依赖并构建前端：

```powershell
.\.venv\Scripts\pip.exe install -r backend\requirements.txt
npm --prefix frontend install
npm --prefix frontend run build
```

### 2. 初始化数据库表结构

按需运行幂等初始化脚本（均不破坏现有业务数据；`monitoring_logs` 表会在后端启动时自动建表）：

```powershell
# 账户表：执行 backend/init_users_table.sql
.\.venv\Scripts\python.exe backend/init_alerts.py
.\.venv\Scripts\python.exe backend/init_device_control.py
```

### 3. 运行服务

```powershell
# 生产模式（Flask 同源托管 frontend/dist，监听 0.0.0.0:5000）
Set-Location backend
..\.venv\Scripts\python.exe app.py

# 前端开发热更新模式（5173 端口，自动代理 /api 与 /auth 到 5000）
npm --prefix frontend run dev
```

---

## 核心 API 概览

| 分类 | 接口 | 说明 |
| :--- | :--- | :--- |
| **数据与趋势** | `POST /api/sensor_data` / `GET /api/stream` | EMQX 传感入库与 SSE 实时推送（含心跳与命名事件） |
| | `GET /api/latest` / `/api/stats` / `/api/trend` / `/api/export` / `/api/ranges` | 最新读数、24h 统计、多周期趋势、CSV 导出与阈值源 |
| **设备与联动** | `POST /api/devices/control` / `POST /api/control_ack` | 单设备 MQTT 控制下发与 EMQX 硬件 ACK 回执接收 |
| | `GET /api/devices/status` / `GET /api/devices/history` | 设备最新确认态与控制审计记录 |
| | `GET/PUT/POST/DELETE /api/automation/*` | 手/自动模式切换、规则管理与 MQTT Retained 同步 |
| **告警中心** | `GET /api/alerts` / `/summary` / `/<id>` / `/rules` | 告警分页检索、摘要、详情与规则读取 |
| | `POST /api/alerts/<id>/ack` / `PUT /api/alerts/rules` | 共享告警确认与规则更新（需 `X-Alert-CSRF`） |
| **监测日志** | `GET /api/logs` / `GET /api/logs/export` / `POST /api/logs/client` | 多级分页检索、CSV/TXT 导出与客户端事件记录 |
| **AI 与认证** | `POST /api/ai/ask` / `GET /api/ai/status` | AI 农事问答与配置状态 |
| | `/auth/captcha` / `/login` / `/register` / `/logout` / `/status` / `/profile` / `/password` | 验证码、登录注册会话与账户资料管理 |
| **健康检查** | `GET /health` | 服务健康探针 |

---

## 测试与验证

```powershell
# 后端单元测试（设置 ALERT_TEST_DSN 时额外执行独立临时 Schema 真库并发测试）
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -p "test_*.py" -v

# 前端单元测试与生产构建
npm --prefix frontend test
npm --prefix frontend run build
```

详细前端开发说明见 [frontend/README.md](frontend/README.md)，工程架构与协作约定见 [AGENTS.md](AGENTS.md)。
