# 阈值单一数据源统一（RANGES）— 设计文档

日期：2026-08-17
状态：已获用户批准

## 背景与目标

传感器适宜阈值目前存在两份（实际三份）副本，值略有差异：

1. **后端** `backend/routes/ai.py` 的 `RANGES`：每项只有 `min/max`（适宜区间），用于 AI 提示词的状态描述
2. **前端** `frontend/static/js/dashboard/gauges.js` 的 `getStatusDetails`：三档状态模型（good/warning/alert）+ 每档中文文案，用于仪表盘徽章、toast 告警
3. **前端** `frontend/templates/dashboard.html` 的 6 个硬编码 `range-hint`（"适宜 6.0~7.5" 等）

实际数值差异仅两处：`soil_humi`（后端适宜 30~70 vs 前端 good 40~70）、`light`（后端适宜 2000~10000 vs 前端 good 3000~10000）。

目标：阈值收敛为**单一数据源**，仪表盘状态徽章、toast 告警、AI 提示词、range-hint 全部由同一份数据驱动，结构上不可能再出现不一致。

## 已确认的决策

| 决策点 | 选择 | 理由 |
|---|---|---|
| 本次范围 | 仅做阈值统一；CSS 拆分评估留到下一轮 | 两项独立，逐项推进 |
| 冲突数值 | 以前端三档模型为基准（soil 40~70、light 3000~10000） | 前端文案更细且有农学依据；AI 建议与仪表盘口径一致 |
| 统一范围 | 含 dashboard.html 的 6 个 range-hint | 消除第三处数值副本 |
| 数据归属 | 方案 A：后端 Python 模块 `core/ranges.py` 为唯一数据源（数值+文案） | 真·单一数据源，改一处即可；与 CLAUDE.md 建议的 `window.RANGES` 注入一致 |
| 注入方式 | dashboard 模板内联 `<script>` 注入 `window.RANGES` | 复用既有 `window.ICON_SPRITE` / `window.logoutUrl` 模式 |
| 验证方式 | 手工验证清单 + 导入时不变式校验 | 项目无 pytest 设施，沿用上一次重构的验证方式 |

## 统一数据结构（`backend/core/ranges.py`，新建）

每项指标一张**有序 band 表**（上限升序，末档 `max: None` 表无穷）。`min/max` 不单独存储，由 good band 推导——适宜区间与状态判定结构上不可能不一致：

