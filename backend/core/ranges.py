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
            {'max': 10,   'state': 'alert',   'text': '低温 · 防寒冻', 'inclusive': False},
            {'max': 18,   'state': 'warning', 'text': '偏凉 · 注意保温', 'inclusive': False},
            {'max': 28,   'state': 'good',    'text': '舒适 · 生长旺盛'},
            {'max': 35,   'state': 'warning', 'text': '偏热 · 适当通风'},
            {'max': None, 'state': 'alert',   'text': '高温 · 防热害'},
        ],
    },
    'air_humi': {
        'name': '空气湿度', 'unit': '%',
        'bands': [
            {'max': 30,   'state': 'alert',   'text': '干燥 · 增湿', 'inclusive': False},
            {'max': 45,   'state': 'warning', 'text': '偏干 · 注意', 'inclusive': False},
            {'max': 75,   'state': 'good',    'text': '适宜 · 健康'},
            {'max': 85,   'state': 'warning', 'text': '偏湿 · 注意排湿'},
            {'max': None, 'state': 'alert',   'text': '过湿 · 防病害'},
        ],
    },
    'soil_humi': {
        'name': '土壤湿度', 'unit': '%',
        'bands': [
            {'max': 30,   'state': 'alert',   'text': '干旱 · 立即灌溉', 'inclusive': False},
            {'max': 40,   'state': 'warning', 'text': '偏干 · 准备灌溉', 'inclusive': False},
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
            {'max': 5.5,  'state': 'alert',   'text': '极酸 · 需改良', 'inclusive': False},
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
            {'max': 350,  'state': 'warning', 'text': '偏低 · 光合减弱', 'inclusive': False},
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
