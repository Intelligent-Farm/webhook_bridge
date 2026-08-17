# 阈值单一数据源统一（RANGES）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把传感器阈值从三份副本（`routes/ai.py` RANGES、`gauges.js` getStatusDetails、`dashboard.html` range-hint）收敛为 `backend/core/ranges.py` 单一数据源，经 `window.RANGES` 注入前端驱动全部状态判定。

**Architecture:** 新建 `core/ranges.py` 存每项指标的 band 表（上限升序、末档 `max=None` 表无穷），适宜区间由唯一 good band 推导；后端 AI 提示词经 `get_min_max()`/`get_status()` 读取，前端经模板 `tojson` 注入的 `window.RANGES` 做通用 band 遍历。前端三档模型为基准，band 边界与文案原样继承现有 `gauges.js`，徽章判定与改动前逐字等价。

**Tech Stack:** Flask + Jinja2（`tojson` 过滤器）、原生 ES Modules、psycopg2。不引入测试设施（沿用项目手工验证方式）。

## Global Constraints

- 唯一数据源：`backend/core/ranges.py`；前后端均不得再维护阈值副本
- 适宜区间：soil_humi **40~70**、light **3000~10000**、temp 18~28、air_humi 45~75、ph 6.0~7.5、co2 400~800（前端三档模型为基准，仅后两项相对旧后端值收紧）
- band 表约束：上限严格升序、末档 `max=None`、每项有且仅有一个 good band、good band 的 max 不为 None；违反则启动失败
- 前端判定语义与原 switch **逐字等价**：band 上限是否含边界由 `inclusive` 字段控制（缺省 true 含边界）；good 以下两档（alert/warning 低位）上限不含边界（`<`），good 及以上含边界（`<=`）——故这 12 个低位档标记 `'inclusive': False`（如 temp=18.0 落 good、temp=28.0 落 good）
- metric 键统一用后端字段名：`temp` / `air_humi` / `soil_humi` / `light` / `ph` / `co2`
- range-hint 格式统一 `适宜 {min}~{max}{unit}`，整数不显示小数位（`Number.isInteger`）
- 注入用 Flask `tojson` 过滤器（script 上下文安全转义）；数据全为代码常量，无用户输入
- 状态徽章文案与改动前**完全一致**；仅 range-hint 中 soil、light 两项数值变化（原写的是旧后端值）
- `window.RANGES` 缺失或 metric 未知 → 前端降级为空状态文本，不抛异常
- 版本号统一 bump：所有模板 `?v=2.1.0` → `?v=2.2.0`（dashboard/login/register 共 3 个文件）
- 提交信息中文，末尾带 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>` 尾注
- 运行命令前置：`cd backend`；`python` 指项目 venv 中的解释器（仓库根有 `venv/`）

## 文件结构

| 文件 | 操作 | 职责 |
|---|---|---|
| `backend/core/ranges.py` | 新建 | 阈值 band 表唯一数据源 + `get_min_max` + `get_status` + 导入时校验 |
| `backend/routes/ai.py` | 修改 | 删除本地 RANGES/get_status，改从 `core.ranges` 导入 |
| `backend/routes/views.py` | 修改 | dashboard 渲染时传 `ranges=RANGES` |
| `frontend/templates/dashboard.html` | 修改 | 注入 `window.RANGES`；6 个 range-hint 加 `data-metric`、内容清空；版本号 bump |
| `frontend/templates/login.html` / `register.html` | 修改 | 仅版本号 bump（CSS 不变，缓存统一失效） |
| `frontend/static/js/dashboard/gauges.js` | 重写 | getStatusDetails 数据驱动化、键名统一、range-hint 渲染 |
| `CLAUDE.md` | 修改 | 更新架构描述、版本号，移除已完成的后续优化项 |

依赖链：Task 1（ranges.py）→ Task 2（ai.py 消费）→ Task 3（注入 window.RANGES）→ Task 4（前端消费 + 端到端验证）。

---

### Task 1: 新建 `core/ranges.py` 唯一数据源

**Files:**
- Create: `backend/core/ranges.py`

**Interfaces:**
- Produces:
  - `RANGES: dict` — 键为字段名，值为 `{'name': str, 'unit': str, 'bands': [{'max': number|None, 'state': 'good'|'warning'|'alert', 'text': str}, ...]}`（Task 2/3/4 消费）
  - `get_min_max(key: str) -> tuple[min|None, max]` — 由 good band 推导适宜区间（Task 2 消费）
  - `get_status(value, key) -> str` — 返回「偏低/正常/偏高（适宜范围 …）」文案（Task 2 消费）
  - `_validate(ranges: dict) -> None` — 不变式校验，违规抛 `ValueError`（模块导入时对 `RANGES` 调用一次）

- [ ] **Step 1: 写入模块完整代码**

```python
"""
传感器适宜阈值单一数据源模块

本模块是阈值与状态文案的唯一来源:
    - 后端 AI 提示词(routes/ai.py)经 get_status()/get_min_max() 读取
    - 前端仪表盘(routes/views.py → dashboard.html)经 window.RANGES 注入读取

结构约定:
    - 每项指标一张有序 band 表:上限升序,末档 max=None 表示无穷
    - band 上限是否含边界由可选字段 inclusive 控制(缺省 True 含):
      good 以下两档(alert/warning 低位)标记 inclusive=False,
      与原前端 switch 的 < 语义逐字等价(如 temp=18.0 落 good 档)
    - 适宜区间(min/max)不单独存储,由唯一的 good band 推导,
      与状态判定在结构上不可能不一致
    - 模块导入时执行 _validate() 不变式校验,配置错误立即启动失败

阈值以原前端三档模型为基准(2026-08-17 统一):
    soil_humi 适宜 40~70(原后端 30~70)、light 适宜 3000~10000(原后端 2000~10000)
"""
# ==============================================================================
# RANGES - 传感器阈值 band 表(单一数据源)
# 功能: 定义各传感器指标的三档状态区间与展示文案
# ==============================================================================
RANGES = {
    'temp': {
        'name': '空气温度', 'unit': '℃',
        'bands': [
            {'max': 10,   'state': 'alert',   'text': '低温 · 防寒冻',  'inclusive': False},
            {'max': 18,   'state': 'warning', 'text': '偏凉 · 注意保温', 'inclusive': False},
            {'max': 28,   'state': 'good',    'text': '舒适 · 生长旺盛'},
            {'max': 35,   'state': 'warning', 'text': '偏热 · 适当通风'},
            {'max': None, 'state': 'alert',   'text': '高温 · 防热害'},
        ],
    },
    'air_humi': {
        'name': '空气湿度', 'unit': '%',
        'bands': [
            {'max': 30,   'state': 'alert',   'text': '干燥 · 增湿',      'inclusive': False},
            {'max': 45,   'state': 'warning', 'text': '偏干 · 注意',      'inclusive': False},
            {'max': 75,   'state': 'good',    'text': '适宜 · 健康'},
            {'max': 85,   'state': 'warning', 'text': '偏湿 · 注意排湿'},
            {'max': None, 'state': 'alert',   'text': '过湿 · 防病害'},
        ],
    },
    'soil_humi': {
        'name': '土壤湿度', 'unit': '%',
        'bands': [
            {'max': 30,   'state': 'alert',   'text': '干旱 · 立即灌溉',  'inclusive': False},
            {'max': 40,   'state': 'warning', 'text': '偏干 · 准备灌溉',  'inclusive': False},
            {'max': 70,   'state': 'good',    'text': '适宜 · 墒情良好'},
            {'max': 80,   'state': 'warning', 'text': '偏湿 · 注意'},
            {'max': None, 'state': 'alert',   'text': '过湿 · 排水防涝'},
        ],
    },
    'light': {
        'name': '光照强度', 'unit': 'lux',
        'bands': [
            {'max': 2000,  'state': 'alert',   'text': '光照极低 · 补光', 'inclusive': False},
            {'max': 3000,  'state': 'warning', 'text': '光照不足 · 补光', 'inclusive': False},
            {'max': 10000, 'state': 'good',    'text': '光强适宜 · 健康'},
            {'max': 12000, 'state': 'warning', 'text': '偏强 · 注意'},
            {'max': None,  'state': 'alert',   'text': '光强过强 · 遮阴'},
        ],
    },
    'ph': {
        'name': '土壤pH值', 'unit': '',
        'bands': [
            {'max': 5.5,  'state': 'alert',   'text': '极酸 · 需改良',   'inclusive': False},
            {'max': 6.0,  'state': 'warning', 'text': '偏酸性 · 注意调节', 'inclusive': False},
            {'max': 7.5,  'state': 'good',    'text': '中性 · 适宜'},
            {'max': 8.0,  'state': 'warning', 'text': '偏碱性 · 注意调节'},
            {'max': None, 'state': 'alert',   'text': '极碱 · 需改良'},
        ],
    },
    'co2': {
        'name': 'CO₂浓度', 'unit': 'ppm',
        'bands': [
            {'max': 300,  'state': 'alert',   'text': '浓度极低 · 光合停滞', 'inclusive': False},
            {'max': 400,  'state': 'warning', 'text': '偏低 · 光合减弱',   'inclusive': False},
            {'max': 800,  'state': 'good',    'text': '正常 · 生长佳'},
            {'max': 1000, 'state': 'warning', 'text': '偏高 · 注意'},
            {'max': None, 'state': 'alert',   'text': '过高 · 注意通风'},
        ],
    },
}


