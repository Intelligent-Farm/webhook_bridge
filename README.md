# webhook_bridge
A bridge to contact firmware and Web

## 异常告警中心

告警在后端随新读数计算，浏览器关闭后仍会记录。侧栏「告警中心」、顶部铃铛和概览「环境观察」均可进入；支持等级、状态、指标和日期筛选、分页、共享确认、处理备注、事件详情及对应时段趋势。

### 首次启用／部署升级

先配置根目录 `.env` 的 PostgreSQL 参数，再在项目根目录执行：

```powershell
.\.venv\Scripts\python.exe backend/init_alerts.py
npm.cmd --prefix frontend run build
```

随后重启 Flask。没有 `.venv` 时使用已安装 `backend/requirements.txt` 的 Python 环境。初始化脚本只添加告警相关表、索引和缺失的默认规则，可重复运行，不修改现有传感器、账户或告警记录。**必须先初始化再启动新版后端**：上报数据与告警状态在同一事务内提交，缺少告警表时上报会失败而不会只保存一半。

### 时间与处理规则

- 六指标默认连续超限 **60 秒**触发，连续正常 **30 秒**恢复；一般／严重等级沿用 `backend/core/ranges.py`。
- 同指标同方向的持续异常合并。持续严重达到触发时长后升级原告警，重新待确认，保留之前的确认记录与历史最高等级。
- 源时间与服务端接收时间均需满足持续时长。相邻有效上报间隔超过 **35 秒**、缺失值或过期数据会重置未完成计时，不会自动恢复已有告警。重复和乱序样本不推进判断；超前超过 5 秒的时间戳不参与判断。
- 相反方向的异常分别记录；只有持续处于正常范围才能恢复，因此从偏低直接变为偏高不会被视为恢复。
- 所有已登录用户共同确认，记录确认人、时间与最多 1000 字备注。确认表示已知晓，不改变环境恢复状态。多人同时确认保留首次结果；升级后旧版本确认返回冲突，要求刷新核对。
- 所有已登录用户可按指标启停告警、设置 1–86400 秒触发／恢复时间。阈值只读。规则变更记录修改人和前后配置，重置该指标未完成计时；停用后已有告警仍可更新、升级和恢复。
- 侧栏与铃铛统计全部待确认记录，包含已恢复但未确认的告警。首次加载不提示历史通知，新的触发和升级只提示一次。
- 时间存储为 UTC，界面按浏览器时区显示；从告警进入趋势时包含前后 5 分钟上下文。不会从已有历史传感器数据补建旧告警。

### 后端与接口

`core/alert_engine.py` 是纯状态机；`core/alert_store.py` 管理 PostgreSQL 事务与行锁；`routes/alerts.py` 提供登录保护接口。规则、计时状态、告警和确认历史都持久化，重启不会清空。确认及规则写入额外验证 `X-Alert-CSRF`，令牌由摘要或规则 GET 返回。

| 接口 | 说明 |
|---|---|
| `GET /api/alerts` | 列表；status、metric、level、unconfirmed、start、end、page、page_size 筛选 |
| `GET /api/alerts/summary` | 待确认数量、当前告警指标和 CSRF 令牌 |
| `GET /api/alerts/<id>` | 详情、触发阈值快照与事件历史 |
| `POST /api/alerts/<id>/ack` | `{version,note}` 共同确认 |
| `GET /api/alerts/rules` | 六指标规则、阈值和 CSRF 令牌 |
| `PUT /api/alerts/rules` | `{rules:[...]}` 保存六项带版本的共享规则 |

SSE 使用独立的 `alerts` 命名事件，与传感器数据分开。每 15 秒、恢复连接及返回可见页面时重新查询告警，修复漏收的更新。当前 SSE 注册表仍为单进程内存结构；多进程部署时，跨进程页面通过定期查询同步，实时通知不保证跨进程送达。

### 验证

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -p 'test_*.py' -v
npm.cmd --prefix frontend run test -- --maxWorkers 2
npm.cmd --prefix frontend run build
```

真实数据库测试在 `backend/tests/test_alert_database.py`。显式设置 `ALERT_TEST_DSN` 后运行该文件，会创建独立随机测试 schema 并在结束后删除，测试不会写入业务表；未设置时跳过数据库测试。需有创建 schema 的权限。并发测试使用两个独立连接验证共同确认。

可使用 `backend/tests/preview_server.py` 和 `http://localhost:5055/__preview` 查看标有「测试数据预览」的示例告警；预览确认与规则仅保存在该进程内存中，不影响实际温室。详细前端说明见 [frontend/README.md](frontend/README.md)。
