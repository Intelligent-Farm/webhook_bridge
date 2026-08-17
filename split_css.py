# -*- coding: utf-8 -*-
"""一次性迁移脚本(执行后删除):style.css → base.css / auth.css / dashboard.css

1) 按行区间切分,保持原相对顺序(级联顺序契约)
2) 颜色令牌收敛:硬编码色 → base.css :root 令牌;页面文件只留 var() 引用
运行:python split_css.py
"""
import re
from pathlib import Path

CSS_DIR = Path('frontend/static/css')
src_text = (CSS_DIR / 'style.css').read_text(encoding='utf-8')
lines = src_text.splitlines(keepends=True)
EOL = '\r\n' if '\r\n' in src_text[:3000] else '\n'


def take(*ranges):
    return ''.join(''.join(lines[a - 1:b]) for a, b in ranges)


def sec(title):
    return f'/* ── {title} ── */{EOL}{EOL}'


# ---------------- base.css ----------------
BASE_HEADER = EOL.join([
    '/* ==========================================================================',
    '   智慧农业监测系统 · 翡翠绿浅色视觉 · base.css(2026-08-18 拆分)',
    '   三文件架构:base.css(本文件,全站共享)→ auth.css / dashboard.css(页面专属)',
    '   ⚠ 级联顺序契约:本文件必须在页面文件之前 <link> 加载。',
    '   ⚠ 配色单一来源:所有颜色一律定义为 :root 令牌;页面文件只许 var() 引用。',
    '     改配色 = 只改本文件 :root,不触碰其他文件。',
    '     允许硬编码的例外:纯白 #FFFFFF、深色面上的白色叠加 rgba(255,255,255,x)、',
    '     中性黑 rgba(0,0,0,x)、select 下拉箭头 data-URI(无法引用变量)。',
    '   本文件构成(自 style.css):字体、§1 设计令牌、§2 基础重置、',
    '     §7 全局表单控件(认证页/趋势图/日志/设置四处共用)、§6 modalIn 关键帧(与 .auth-card 共用)、',
    '     §9 .form-group(设置弹窗与认证页共用)、§10 Toast(两页共用)、§16 通用滚动条。',
    '   ========================================================================== */',
]) + EOL + EOL

base = BASE_HEADER
base += take((7, 131))  # 字体注释 + @font-face + §1 令牌 + §2 重置
base += sec('3. 全局表单控件(原 §7;认证页/趋势图/日志/设置四处共用)')
base += take((1010, 1034)) + EOL
base += sec('4. 共享关键帧:modalIn(原 §6;.modal-content 与 .auth-card 共用)')
base += take((882, 885)) + EOL
base += sec('5. 表单分组(原 §9;设置弹窗与认证页共用)')
base += take((1190, 1201)) + EOL
base += take((1217, 1307)) + EOL  # §10 Toast(保留原注释与 JS 契约说明)
base += sec('7. 滚动条(通用;.log-terminal 深色覆盖在 dashboard.css)')
base += take((1986, 1992), (1997, 1997))

# ---------------- auth.css ----------------
AUTH_HEADER = EOL.join([
    '/* ==========================================================================',
    '   智慧农业监测系统 · 翡翠绿浅色视觉 · auth.css(2026-08-18 拆分)',
    '   登录/注册页专属样式(原 §14 + 认证专属覆盖)。链接顺序契约:base.css → auth.css。',
    '   依赖 base.css:设计令牌、基础重置、全局表单控件、.form-group、modalIn 关键帧、Toast、滚动条。',
    '   配色:一律 var(--token) 引用 base.css :root 令牌,禁止硬编码颜色。',
    '   ========================================================================== */',
]) + EOL + EOL

auth = AUTH_HEADER
auth += take((1771, 1912)) + EOL  # §14 登录/注册
auth += sec('认证品牌图标尺寸(原 §18,仅认证页使用)')
auth += take((2100, 2100)) + EOL
auth += EOL.join([
    '/* 移动端(原 §17):认证卡片收紧内边距 */',
    '@media (max-width: 768px) {',
    '    .auth-card { padding: 28px 22px 18px; }',
    '}',
]) + EOL