def _validate(ranges=RANGES):
    """
    不变式校验:band 表结构违规立即抛 ValueError(启动失败)

    校验规则:
        1. 每项有且仅有一个 good band
        2. good band 的 max 不为 None(适宜区间必须有上限)
        3. 末档 max 必须为 None,其余各档 max 不得为 None
        4. 各档上限严格升序
    """
    for key, r in ranges.items():
        bands = r['bands']
        if not bands:
            raise ValueError(f"RANGES[{key}] band 表不能为空")
        if bands[-1]['max'] is not None:
            raise ValueError(f"RANGES[{key}] 末档 max 必须为 None")
        caps = [b['max'] for b in bands[:-1]]
        if any(c is None for c in caps):
            raise ValueError(f"RANGES[{key}] 仅末档允许 max=None")
        if any(caps[i] >= caps[i + 1] for i in range(len(caps) - 1)):
            raise ValueError(f"RANGES[{key}] band 上限必须严格升序")
        good = [b for b in bands if b['state'] == 'good']
        if len(good) != 1 or good[0]['max'] is None:
            raise ValueError(f"RANGES[{key}] 应有且仅有一个带上限的 good band")


def get_min_max(key):
    """
    由 good band 推导适宜区间 (min, max)

    参数:
        key: 传感器字段名

    返回:
        tuple: (min, max);min 为 good band 前一档的上限(若 good 为首档则为 None)
    """
    bands = RANGES[key]['bands']
    good_idx = next(i for i, b in enumerate(bands) if b['state'] == 'good')
    min_value = bands[good_idx - 1]['max'] if good_idx > 0 else None
    return min_value, bands[good_idx]['max']


