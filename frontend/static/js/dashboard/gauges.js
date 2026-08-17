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