```python
RANGES = {
    'temp': {
        'name': '空气温度', 'unit': '℃',
        'bands': [
            {'max': 10,    'state': 'alert',   'text': '低温 · 防寒冻',  'inclusive': False},
            {'max': 18,    'state': 'warning', 'text': '偏凉 · 注意保温', 'inclusive': False},
            {'max': 28,    'state': 'good',    'text': '舒适 · 生长旺盛'},
            {'max': 35,    'state': 'warning', 'text': '偏热 · 适当通风'},
            {'max': None,  'state': 'alert',   'text': '高温 · 防热害'},
        ],
    },
    'air_humi':   { 'name': '空气湿度', 'unit': '%',   'bands': [
        {'max': 30,   'state': 'alert',   'text': '干燥 · 增湿',      'inclusive': False},
        {'max': 45,   'state': 'warning', 'text': '偏干 · 注意',      'inclusive': False},
        {'max': 75,   'state': 'good',    'text': '适宜 · 健康'},
        {'max': 85,   'state': 'warning', 'text': '偏湿 · 注意排湿'},
        {'max': None, 'state': 'alert',   'text': '过湿 · 防病害'},
    ]},
    'soil_humi':  { 'name': '土壤湿度', 'unit': '%',   'bands': [
        {'max': 30,   'state': 'alert',   'text': '干旱 · 立即灌溉',  'inclusive': False},
        {'max': 40,   'state': 'warning', 'text': '偏干 · 准备灌溉',  'inclusive': False},
        {'max': 70,   'state': 'good',    'text': '适宜 · 墒情良好'},
        {'max': 80,   'state': 'warning', 'text': '偏湿 · 注意'},
        {'max': None, 'state': 'alert',   'text': '过湿 · 排水防涝'},
    ]},
    'light':      { 'name': '光照强度', 'unit': 'lux', 'bands': [
        {'max': 2000,  'state': 'alert',   'text': '光照极低 · 补光',  'inclusive': False},
        {'max': 3000,  'state': 'warning', 'text': '光照不足 · 补光',  'inclusive': False},
        {'max': 10000, 'state': 'good',    'text': '光强适宜 · 健康'},
        {'max': 12000, 'state': 'warning', 'text': '偏强 · 注意'},
        {'max': None,  'state': 'alert',   'text': '光强过强 · 遮阴'},
    ]},
    'ph':         { 'name': '土壤pH值', 'unit': '',   'bands': [
        {'max': 5.5, 'state': 'alert',   'text': '极酸 · 需改良',    'inclusive': False},
        {'max': 6.0, 'state': 'warning', 'text': '偏酸性 · 注意调节', 'inclusive': False},
        {'max': 7.5, 'state': 'good',    'text': '中性 · 适宜'},
        {'max': 8.0, 'state': 'warning', 'text': '偏碱性 · 注意调节'},
        {'max': None, 'state': 'alert',  'text': '极碱 · 需改良'},
    ]},
    'co2':        { 'name': 'CO₂浓度', 'unit': 'ppm', 'bands': [
        {'max': 300,  'state': 'alert',   'text': '浓度极低 · 光合停滞', 'inclusive': False},
        {'max': 400,  'state': 'warning', 'text': '偏低 · 光合减弱',   'inclusive': False},
        {'max': 800,  'state': 'good',    'text': '正常 · 生长佳'},
        {'max': 1000, 'state': 'warning', 'text': '偏高 · 注意'},
        {'max': None, 'state': 'alert',   'text': '过高 · 注意通风'},
    ]},
}

def get_min_max(key):      # 由 good band 推导适宜区间 (min, max)
def get_status(value, key) # 从 ai.py 迁入；AI 提示词使用
```

### 最终数值表（band 边界与文案原样继承前端三档模型）

| 指标 | band 边界 | 适宜区间（min~max） |
|------|-----------|---------------------|
| temp | 10 / 18 / 28 / 35 | 18~28（不变） |
| air_humi | 30 / 45 / 75 / 85 | 45~75（不变） |
| soil_humi | 30 / 40 / 70 / 80 | **40~70**（原后端 30~70，收紧） |
| light | 2000 / 3000 / 10000 / 12000 | **3000~10000**（原后端 2000~10000，收紧） |
| ph | 5.5 / 6.0 / 7.5 / 8.0 | 6.0~7.5（不变） |
| co2 | 300 / 400 / 800 / 1000 | 400~800（不变） |

模块内附**导入时不变式校验**：每项有且仅有一个 good band、band 上限严格升序——违反立即启动报错。

边界语义：band 上限是否包含边界值由可选字段 `inclusive` 控制（缺省 True 含边界）。原 switch 的约定是 good 以下两档上限不含边界（`value < cap`）、good 及以上含边界（`value <= cap`），故 alert/warning 低位两档标记 `inclusive: False` 以保持逐字等价。

## 后端改动

- **`core/ranges.py`（新建）**：上述结构 + `get_min_max(key)` + `get_status(value, key)`（内部经 `get_min_max` 取区间，输出文案格式与 ai.py 原版一致）+ 导入时校验
- **`routes/ai.py`**：删除本地 `RANGES` 常量与 `get_status` 函数，改为 `from core.ranges import RANGES, get_status`。`format_sensor_data` 的适宜范围文案自动跟随新值，AI 建议与仪表盘口径一致
- **`routes/views.py`**：`dashboard()` 路由额外传入 `ranges=RANGES`
- **`frontend/templates/dashboard.html`**：页面级配置脚本区新增：

```html
window.RANGES = {{ ranges | tojson }};
```

与既有 `window.ICON_SPRITE` / `window.logoutUrl` 注入模式一致；Flask 的 `tojson` 过滤器自动做 script 上下文转义，且数据全部为代码内常量、无用户输入，无 XSS 风险。登录/注册页不需要 RANGES，不注入。