def get_status(value, key):
    """
    获取传感器数据状态
    根据传感器值和适宜范围判断数据状态:偏低、正常或偏高。

    参数:
        value: 传感器数值
        key: 传感器字段名(用于查找对应的 band 定义)

    返回:
        str: 状态描述字符串,如"正常（适宜范围 18℃~28℃）"
    """
    if value is None:
        return '数据缺失'
    r = RANGES[key]
    min_value, max_value = get_min_max(key)
    if value < min_value:
        return f'偏低（适宜范围 {min_value}{r["unit"]}~{max_value}{r["unit"]}）'
    elif value > max_value:
        return f'偏高（适宜范围 {min_value}{r["unit"]}~{max_value}{r["unit"]}）'
    else:
        return f'正常（适宜范围 {min_value}{r["unit"]}~{max_value}{r["unit"]}）'


_validate()
```

- [ ] **Step 2: 验证导入与数值**

Run:

```bash
cd backend && python - <<'EOF'
from core.ranges import RANGES, get_min_max, get_status

# 6 项适宜区间与设计表逐项比对
expected = {'temp': (18, 28), 'air_humi': (45, 75), 'soil_humi': (40, 70),
            'light': (3000, 10000), 'ph': (6.0, 7.5), 'co2': (400, 800)}
for k, (lo, hi) in expected.items():
    assert get_min_max(k) == (lo, hi), (k, get_min_max(k))

# 状态文案与原 ai.py 格式一致,适宜区间用新值
assert get_status(32.5, 'soil_humi') == '偏低（适宜范围 40%~70%）'
assert get_status(2500, 'light') == '偏低（适宜范围 3000lux~10000lux）'
assert get_status(22.0, 'temp') == '正常（适宜范围 18℃~28℃）'
assert get_status(36.0, 'temp') == '偏高（适宜范围 18℃~28℃）'
assert get_status(None, 'ph') == '数据缺失'
assert get_status(6.5, 'ph') == '正常（适宜范围 6.0~7.5）'

# 边界语义:inclusive 标志(good 以下两档上限不含边界,good 及以上缺省含边界)
for k in RANGES:
    assert RANGES[k]['bands'][0].get('inclusive') is False, k
    assert RANGES[k]['bands'][1].get('inclusive') is False, k
    assert 'inclusive' not in RANGES[k]['bands'][2], k
assert get_status(18, 'temp') == '正常（适宜范围 18℃~28℃）'
assert get_status(40, 'soil_humi') == '正常（适宜范围 40%~70%）'

print('OK: 6 项 min/max 与状态文案全部符合预期,共', len(RANGES), '项指标')
EOF
```

Expected: prints `OK: 6 项 min/max 与状态文案全部符合预期,共 6 项指标`，无 AssertionError。

- [ ] **Step 3: 验证不变式校验生效（构造违规配置应抛 ValueError）**

Run:

```bash
cd backend && python - <<'EOF'
from core import ranges