# ---------------- dashboard.css ----------------
DASH_HEADER = EOL.join([
    '/* ==========================================================================',
    '   智慧农业监测系统 · 翡翠绿浅色视觉 · dashboard.css(2026-08-18 拆分)',
    '   仪表盘页专属样式。链接顺序契约:base.css 必须先于本文件加载。',
    '   分节编号沿用原 style.css;拆分边界:',
    '     移至 base.css —— 全局表单控件(原 §7)、modalIn 关键帧(原 §6)、',
    '                       .form-group(原 §9)、Toast(原 §10)、通用滚动条(原 §16)',
    '     移至 auth.css —— 登录/注册(原 §14)、.auth-brand h1 svg(原 §18)、移动端 .auth-card(原 §17)',
    '   配色:一律 var(--token) 引用 base.css :root 令牌,禁止硬编码颜色。',
    '   ========================================================================== */',
]) + EOL + EOL

dash = DASH_HEADER
dash += take((133, 881), (886, 952),          # §3 §4 §5 §6(modalIn 已移至 base)
             (954, 1009), (1035, 1067))       # §7(全局表单控件已移至 base)
dash += take((1069, 1156)) + EOL              # §8 日志终端
dash += '/* 日志终端滚动条深色覆盖(原 §16;须晚于 base.css 通用滚动条规则) */' + EOL
dash += take((1994, 1995), (1998, 1998)) + EOL
dash += take((1158, 1189), (1202, 1215),      # §9(panelIn 关键帧保留:.settings-panel 与 .ai-panel 同在本文件)
             (1309, 1386), (1388, 1694), (1696, 1769),  # §11 §12 §13
             (1914, 1983),                    # §15
             (2000, 2080), (2082, 2082),      # §17(.auth-card 已移至 auth.css)
             (2084, 2099),                    # §18(.auth-brand h1 svg 已移至 auth.css)
             (2102, 2114))                    # §19 契约清单
dash = dash.replace(
    '   ai-status-online / ai-status-offline           AI 连接状态点',
    '   ai-status-online / ai-status-offline           AI 连接状态点' + EOL
    + '   Toast 契约(toast.hiding 依赖 toastOut 动画)实现已随 §10 移至 base.css')

# ---------------- 插入新令牌到 base.css :root ----------------
TOKENS = EOL.join([
    '    /* 色阶扩展(硬编码色收敛,2026-08-18 拆分) */',
    '    --amber-300: #FCD34D;',
    '    --amber-400: #FBBF24;',
    '    --amber-600: #D97706;',
    '    --red-200: #FECACA;',
    '    --red-300: #FCA5A5;',
    '    --red-400: #F87171;',
    '    --green-400: #4ADE80;',
    '    --sky-500: #0EA5E9;',
    '    --ink-50: #F8FAFC;',
    '    --ink-100: #F1F5F9;',
    '    --ink-200: #E2E8F0;',
    '    --ink-600: #475569;',
    '    --ink-800: #1E293B;',
    '    --ink-teal: #5F7A6B;',
    '    /* 表面与装饰 */',
    '    --card-bg-hover: #FCFEFD;',
    '    --chart-bg: #FDFEFD;',
    '    --gauge-track: #E7F5EC;',
    '    --shadow-green: #14532D; /* 绿调阴影基色(rgba(20,83,45,x) 收敛至此) */',
    '    --decor-green: #15803D;  /* 页面背景装饰径向渐变 */',
    '    /* 状态徽章三态(JS 契约类 status-good/warning/alert) */',
    '    --status-good-bg: #DCFCE7;',
    '    --status-good-fg: #166534;',
    '    --status-warning-bg: #FEF3C7;',
    '    --status-warning-fg: #92400E;',
    '    --status-alert-bg: #FEE2E2;',
    '    --status-alert-fg: #991B1B;',
    '    /* AI 消息 */',
    '    --ai-msg-text: #134E4A;',
    '    /* 传感器专属霓虹色(仪表环,6 色保留) */',
    '    --sensor-ph: #C084FC;',
    '    --sensor-co2: var(--emerald-400);',
    '    --sensor-soil: #60A5FA;',
    '    --sensor-light: var(--amber-400);',
    '    --sensor-temp: var(--red-400);',
    '    --sensor-airhum: #22D3EE;',
])
marker = '--gradient-brand-soft:'
i = base.index(marker)
j = base.index('}', i)
base = base[:j] + TOKENS + EOL + base[j:]