`routes/api.py`、SSE 推送链路、DB 均不受影响。

## 前端改动

- **`gauges.js` — `getStatusDetails` 数据驱动化**：原 48 行 switch 换成通用 band 遍历，指标键从混合命名（`airTemp`/`soilMoisture`…）统一为后端字段名（`temp`/`soil_humi`…）：

```js
function getStatusDetails(value, metric) {
    const r = window.RANGES && window.RANGES[metric];
    if (!r || value === null || value === undefined) return { state: 'good', text: '' };
    for (const band of r.bands) {
        if (band.max === null) return { state: band.state, text: band.text };
        if (value < band.max || (band.inclusive !== false && value === band.max)) {
            return { state: band.state, text: band.text };
        }
    }
    return { state: 'good', text: '' };
}
```

边界语义与原 switch 逐字一致：band 上限是否含边界由 `inclusive` 字段控制（缺省 true 含边界），good 以下两档（alert/warning 低位）标记 `inclusive: False` 即上限不含边界——如 temp=18.0 落 good（原 `value < 18` 跳过 warning 档）、temp=28.0 落 good（原 `value <= 28`）。`updateUI` 内 `updateMetricUI` 调用全部改传后端键；`previousStates` 状态记忆表、toast 里的 `metricChinese` 本地表的键同步改为后端字段名，其中 `metricChinese` 表直接删除、改读 `RANGES[metric].name`（顺带把 "CO2 浓度" 统一为后端写法 "CO₂浓度"）。
- **range-hint 渲染**：dashboard.html 的 6 个 `<span class="range-hint">` 加 `data-metric="ph"` 等属性、内容清空；`gauges.js` 初始化时从 `window.RANGES` 填充，格式统一为 `适宜 {min}~{max}{unit}`（整数不显示小数位；pH 无单位例外保留一位小数，如 "适宜 6.0~7.5"；其余如 "适宜 400~800ppm"）。注意两处数值变化：soil「适宜 30%~70%」→「适宜 40~70%」、light「适宜 2000~10000 lux」→「适宜 3000~10000lux」——原 hint 硬编码的是后端值，统一后以前端值为准，属预期修正。
- **仪表盘填充比例（`percentValue`）不动**：这是 UI 几何刻度（如 ph/14、co2/2000、light/15000），不是阈值，留在 gauges.js，不进 RANGES。
- **其余模块零改动**：sse.js / stats.js / chart.js / ai-chat.js 等不涉及阈值。

## 错误处理与降级

- `ranges.py` 导入时不变式校验：配置写错在启动时立即暴露
- `window.RANGES` 缺失（如直接静态打开模板）或 metric 键未知 → `getStatusDetails` 返回空状态文本，不抛异常，与现有 `--` 初始态一致
- `value` 为 null/undefined → 跳过 band 判定（与现在行为一致）
- 边界值恰好等于阈值（如 18℃、40%）：band 遍历 `<=` 语义与原 switch 一致

## 验证清单

1. `python -c` 导入 `core.ranges`，打印 6 项 `get_min_max` 结果，与数值表逐项比对
2. 启动 `app.py` + `test_mqtt.py` 灌数据，打开 dashboard 人工核对：
   - 6 个状态徽章文案与原版**完全一致**（前端三档模型为基准，band 判定与原 switch 逐字等价，徽章不应有任何变化）
   - range-hint 全部由 `window.RANGES` 渲染；soil 变为「适宜 40~70%」、light 变为「适宜 3000~10000lux」，其余四项数值不变（原 hint 写的是后端值，属预期修正）
   - toast/日志的状态迁移告警行为不回归
3. 发一次 AI 咨询，确认提示词中适宜范围已变为 soil 40~70%、light 3000~10000 lux
4. 确认 `/api/stream`、`/api/latest`、`/api/stats` 无回归

## 不在本次范围

- CSS 拆分评估（`style.css` 2114 行单文件）——下一轮单独评估
- 仪表盘填充比例刻度（percentValue）进入 RANGES——属 UI 呈现，非阈值
- 新增指标/作物档案等阈值扩展——YAGNI