bad = {'temp': {'name': '空气温度', 'unit': '℃', 'bands': [
    {'max': 18, 'state': 'warning', 'text': '偏凉 · 注意保温'},
    {'max': None, 'state': 'alert', 'text': '高温 · 防热害'},
]}}
try:
    ranges._validate(bad)
    raise SystemExit('FAIL: 校验未拒绝缺少 good band 的配置')
except ValueError as e:
    print('OK: 不变式校验生效 ->', e)
EOF
```

Expected: prints `OK: 不变式校验生效 -> RANGES[temp] 应有且仅有一个带上限的 good band`。

- [ ] **Step 4: Commit**

```bash
git add backend/core/ranges.py
git commit -m "feat: 新建 core/ranges.py 阈值单一数据源（band 表 + 不变式校验）

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: `routes/ai.py` 切换到 core.ranges

**Files:**
- Modify: `backend/routes/ai.py`（删除本地 RANGES 与 get_status，改导入）

**Interfaces:**
- Consumes: `RANGES`、`get_status` from `core.ranges`（Task 1）
- Produces: 无新接口；`format_sensor_data()` 输出文案自动跟随新适宜区间（soil 40~70、light 3000~10000），Task 4 端到端验证依赖

- [ ] **Step 1: 添加导入**

`backend/routes/ai.py` 顶部导入区（`from core.db import get_db` 之后、`from config import AI_CONFIG` 之前）插入一行：

```python
from core.ranges import RANGES, get_status
```

- [ ] **Step 2: 删除本地 RANGES 常量块**

删除从注释块到字典结尾的整段：

```python
# ==============================================================================
# RANGES - 传感器数据标准范围定义
# 功能: 定义各传感器指标的适宜范围，用于状态判断和提示
# ==============================================================================
RANGES = {
    'temp': {'min': 18, 'max': 28, 'name': '空气温度', 'unit': '℃'},          # 温度：18-28℃ 为适宜
    'air_humi': {'min': 45, 'max': 75, 'name': '空气湿度', 'unit': '%'},       # 空气湿度：45-75% 为适宜
    'soil_humi': {'min': 30, 'max': 70, 'name': '土壤湿度', 'unit': '%'},      # 土壤湿度：30-70% 为适宜
    'light': {'min': 2000, 'max': 10000, 'name': '光照强度', 'unit': 'lux'},   # 光照：2000-10000 lux 为适宜
    'ph': {'min': 6.0, 'max': 7.5, 'name': '土壤pH值', 'unit': ''},            # pH值：6.0-7.5 为适宜
    'co2': {'min': 400, 'max': 800, 'name': 'CO₂浓度', 'unit': 'ppm'}          # CO₂浓度：400-800 ppm 为适宜
}
```

- [ ] **Step 3: 删除本地 get_status 函数**

删除整个函数（含 docstring）：

```python
def get_status(value, key):
    """
    获取传感器数据状态
    根据传感器值和标准范围判断数据状态：偏低、正常或偏高。

    参数:
        value: 传感器数值
        key: 传感器字段名（用于查找对应的范围定义）

    返回:
        str: 状态描述字符串，如"正常（适宜范围 18℃~28℃）"
    """
    if value is None:
        return '数据缺失'
    r = RANGES[key]
    if value < r['min']:
        return f'偏低（适宜范围 {r["min"]}{r["unit"]}~{r["max"]}{r["unit"]}）'
    elif value > r['max']:
        return f'偏高（适宜范围 {r["min"]}{r["unit"]}~{r["max"]}{r["unit"]}）'
    else:
        return f'正常（适宜范围 {r["min"]}{r["unit"]}~{r["max"]}{r["unit"]}）'
```

- [ ] **Step 4: 验证 ai.py 无本地阈值残留、且 AI 提示词文案用新区间**

Run:

```bash
cd backend && grep -n "RANGES = {\|def get_status" routes/ai.py
```

Expected: 无输出（无本地定义）。

```bash
cd backend && python - <<'EOF'
from routes.ai import format_sensor_data

sample = {'time': '2026-08-17 10:00:00', 'temp': 22.0, 'air_humi': 60.0,
          'soil_humi': 32.5, 'light': 2500.0, 'ph': 6.8, 'co2': 500}
out = format_sensor_data(sample)

# 原后端值下的两处差异,现以前端三档模型为准
assert '土壤湿度：32.5% 【偏低（适宜范围 40%~70%）】' in out
assert '光照强度：2500.0lux 【偏低（适宜范围 3000lux~10000lux）】' in out
# 其余四项不变
assert '空气温度：22.0℃ 【正常（适宜范围 18℃~28℃）】' in out
assert '空气湿度：60.0% 【正常（适宜范围 45%~75%）】' in out
assert '土壤pH值：6.8 【正常（适宜范围 6.0~7.5）】' in out
assert 'CO₂浓度：500ppm 【正常（适宜范围 400ppm~800ppm）】' in out
print('OK: AI 提示词文案符合统一后阈值')
print(out)
EOF
```