# ---------------- 颜色转换 ----------------
SENSOR = {
    '#C084FC': 'var(--sensor-ph)',
    '#34D399': 'var(--sensor-co2)',
    '#60A5FA': 'var(--sensor-soil)',
    '#FBBF24': 'var(--sensor-light)',
    '#F87171': 'var(--sensor-temp)',
    '#22D3EE': 'var(--sensor-airhum)',
}
HEX_MAP = {
    '#D1FAE5': 'var(--emerald-100)',
    '#A7F3D0': 'var(--emerald-200)',
    '#6EE7B7': 'var(--emerald-300)',
    '#34D399': 'var(--emerald-400)',
    '#ECFDF5': 'var(--emerald-50)',
    '#059669': 'var(--emerald-600)',
    '#065F46': 'var(--emerald-800)',
    '#DC2626': 'var(--red-600)',
    '#FCD34D': 'var(--amber-300)',
    '#FBBF24': 'var(--amber-400)',
    '#D97706': 'var(--amber-600)',
    '#FCA5A5': 'var(--red-300)',
    '#FECACA': 'var(--red-200)',
    '#F87171': 'var(--red-400)',
    '#4ADE80': 'var(--green-400)',
    '#0EA5E9': 'var(--sky-500)',
    '#F8FAFC': 'var(--ink-50)',
    '#F1F5F9': 'var(--ink-100)',
    '#E2E8F0': 'var(--ink-200)',
    '#64748B': 'var(--ink-500)',
    '#475569': 'var(--ink-600)',
    '#334155': 'var(--ink-700)',
    '#1E293B': 'var(--ink-800)',
    '#0F172A': 'var(--ink-900)',
    '#FCFEFD': 'var(--card-bg-hover)',
    '#FDFEFD': 'var(--chart-bg)',
    '#E7F5EC': 'var(--gauge-track)',
    '#DCFCE7': 'var(--status-good-bg)',
    '#166534': 'var(--status-good-fg)',
    '#FEF3C7': 'var(--status-warning-bg)',
    '#92400E': 'var(--status-warning-fg)',
    '#FEE2E2': 'var(--status-alert-bg)',
    '#991B1B': 'var(--status-alert-fg)',
    '#134E4A': 'var(--ai-msg-text)',
    '#5F7A6B': 'var(--ink-teal)',
    '#15803D': 'var(--decor-green)',
}
RGBA_MAP = {
    (16, 185, 129): 'var(--emerald-500)',
    (4, 120, 87): 'var(--emerald-700)',
    (6, 78, 59): 'var(--emerald-900)',
    (2, 44, 34): 'var(--emerald-950)',
    (20, 83, 45): 'var(--shadow-green)',
    (21, 128, 61): 'var(--decor-green)',
    (15, 23, 42): 'var(--ink-900)',
    (245, 158, 11): 'var(--amber-500)',
    (239, 68, 68): 'var(--red-500)',
    (248, 113, 113): 'var(--red-400)',
    (167, 243, 208): 'var(--emerald-200)',
}
RX_RGBA = re.compile(r'rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*([0-9]*\.?[0-9]+)\s*\)')
RX_HEX = re.compile(r'#[0-9A-Fa-f]{6}\b')


def rgba_repl(m):
    r, g, b = int(m.group(1)), int(m.group(2)), int(m.group(3))
    a = float(m.group(4))
    if (r, g, b) in ((255, 255, 255), (0, 0, 0)):
        return m.group(0)  # 白叠加/中性黑:允许硬编码
    tok = RGBA_MAP.get((r, g, b))
    if tok is None:
        raise SystemExit('未映射的 rgba: ' + m.group(0))
    pct = a * 100
    return 'transparent' if pct == 0 else f'color-mix(in srgb, {tok} {pct:g}%, transparent)'


def convert(text):
    for h, v in SENSOR.items():
        text = text.replace('--sensor-color: ' + h + ';', '--sensor-color: ' + v + ';')
    text = RX_RGBA.sub(rgba_repl, text)
    text = RX_HEX.sub(lambda m: HEX_MAP.get(m.group(0).upper(), m.group(0)), text)
    return text


# base.css 的 :root 令牌定义块不参与替换(否则 --emerald-400: #34D399 会自引用)
m = re.search(r':root \{.*?\n\}', base, re.S)
assert m, ':root 块未找到'
root_block = m.group(0)
base = base.replace(root_block, '\x00ROOT\x00')
base = convert(base).replace('\x00ROOT\x00', root_block)
auth = convert(auth)
dash = convert(dash)

# ---------------- 写入 + 审计 ----------------
for name, text in [('base.css', base), ('auth.css', auth), ('dashboard.css', dash)]:
    (CSS_DIR / name).write_text(text, encoding='utf-8', newline='')
    n = text.count('\n') + (0 if text.endswith('\n') or text.endswith('\r') else 1)
    print(f'{name}: {n} 行')
    print('  剩余 hex :', sorted(set(RX_HEX.findall(text))))
    print('  剩余 rgba:', sorted(set(RX_RGBA.findall(text))))
print('完成')
