# 智农云枢前端

重新设计的 React + TypeScript + Vite 界面。生产页面使用 Flask 真实接口；`frontend_legacy` 仅保留为旧版存档。

## 启动

在项目根目录安装并启动前端：

```powershell
npm --prefix frontend install
npm --prefix frontend run dev
```

后端按根目录 `.env.example` 配置 PostgreSQL 和 Session 密钥，再在 `backend` 目录运行 `python app.py`。Vite 的 5173 端口将 `/api`、`/auth` 代理到 5000。

生产先执行 `npm --prefix frontend run build`，Flask 从 `frontend/dist` 提供页面和静态文件。

## 交互

- 登录/注册、验证码刷新、恢复会话、资料与密码修改、退出登录。
- 六项实时指标、后端统一阈值、24 小时均值与范围、数据过期提醒。
- 拖动侧栏边缘调宽；双击恢复 232px；聚焦后方向键调宽，Home/End 调至边界；可折叠且保存偏好。
- 主页面原趋势区域替换为同尺寸远程设备控制台，可分别控制风机、水泵、补光灯、电磁阀和继电器。每次向后端发送一个设备及数字 `0/1`；界面状态表示最近成功下发，不表示硬件回执。
- 点击指标卡片会进入“全部趋势”并直接放大对应指标，保留卡片与趋势联动。
- 侧栏“全部趋势”直接切换整个主面板，显示六张独立刻度图并统一时间范围，默认使用“实时”；点击任意卡片可在主面板内放大，返回后保留所选时间范围。
- AI 支持三轮历史、排队提示和停止等待。停止等待会取消浏览器等待，后端已经开始的模型请求仍可能继续完成。
- 农事助手入口为可拖动吸附胶囊，松手后靠近主面板左/右边缘并记住位置；桌面端静止时缩入边缘，只露出助手图标，悬浮、键盘聚焦或拖动时滑出；触屏端保持完整可点击入口，手机端收为圆形按钮。环境观察栏与趋势图等高，消息在栏内独立滚动。
- 运行日志仅记录当前浏览器的连接与读数，按用户保留最多 200 条，可导出；并非服务器日志。
- 告警中心通过侧栏、顶栏铃铛或环境观察进入；列表支持状态、指标、等级、日期、待确认筛选与分页。确认与恢复分开，保存共享确认人和备注。
- 告警详情展示历史最高等级、当前状态、触发阈值及事件历程，可跳到包含该异常时段的放大趋势。规则弹窗只调整启停和持续秒数，阈值只读；多人修改冲突时要求重新加载。
- 告警通过同一 SSE 连接的独立命名事件更新，首次加载静默，触发或升级后提示，15 秒定期查询补偿漏消息。新部署需先运行 `python backend/init_alerts.py`，见根目录 README。
- 明暗主题与手机布局，字体自托管。

## 验证

```powershell
npm --prefix frontend test
npm --prefix frontend run build
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```

资源紧张时可使用 `npm.cmd --prefix frontend run test -- --maxWorkers 2`，避免并行加载图表测试造成超时。

浏览器测试使用隔离预览（需先构建）：

```powershell
.\.venv\Scripts\python.exe backend/tests/preview_server.py
```

访问 `http://127.0.0.1:5055/__preview`，使用测试会话和固定测试读数，页面标记“测试数据预览”。此脚本只监听本机、不接入生产数据库或外部 AI，也不会创建真实用户。正式应用没有这个入口。测试替身验证不等于完成 PostgreSQL、TimescaleDB、EMQX 和外部 AI 的现场联调。

## 代码分工

`api` 固定后端契约，`hooks` 管理数据与连接生命周期，`lib/sensors.ts` 管理展示转换，`pages` 组织页面，`components/dashboard` 分离设备控制、趋势、AI、设置和日志。设备控制由 `/api/devices/control` 发布至 MQTT 主题 `farm/control/set`。阈值只能取自 `/api/ranges`；原始缺失读数以 null 表示，统计和 CSV 保留原始语义；趋势图设置 connectNulls={false}，缺失点处曲线和渐变填充直接断开，悬浮提示标注“暂无数据”；真实 0 保留。整段无有效数据时显示“暂无数据”，不补零也不绘制零基线，接口失败单独提示。

### 视觉与动效

趋势图共用 `TrendChart`，使用指标同色渐变面积、独立刻度和主题化提示。卡片、表单、弹窗采用统一圆角和配色。侧栏折叠平滑过渡，拖动时禁用宽度动画；页面和弹窗轻量进入，所有装饰动效遵循 `prefers-reduced-motion`。