Expected: prints `OK: AI 提示词文案符合统一后阈值` 及格式化文本。

- [ ] **Step 5: 验证应用整体仍可导入**

Run:

```bash
cd backend && python -c "from app import app; print('OK: app imports, routes =', sorted(str(r) for r in app.url_map.iter_rules()))"
```

Expected: 打印 `OK: app imports, routes = [...]`（含 `/api/ai/ask`、`/dashboard`；数据库未启动时仅出现连接池降级日志，不影响结果）。

- [ ] **Step 6: Commit**

```bash
git add backend/routes/ai.py
git commit -m "refactor: ai.py 阈值切换到 core/ranges 单一数据源

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: 注入 `window.RANGES`

**Files:**
- Modify: `backend/routes/views.py`
- Modify: `frontend/templates/dashboard.html`

**Interfaces:**
- Consumes: `RANGES` from `core.ranges`（Task 1）
- Produces: 浏览器全局 `window.RANGES`（Task 4 消费）——JSON 结构即 `RANGES` 原样序列化（`max: None` → `null`）

- [ ] **Step 1: views.py 导入并传参**

`backend/routes/views.py`，在 `from flask import ...` 行之后添加导入：

```python
from core.ranges import RANGES
```

将 dashboard 路由的 return 改为：

```python
    return render_template('dashboard.html', username=session.get('username'), ranges=RANGES)
```

- [ ] **Step 2: dashboard.html 配置块注入**

`frontend/templates/dashboard.html` 页面级配置脚本（现有 `window.logoutUrl` 行之后）新增一行：

```html
        window.RANGES = {{ ranges | tojson }};
```

- [ ] **Step 3: 用 Flask test client 验证注入内容**

Run（`init_db_pool` 失败时自动降级，不影响此验证）：

```bash
cd backend && python - <<'EOF'
import json, re
from app import app
app.testing = True
client = app.test_client()
with client.session_transaction() as sess:
    sess['user_id'] = 1
    sess['username'] = 'tester'

resp = client.get('/dashboard')
assert resp.status_code == 200, resp.status_code
html = resp.get_data(as_text=True)

m = re.search(r'window\.RANGES = (\{.*?\});', html, re.S)
assert m, 'window.RANGES 未注入'
ranges = json.loads(m.group(1))

assert ranges['soil_humi']['bands'][1]['max'] == 40
assert ranges['temp']['name'] == '空气温度'
assert ranges['light']['bands'][2]['state'] == 'good'
assert ranges['co2']['bands'][-1]['max'] is None  # 无穷档序列化为 null
print('OK: window.RANGES 注入正确且 JSON 可解析,共', len(ranges), '项指标')
EOF
```

Expected: 打印 `OK: window.RANGES 注入正确且 JSON 可解析,共 6 项指标`。

- [ ] **Step 4: Commit**

```bash
git add backend/routes/views.py frontend/templates/dashboard.html
git commit -m "feat: dashboard 渲染注入 window.RANGES 阈值配置

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: 前端数据驱动化 + 端到端验证

**Files:**
- Modify: `frontend/static/js/dashboard/gauges.js`（重写为数据驱动）
- Modify: `frontend/templates/dashboard.html`（range-hint 改造 + 版本号 bump）
- Modify: `frontend/templates/login.html` / `register.html`（仅版本号 bump）
- Modify: `CLAUDE.md`（文档同步）

**Interfaces:**
- Consumes: `window.RANGES`（Task 3）；`showToast` from `../utils/toast.js`、`addLog` from `./logs.js`（既有）
- Produces: 既有导出不变——`updateUI(data)`、`pulseAllMetrics()`（stats.js/sse.js 消费，签名不变）

- [ ] **Step 1: dashboard.html 六个 range-hint 改造**

将 6 个静态提示改为带 `data-metric` 的空 span（键用后端字段名），共 6 处。旧串为当前文件中的实际内容（均无 `data-metric`）：

```html
<span class="range-hint">适宜 6.0~7.5</span>
```
→
```html
<span class="range-hint" data-metric="ph"></span>
```

```html
<span class="range-hint">适宜 400~800ppm</span>
```
→
```html
<span class="range-hint" data-metric="co2"></span>
```

```html
<span class="range-hint">适宜 30%~70%</span>
```
→
```html
<span class="range-hint" data-metric="soil_humi"></span>
```

