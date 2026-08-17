// ---------- 传感器仪表盘:DOM 绑定 / 区间判定 / UI 数值绘制 ----------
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

// 状态标记防高频刷屏
const previousStates = {
    ph: 'good', co2: 'good', soilMoisture: 'good',
    light: 'good', airTemp: 'good', airHum: 'good'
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

// 分析传感器区间状态
function getStatusDetails(value, metric) {
    let state = 'good';
    let text = '';

    switch (metric) {
        case 'airTemp':
            if (value < 10) { state = 'alert'; text = '低温 · 防寒冻'; }
            else if (value < 18) { state = 'warning'; text = '偏凉 · 注意保温'; }
            else if (value <= 28) { state = 'good'; text = '舒适 · 生长旺盛'; }
            else if (value <= 35) { state = 'warning'; text = '偏热 · 适当通风'; }
            else { state = 'alert'; text = '高温 · 防热害'; }
            break;
        case 'airHum':
            if (value < 30) { state = 'alert'; text = '干燥 · 增湿'; }
            else if (value < 45) { state = 'warning'; text = '偏干 · 注意'; }
            else if (value <= 75) { state = 'good'; text = '适宜 · 健康'; }
            else if (value <= 85) { state = 'warning'; text = '偏湿 · 注意排湿'; }
            else { state = 'alert'; text = '过湿 · 防病害'; }
            break;
        case 'soilMoisture':
            if (value < 30) { state = 'alert'; text = '干旱 · 立即灌溉'; }
            else if (value < 40) { state = 'warning'; text = '偏干 · 准备灌溉'; }
            else if (value <= 70) { state = 'good'; text = '适宜 · 墒情良好'; }
            else if (value <= 80) { state = 'warning'; text = '偏湿 · 注意'; }
            else { state = 'alert'; text = '过湿 · 排水防涝'; }
            break;
        case 'light':
            if (value < 2000) { state = 'alert'; text = '光照极低 · 补光'; }
            else if (value < 3000) { state = 'warning'; text = '光照不足 · 补光'; }
            else if (value <= 10000) { state = 'good'; text = '光强适宜 · 健康'; }
            else if (value <= 12000) { state = 'warning'; text = '偏强 · 注意'; }
            else { state = 'alert'; text = '光强过强 · 遮阴'; }
            break;
        case 'co2':
            if (value < 300) { state = 'alert'; text = '浓度极低 · 光合停滞'; }
            else if (value < 400) { state = 'warning'; text = '偏低 · 光合减弱'; }
            else if (value <= 800) { state = 'good'; text = '正常 · 生长佳'; }
            else if (value <= 1000) { state = 'warning'; text = '偏高 · 注意'; }
            else { state = 'alert'; text = '过高 · 注意通风'; }
            break;
        case 'ph':
            if (value < 5.5) { state = 'alert'; text = '极酸 · 需改良'; }
            else if (value < 6.0) { state = 'warning'; text = '偏酸性 · 注意调节'; }
            else if (value <= 7.5) { state = 'good'; text = '中性 · 适宜'; }
            else if (value <= 8.0) { state = 'warning'; text = '偏碱性 · 注意调节'; }
            else { state = 'alert'; text = '极碱 · 需改良'; }
            break;
    }
    return { state, text };
}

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
        const metricChinese = {
            'airTemp': '空气温度', 'airHum': '空气湿度', 'soilMoisture': '土壤湿度',
            'light': '光照强度', 'co2': 'CO2 浓度', 'ph': '土壤 pH 值'
        }[metricName] || metricName;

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
    updateMetricUI('soilMoisture', soilMoisture, moistureValueEl, moistureFill, moistureStatus, soilMoisture !== undefined ? soilMoisture : 0, v => v.toFixed(1));
    updateMetricUI('light', light, lightValueEl, lightFill, lightStatus, light !== undefined ? (light / 15000) * 100 : 0, v => v.toFixed(1));
    updateMetricUI('airTemp', airTemp, airTempValueEl, tempFill, tempStatus, airTemp !== undefined ? ((airTemp + 10) / 55) * 100 : 0, v => v.toFixed(1));
    updateMetricUI('airHum', airHum, airHumValueEl, airHumFill, airHumStatus, airHum !== undefined ? airHum : 0, v => v.toFixed(1));
}