```html
<span class="range-hint">适宜 2000~10000 lux</span>
```
→
```html
<span class="range-hint" data-metric="light"></span>
```

```html
<span class="range-hint">适宜 18~28°C</span>
```
→
```html
<span class="range-hint" data-metric="temp"></span>
```

```html
<span class="range-hint">适宜 45%~75%</span>
```
→
```html
<span class="range-hint" data-metric="air_humi"></span>
```

- [ ] **Step 2: gauges.js 整体替换为数据驱动版**

用以下完整内容覆盖 `frontend/static/js/dashboard/gauges.js`：

```js
// ---------- 传感器仪表盘:DOM 绑定 / 区间判定 / UI 数值绘制 ----------
// 阈值与文案的唯一数据源是后端注入的 window.RANGES(见 backend/core/ranges.py),
// 本文件不再维护任何阈值副本。边界语义与原 switch 逐字等价:
// good 以下两档上限不含边界(inclusive:false → <),good 及以上含边界(<=)。
import { showToast } from '../utils/toast.js';
import { addLog } from './logs.js';

// DOM 元素绑定
const pHValueEl = document.getElementById('pHValue');
const co2ValueEl = document.getElementById('co2Value');
const moistureValueEl = document.getElementById('moistureValue');
const lightValueEl = document.getElementById('lightValue');
const airTempValueEl = document.getElementById('airTempValue');
const airHumValueEl = document.getElementById('airHumValue');

const pHFill = document.getElementById('pHFill');
const co2Fill = document.getElementById('co2Fill');
const moistureFill = document.getElementById('moistureFill');
const lightFill = document.getElementById('lightFill');
const tempFill = document.getElementById('tempFill');
const airHumFill = document.getElementById('airHumFill');

const pHStatus = document.getElementById('pHStatus');
const co2Status = document.getElementById('co2Status');
const moistureStatus = document.getElementById('moistureStatus');
const lightStatus = document.getElementById('lightStatus');
const tempStatus = document.getElementById('tempStatus');
const airHumStatus = document.getElementById('airHumStatus');

// 状态标记防高频刷屏(键统一为后端字段名)
const previousStates = {
    ph: 'good', co2: 'good', soil_humi: 'good',
    light: 'good', temp: 'good', air_humi: 'good'
};

// 传感器数值跳跃脉冲微动效
function triggerHeartbeatPulse(element) {
    if (!element) return;
    element.classList.remove('pulse-active');
    void element.offsetWidth; // 触发强制重绘
    element.classList.add('pulse-active');
}

// 强制触发全部卡片跳跃动画(手动刷新按钮使用)
export function pulseAllMetrics() {
    triggerHeartbeatPulse(pHValueEl);
    triggerHeartbeatPulse(co2ValueEl);
    triggerHeartbeatPulse(moistureValueEl);
    triggerHeartbeatPulse(lightValueEl);
    triggerHeartbeatPulse(airTempValueEl);
    triggerHeartbeatPulse(airHumValueEl);
}

// 分析传感器区间状态(数据驱动:遍历 window.RANGES 的 band 表)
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

// 由 good band 推导适宜区间(与后端 core/ranges.py get_min_max 同构)
function getMinMax(r) {
    const idx = r.bands.findIndex(b => b.state === 'good');
    return [idx > 0 ? r.bands[idx - 1].max : null, r.bands[idx].max];
}

// 卡片 range-hint 由 window.RANGES 渲染,格式统一为 `适宜 {min}~{max}{unit}`
function formatRangeValue(v, unit) {
    if (unit === '') return v.toFixed(1); // pH 无单位,保留一位小数(6.0/7.5)
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
function populateRangeHints() {
    document.querySelectorAll('.range-hint[data-metric]').forEach(el => {
        const r = window.RANGES && window.RANGES[el.dataset.metric];
        if (!r) return;
        const [lo, hi] = getMinMax(r);
        if (lo === null || hi === null) return;
        el.textContent = `适宜 ${formatRangeValue(lo, r.unit)}~${formatRangeValue(hi, r.unit)}${r.unit}`;
    });
}
populateRangeHints();

// UI 数值绘制更新器
function updateMetricUI(metricName, value, valElem, fillElem, statusElem, percentValue, formatFn) {
    if (value === undefined || value === null) return;

    const details = getStatusDetails(value, metricName);
    const newState = details.state;

    const oldText = valElem.innerText;
    const newText = formatFn ? formatFn(value) : value;
    valElem.innerText = newText;
    if (oldText !== newText && oldText !== '--') {
        triggerHeartbeatPulse(valElem);
    }

    valElem.classList.remove('text-warning', 'text-alert');
    fillElem.classList.remove('fill-warning', 'fill-alert');
    statusElem.classList.remove('status-good', 'status-warning', 'status-alert');

    if (newState === 'alert') {
        valElem.classList.add('text-alert');
        fillElem.classList.add('fill-alert');
        statusElem.classList.add('status-alert');
    } else if (newState === 'warning') {
        valElem.classList.add('text-warning');
        fillElem.classList.add('fill-warning');
        statusElem.classList.add('status-warning');
    } else {
        statusElem.classList.add('status-good');
    }

    const strokeDashoffset = 263.9 - (263.9 * Math.min(100, Math.max(0, percentValue)) / 100);
    fillElem.style.strokeDashoffset = strokeDashoffset;
    statusElem.innerText = details.text;

    const oldState = previousStates[metricName];
    if (newState !== oldState) {
        const r = window.RANGES && window.RANGES[metricName];
        const metricChinese = (r && r.name) || metricName;

        if (newState === 'alert' && oldState !== 'alert') {
            showToast(`${metricChinese} 异常警报!`, `当前监测值 ${value}，${details.text.split('·')[0].trim()}！`, 'alert');
            addLog(`[异常告警] ${metricChinese} 超出危险区间! 最新数据: ${value}`, 'error');
        } else if (newState === 'warning' && oldState === 'good') {
            showToast(`${metricChinese} 偏离范围`, `当前监测值 ${value}，${details.text.split('·')[0].trim()}。`, 'warning');
            addLog(`[环境警告] ${metricChinese} 偏离舒适区间. 最新数据: ${value}`, 'warn');
        } else if (newState === 'good' && oldState !== 'good') {
            addLog(`[状态恢复] ${metricChinese} 已重新归于舒适区间. 当前数值: ${value}`, 'info');
        }
        previousStates[metricName] = newState;
    }
}

// UI 全局数据装载(SSE / 最新数据拉取共用入口)
export function updateUI(data) {
    const { temp: airTemp, air_humi: airHum, soil_humi: soilMoisture, light, ph, co2 } = data;

    updateMetricUI('ph', ph, pHValueEl, pHFill, pHStatus, ph !== undefined ? (ph / 14) * 100 : 0, v => v.toFixed(1));
    updateMetricUI('co2', co2, co2ValueEl, co2Fill, co2Status, co2 !== undefined ? (co2 / 2000) * 100 : 0, v => Math.round(v));
    updateMetricUI('soil_humi', soilMoisture, moistureValueEl, moistureFill, moistureStatus, soilMoisture !== undefined ? soilMoisture : 0, v => v.toFixed(1));
    updateMetricUI('light', light, lightValueEl, lightFill, lightStatus, light !== undefined ? (light / 15000) * 100 : 0, v => v.toFixed(1));
    updateMetricUI('temp', airTemp, airTempValueEl, tempFill, tempStatus, airTemp !== undefined ? ((airTemp + 10) / 55) * 100 : 0, v => v.toFixed(1));
    updateMetricUI('air_humi', airHum, airHumValueEl, airHumFill, airHumStatus, airHum !== undefined ? airHum : 0, v => v.toFixed(1));
}
```

- [ ] **Step 3: 版本号统一 bump（3 个模板，全部 `?v=2.1.0` → `?v=2.2.0`）**

先确认替换点：

```bash
grep -rn "v=2.1.0" frontend/templates/
```

Expected: dashboard.html 至少 2 处（style.css、main.js），login.html / register.html 各至少 1 处（style.css）；若模块入口 script 也带 `?v=2.1.0` 会多出匹配，同样替换。

将 3 个文件中**所有** `?v=2.1.0` 替换为 `?v=2.2.0`（dashboard.html 中 `main.js?v=2.2.0` 保证浏览器重取改动后的 gauges.js）。替换完成后再次运行上述 grep，应无任何 `v=2.1.0` 残留。

- [ ] **Step 4: 启动应用并做端到端验证**

启动后端：

```bash
cd backend && python app.py
```

注入一条边界外数据（soil 32.5 → 应显示 warning「偏干 · 准备灌溉」，与改动前一致；light 2500 → warning「光照不足 · 补光」）：

```bash
curl -s -X POST http://localhost:5000/api/sensor_data -H "Content-Type: application/json" -d "{\"temp\":22.0,\"air_humi\":60.0,\"soil_humi\":32.5,\"light\":2500.0,\"ph\":6.8,\"co2\":500,\"time\":$(date +%s)}"
```

再注入一条边界值数据（temp 28.0 恰好等于 good 上限 → good「舒适 · 生长旺盛」；temp 28.5 → warning「偏热 · 适当通风」）：

```bash
curl -s -X POST http://localhost:5000/api/sensor_data -H "Content-Type: application/json" -d "{\"temp\":28.5,\"air_humi\":60.0,\"soil_humi\":55.0,\"light\":6000.0,\"ph\":6.8,\"co2\":500,\"time\":$(date +%s)}"
```

浏览器打开 `http://localhost:5000/dashboard`（登录后**硬刷新 Ctrl+F5**），逐项核对：

- [ ] 6 个状态徽章文案与改动前**完全一致**（soil 32.5 → 「偏干 · 准备灌溉」warning、light 2500 → 「光照不足 · 补光」warning、temp 28.5 → 「偏热 · 适当通风」warning，其余 good）
- [ ] range-hint 六项：soil「适宜 40~70%」、light「适宜 3000~10000lux」、ph「适宜 6.0~7.5」、co2「适宜 400~800ppm」、temp「适宜 18~28℃」、air_humi「适宜 45~75%」
- [ ] toast 与运行日志的状态迁移告警正常触发（soil 从 good 跳到 warning 时）
- [ ] 控制台无 JS 报错；Network 面板 `gauges.js` 非缓存返回（main.js?v=2.2.0）
- [ ] `/api/latest`、`/api/stats`、`/api/stream` 正常（页面自动加载 + SSE 实时追加即可验证）
- [ ] 发一次 AI 咨询（需 `.env` 配置 `AI_API_KEY`；未配置则跳过并注明），确认回复引用的适宜范围为土壤湿度 40%~70%、光照 3000~10000 lux

- [ ] **Step 5: Commit 前端改动**

```bash
git add frontend/static/js/dashboard/gauges.js frontend/templates/
git commit -m "feat: 前端状态判定与 range-hint 切换为 window.RANGES 数据驱动

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

- [ ] **Step 6: 同步 CLAUDE.md 文档**

修改 `CLAUDE.md` 共 6 处：

1. 目录结构 core/ 段，logger.py 行末改为 `├──`，并新增 ranges.py 行：

```markdown
│   ├── core/
│   │   ├── db.py            # psycopg2 SimpleConnectionPool (min 1 / max 10), per-request conn via Flask g
│   │   ├── sse.py           # SSE client queue registry + broadcast_sse()
│   │   ├── ranges.py        # 传感器阈值 band 表单一数据源（AI 提示词 + window.RANGES 注入共用）
│   │   └── logger.py        # Console + rotating-file logging; log_info/log_warning/log_error helpers
```

2. 目录结构 routes/ai.py 行，去掉 RANGES 字样：

```markdown
│   │   ├── ai.py            # AI farming assistant (SYSTEM_PROMPT, RANGES, concurrency control)
```
→
```markdown
│   │   ├── ai.py            # AI farming assistant (SYSTEM_PROMPT, concurrency control)
```

3. Dashboard Updates 段状态徽章行：

```markdown
- Status badges evaluate sensor ranges client-side (`getStatusDetails` in `js/dashboard/gauges.js`)
```
→
```markdown
- Status badges evaluate sensor ranges client-side (`getStatusDetails` 读取模板注入的 `window.RANGES`；阈值唯一数据源为 `core/ranges.py`)
```

4. Frontend Tech Stack 缓存版本号行：

```markdown
- **SVG sprite icons** (`static/img/icons.svg`) via `<use>`; static assets carry `?v=` cache-busting query params (统一 v=2.1.0)
```
→
```markdown
- **SVG sprite icons** (`static/img/icons.svg`) via `<use>`; static assets carry `?v=` cache-busting query params (统一 v=2.2.0)
```

5. Frontend Tech Stack 页面级配置行：

```markdown
- 页面级配置(图标雪碧图路径、表单/登出 URL)由模板内联 `<script>` 经 `url_for` 注入 `window.*`，JS 模块读取
```
→
```markdown
- 页面级配置(图标雪碧图路径、表单/登出 URL、传感器阈值 RANGES)由模板内联 `<script>` 经 `url_for` 注入 `window.*`，JS 模块读取
```

6. 「后续优化（未实施）」段，删除阈值双份统一条目（仅保留 CSS 拆分评估）：

```markdown
- **阈值双份统一**：前端 `gauges.js` 的 `getStatusDetails` 与后端 `routes/ai.py` 的 `RANGES` 各维护一份阈值且值稍有差异。建议后端把 RANGES 以 JSON 注入模板（`window.RANGES`），前端改为单一数据源。
- **CSS 拆分评估**：...
```
→
```markdown
- **CSS 拆分评估**：...
```

- [ ] **Step 7: Commit 文档**

```bash
git add CLAUDE.md
git commit -m "docs: 更新 CLAUDE.md 阈值单一数据源架构描述并移除已完成优化项

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```
