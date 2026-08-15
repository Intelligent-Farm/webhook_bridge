// ---------- DOM 元素绑定 ----------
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

// ---------- 侧边栏与页眉额外 DOM 绑定 ----------
const systemStatusDot = document.getElementById('systemStatusDot');
const systemStatusText = document.getElementById('systemStatusText');
const uploadStatusVal = document.getElementById('uploadStatusVal');
const glanceErrorCount = document.getElementById('glanceErrorCount');

// 页眉药丸真实数据：滚动时间戳队列（5 分钟窗口）+ 最近消息间隔
const DATA_WINDOW_MS = 5 * 60 * 1000; // 系统健康度统计窗口
const recentMsgTimes = [];             // 每条 SSE 数据消息的时间戳
let lastMsgTime = 0;                   // 上一条数据消息时间戳（算上报频率）

// 系统健康度药丸：按最近 5 分钟收到数据的条数估算完整度（期望约每 5 秒一条）
function updateHealthPill() {
    const pill = document.getElementById('glanceHealthPill');
    if (!pill) return;
    const cutoff = Date.now() - DATA_WINDOW_MS;
    while (recentMsgTimes.length && recentMsgTimes[0] < cutoff) recentMsgTimes.shift();
    const ratio = recentMsgTimes.length / 60; // 60 ≈ 5 分钟 / 5 秒
    const pct = Math.min(100, Math.round(ratio * 100));
    pill.classList.remove('val-green', 'val-amber', 'val-red');
    if (ratio >= 0.8) pill.classList.add('val-green');
    else if (ratio >= 0.4) pill.classList.add('val-amber');
    else pill.classList.add('val-red');
    pill.innerText = `${pct}%`;
}

// ---------- 状态标记防高频刷屏 ----------
const previousStates = {
    ph: 'good', co2: 'good', soilMoisture: 'good',
    light: 'good', airTemp: 'good', airHum: 'good'
};

// ---------- 传感器数值跳跃脉冲微动效 ----------
function triggerHeartbeatPulse(element) {
    if (!element) return;
    element.classList.remove('pulse-active');
    void element.offsetWidth; // 触发强制重绘
    element.classList.add('pulse-active');
}

// ---------- 漂亮的非阻塞 Toast 消息框 ----------
// 扁平 SVG 描边图标(Feather 风格),颜色由 CSS .toast-{type} 控制(currentColor)
const TOAST_ICONS = {
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
};

function showToast(title, message, type = 'alert') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    toast.innerHTML = `
        <div class="toast-icon" aria-hidden="true">${TOAST_ICONS[type] || TOAST_ICONS.info}</div>
        <div class="toast-content">
            <div class="toast-title">${title}</div>
            <div class="toast-desc">${message}</div>
        </div>
    `;

    container.appendChild(toast);

    // 平滑移除:依赖 CSS .toast.hiding 的 toastOut 动画 + animationend 事件
    setTimeout(() => {
        toast.classList.add('hiding');
        toast.addEventListener('animationend', () => {
            toast.remove();
        });
    }, 4500);
}

// ---------- 分析传感器区间状态 ----------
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

// ---------- UI 数值绘制更新器 ----------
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

// ---------- UI 全局数据装载 ----------
function updateUI(data) {
    const { temp: airTemp, air_humi: airHum, soil_humi: soilMoisture, light, ph, co2 } = data;

    updateMetricUI('ph', ph, pHValueEl, pHFill, pHStatus, ph !== undefined ? (ph / 14) * 100 : 0, v => v.toFixed(1));
    updateMetricUI('co2', co2, co2ValueEl, co2Fill, co2Status, co2 !== undefined ? (co2 / 2000) * 100 : 0, v => Math.round(v));
    updateMetricUI('soilMoisture', soilMoisture, moistureValueEl, moistureFill, moistureStatus, soilMoisture !== undefined ? soilMoisture : 0, v => v.toFixed(1));
    updateMetricUI('light', light, lightValueEl, lightFill, lightStatus, light !== undefined ? (light / 15000) * 100 : 0, v => v.toFixed(1));
    updateMetricUI('airTemp', airTemp, airTempValueEl, tempFill, tempStatus, airTemp !== undefined ? ((airTemp + 10) / 55) * 100 : 0, v => v.toFixed(1));
    updateMetricUI('airHum', airHum, airHumValueEl, airHumFill, airHumStatus, airHum !== undefined ? airHum : 0, v => v.toFixed(1));
}

// ---------- 拉取全局 24h 统计 ----------
async function fetchStats() {
    try {
        const response = await fetch('/api/stats');
        if (!response.ok) return;
        const data = await response.json();
        if (data.temp) {
            // pH
            document.getElementById('cardAvgPh').innerText = data.ph.avg;
            document.getElementById('cardMaxPh').innerText = data.ph.max;
            document.getElementById('cardMinPh').innerText = data.ph.min;
            // CO2
            document.getElementById('cardAvgCo2').innerText = data.co2.avg;
            document.getElementById('cardMaxCo2').innerText = data.co2.max;
            document.getElementById('cardMinCo2').innerText = data.co2.min;
            // Soil Moisture
            document.getElementById('cardAvgSoil').innerText = data.soil_humi.avg;
            document.getElementById('cardMaxSoil').innerText = data.soil_humi.max;
            document.getElementById('cardMinSoil').innerText = data.soil_humi.min;
            // Light
            document.getElementById('cardAvgLight').innerText = data.light.avg;
            document.getElementById('cardMaxLight').innerText = data.light.max;
            document.getElementById('cardMinLight').innerText = data.light.min;
            // Air Temp
            document.getElementById('cardAvgTemp').innerText = data.temp.avg;
            document.getElementById('cardMaxTemp').innerText = data.temp.max;
            document.getElementById('cardMinTemp').innerText = data.temp.min;
            // Air Hum
            document.getElementById('cardAvgHum').innerText = data.air_humi.avg;
            document.getElementById('cardMaxHum').innerText = data.air_humi.max;
            document.getElementById('cardMinHum').innerText = data.air_humi.min;
        }
    } catch (err) {
        console.error('统计加载失败:', err);
    }
}

// ---------- 拉取单次最新数值 ----------
async function fetchLatestAndUpdate() {
    try {
        const response = await fetch('/api/latest');
        if (!response.ok) return;
        const data = await response.json();
        if (data.error) return;
        updateUI(data);
    } catch (err) {
        console.error('拉取最新数值失败:', err);
    }
}

// ---------- 手动一键强拉刷新 ----------
function manualRefresh() {
    fetchLatestAndUpdate();
    fetchStats();

    // 强制触发全部卡片跳跃动画
    triggerHeartbeatPulse(pHValueEl);
    triggerHeartbeatPulse(co2ValueEl);
    triggerHeartbeatPulse(moistureValueEl);
    triggerHeartbeatPulse(lightValueEl);
    triggerHeartbeatPulse(airTempValueEl);
    triggerHeartbeatPulse(airHumValueEl);

    const btn = document.getElementById('manualRefreshBtn');
    if (!btn) return;
    const btnText = btn.querySelector('.btn-text');
    if (!btnText) return;
    const orig = btnText.textContent;
    btnText.textContent = '已校正最新数据';
    setTimeout(() => { btnText.textContent = orig; }, 1200);
}

// ---------- 国际化实时时钟同步 ----------
const clockFormatter = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
});

function updateClock() {
    const d = new Date();
    // 日期在上、时间在下分两行显示(innerText 的 \n 渲染为换行)
    document.getElementById('liveClock').innerText = clockFormatter.format(d).replace(/\//g, '/').replace(' ', '\n');
}

// ---------- Chart.js 核心图表逻辑 ----------
let currentChart = null;

const fieldMapping = {
    ph: 'ph',
    co2: 'co2',
    soilMoisture: 'soil_humi',
    light: 'light',
    airTemp: 'temp',
    airHum: 'air_humi'
};

// 折线配色单源:首指标翡翠绿、次指标天蓝
// (仪表环仍使用卡片专属传感器霓虹色,两者互不影响)
const LINE_COLORS = ['#10b981', '#0ea5e9'];

// 指标扁平 SVG 图标(纯描边,继承 currentColor,与卡片图标同语言)
const SVG = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const METRIC_ICONS = {
    ph: SVG('<path d="M9 3h6M10 3v14a4 4 0 0 0 8 0V3M14 3v6"/>'),
    co2: SVG('<path d="M2 8h10c1.5 0 2.5-1 2.5-2.5S13.5 3 12 3h-2M2 12h14c1.5 0 2.5 1 2.5 2.5S17.5 17 16 17h-2M2 16h8"/>'),
    soil_humi: SVG('<path d="M12 22a7 7 0 0 0 7-7c0-4.3-7-13-7-13S5 10.7 5 15a7 7 0 0 0 7 7z"/>'),
    light: SVG('<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>'),
    temp: SVG('<path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/>'),
    air_humi: SVG('<path d="M18 10h-.01c.01-.16.01-.32.01-.48a5.5 5.5 0 0 0-10.32-2.58A5 5 0 0 0 4 11.5a5 5 0 0 0 5 5h9a4.5 4.5 0 0 0 0-9z"/><line x1="8" y1="18" x2="8" y2="20"/><line x1="12" y1="18" x2="12" y2="20"/><line x1="16" y1="18" x2="16" y2="20"/>'),
    chart: SVG('<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>')
};

const paramConfig = {
    ph: { name: '土壤 pH 值', unit: '', icon: METRIC_ICONS.ph, yLabel: 'pH值' },
    co2: { name: 'CO₂ 浓度', unit: 'ppm', icon: METRIC_ICONS.co2, yLabel: '浓度 (ppm)' },
    soil_humi: { name: '土壤湿度', unit: '%', icon: METRIC_ICONS.soil_humi, yLabel: '相对湿度 (%)' },
    light: { name: '光照强度', unit: 'lux', icon: METRIC_ICONS.light, yLabel: '光照 (lux)' },
    temp: { name: '空气温度', unit: '°C', icon: METRIC_ICONS.temp, yLabel: '温度 (°C)' },
    air_humi: { name: '空气湿度', unit: '%', icon: METRIC_ICONS.air_humi, yLabel: '相对湿度 (%)' }
};

function getSelectedMetrics() {
    const checkboxes = document.querySelectorAll('#metricCheckboxes input[type="checkbox"]:checked');
    return Array.from(checkboxes).map(cb => cb.value);
}

// ---------- Widescreen Crosshair Plugin with Hover Acrylic Card ----------
const widescreenCrosshair = {
    id: 'widescreenCrosshair',
    afterEvent(chart, args) {
        const { event } = args;
        const isMouseMove = event.type === 'mousemove';
        const isMouseLeave = event.type === 'mouseout' || event.type === 'mouseleave';

        if (isMouseMove) {
            chart.crosshair = {
                x: event.x,
                y: event.y,
                active: true
            };
            chart.draw();
        } else if (isMouseLeave) {
            chart.crosshair = {
                x: null,
                y: null,
                active: false
            };
            chart.draw();
        }
    },
    afterDraw(chart) {
        if (!chart.crosshair || !chart.crosshair.active || chart.crosshair.x === null) {
            return;
        }

        const { ctx, chartArea: { top, bottom, left, right }, scales } = chart;
        const { x, y } = chart.crosshair;

        // Only draw inside the actual chart plot area
        if (x < left || x > right || y < top || y > bottom) return;

        ctx.save();

        // 1. Get corresponding X scale index and time label
        const xScale = scales.x;
        const xIndex = xScale.getValueForPixel(x);

        if (xIndex === undefined || xIndex < 0 || xIndex >= chart.data.labels.length) {
            ctx.restore();
            return;
        }

        const timeLabel = (chart.data.fullLabels && chart.data.fullLabels[xIndex]) ? chart.data.fullLabels[xIndex] : chart.data.labels[xIndex];
        const snappedX = xScale.getPixelForValue(xIndex);

        // 2. Draw vertical and horizontal dashed crosshairs
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.4)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 5]);

        // Vertical dashed line snapped to data point column
        ctx.beginPath();
        ctx.moveTo(snappedX, top);
        ctx.lineTo(snappedX, bottom);
        ctx.stroke();

        // Horizontal dashed line matching cursor's Y value
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
        ctx.stroke();

        // 3. Collect active sensor reading values for Y-axis information
        const points = [];
        chart.data.datasets.forEach((dataset) => {
            const val = dataset.data[xIndex];
            if (val !== undefined && val !== null) {
                const yScale = scales[dataset.yAxisID || 'y'];
                const yPixel = yScale.getPixelForValue(val);
                points.push({
                    label: dataset.label,
                    value: val,
                    color: dataset.borderColor || '#10b981',
                    yPixel: yPixel
                });
            }
        });

        // 4. Highlight points on curves with glowing circle indicators
        ctx.setLineDash([]); // solid lines
        points.forEach(pt => {
            ctx.fillStyle = pt.color;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(snappedX, pt.yPixel, 6, 0, 2 * Math.PI);
            ctx.fill();
            ctx.stroke();
        });

        if (points.length === 0) {
            ctx.restore();
            return;
        }

        // 5. Draw the beautiful floating glassmorphic tooltip card
        const tooltipWidth = 215;
        const lineHeight = 22;
        const padding = 12;
        const headerHeight = 24;
        const tooltipHeight = headerHeight + (points.length * lineHeight) + padding * 2;

        // Auto position card safely within chart area
        let tooltipX = x + 15;
        let tooltipY = y - tooltipHeight / 2;

        if (tooltipX + tooltipWidth > right) {
            tooltipX = x - tooltipWidth - 15;
        }
        if (tooltipY < top) {
            tooltipY = top + 5;
        }
        if (tooltipY + tooltipHeight > bottom) {
            tooltipY = bottom - tooltipHeight - 5;
        }

        // Card styling: 白色玻璃拟态卡片
        ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.5;
        
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(tooltipX, tooltipY, tooltipWidth, tooltipHeight, 10);
        } else {
            ctx.rect(tooltipX, tooltipY, tooltipWidth, tooltipHeight);
        }
        ctx.fill();
        ctx.stroke();

        // Time axis header
        ctx.font = "bold 11px 'Plus Jakarta Sans', sans-serif";
        ctx.fillStyle = '#475569';
        ctx.fillText(`时间: ${timeLabel}`, tooltipX + padding, tooltipY + padding + 10);

        // Divider
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tooltipX + padding, tooltipY + padding + 16);
        ctx.lineTo(tooltipX + tooltipWidth - padding, tooltipY + padding + 16);
        ctx.stroke();

        // Display dataset metrics and values
        let currentY = tooltipY + padding + headerHeight + 8;
        points.forEach(pt => {
            // Visual indicator dot
            ctx.fillStyle = pt.color;
            ctx.beginPath();
            ctx.arc(tooltipX + padding + 5, currentY + 4, 3.5, 0, 2 * Math.PI);
            ctx.fill();

            // Label and Value text
            ctx.font = "600 11px 'Plus Jakarta Sans', sans-serif";
            ctx.fillStyle = '#334155';
            
            const displayName = pt.label.split(' ')[0];
            const text = `${displayName}: ${pt.value}`;
            ctx.fillText(text, tooltipX + padding + 14, currentY + 8);

            currentY += lineHeight;
        });

        ctx.restore();
    }
};

async function renderChartFromAPI() {
    const canvas = document.getElementById('modalChartCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    // 翡翠绿浅色主题下的图表配色常量(对齐 smart-agri-dashboard 绿调网格)
    const labelColor = '#334155';
    const tickColor = '#475569';
    const gridColor = 'rgba(20, 83, 45, 0.06)';
    const xGridColor = 'rgba(20, 83, 45, 0.04)';

    const selectedFields = getSelectedMetrics();
    if (selectedFields.length === 0) {
        if (currentChart) currentChart.destroy();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
    }

    const timeUnit = document.getElementById('modalTimeUnit').value;
    const chartType = document.getElementById('modalChartType').value;

    const params = encodeURIComponent(selectedFields.join(','));
    let url = `/api/trend?params=${params}`;

    if (timeUnit === 'custom') {
        const start = document.getElementById('customStartDate').value; // "YYYY-MM-DDTHH:MM"
        const end = document.getElementById('customEndDate').value;
        if (!start) {
            showToast("输入失效", "自定义查询必须选择开始时间与日期", "warning");
            return;
        }
        // datetime-local 格式需要编码，因为包含特殊字符
        url += `&start=${encodeURIComponent(start)}`;
        if (end) url += `&end=${encodeURIComponent(end)}`;
    } else {
        url += `&unit=${encodeURIComponent(timeUnit)}`;
    }

    try {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error('Trend API error');
        const data = await resp.json();

        // 检查数据是否为空
        if (!data.labels || data.labels.length === 0) {
            showToast("查询失败", "所选时间范围内暂无数据，请尝试调整时间范围或检查传感器是否正常工作", "warning");
            return;
        }

        if (currentChart) currentChart.destroy();

        const datasets = [];
        const yAxes = {};

        selectedFields.forEach((field, index) => {
            const cfg = paramConfig[field];
            const axisId = `y${index === 0 ? '' : '1'}`;
            const lineColor = LINE_COLORS[index % LINE_COLORS.length];

            let fillBg = lineColor + '12';
            if (chartType === 'line') {
                const gradient = ctx.createLinearGradient(0, 0, 0, 320);
                gradient.addColorStop(0, lineColor + '38');
                gradient.addColorStop(1, lineColor + '00');
                fillBg = gradient;
            } else {
                fillBg = lineColor;
            }

            datasets.push({
                label: `${cfg.name} (${cfg.unit})`,
                data: data.datasets[field],
                borderColor: lineColor,
                backgroundColor: fillBg,
                borderWidth: 2.5,
                tension: 0.35,
                fill: chartType === 'line',
                pointBackgroundColor: lineColor,
                pointBorderColor: '#ffffff',
                pointBorderWidth: 1.5,
                pointRadius: 0,
                pointHoverRadius: 0,
                yAxisID: axisId
            });

            yAxes[axisId] = {
                type: 'linear',
                display: true,
                position: index === 0 ? 'left' : 'right',
                title: {
                    display: true,
                    text: cfg.yLabel,
                    color: labelColor,
                    font: { family: "'Plus Jakarta Sans', sans-serif", weight: '700', size: 11 }
                },
                ticks: {
                    color: tickColor,
                    font: { family: "'Plus Jakarta Sans', sans-serif", size: 10, weight: '600' }
                },
                grid: {
                    drawOnChartArea: index === 0,
                    color: gridColor
                }
            };
        });

        currentChart = new Chart(ctx, {
            type: chartType,
            data: {
                labels: data.labels,
                fullLabels: data.full_labels,
                datasets: datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'top',
                        labels: {
                            color: labelColor,
                            font: { family: "'Plus Jakarta Sans', sans-serif", size: 12, weight: '700' },
                            usePointStyle: true,
                            pointStyle: 'circle',
                            padding: 16
                        }
                    },
                    tooltip: {
                        enabled: false // Disable default tooltip in favor of widescreen custom crosshair box
                    }
                },
                scales: {
                    x: {
                        ticks: {
                            color: tickColor,
                            font: { family: "'Plus Jakarta Sans', sans-serif", size: 10, weight: '600' },
                            maxTicksLimit: 10,
                            maxRotation: 0,
                            minRotation: 0
                        },
                        grid: {
                            color: xGridColor
                        }
                    },
                    ...yAxes
                },
                animation: { duration: 0 }
            },
            plugins: [widescreenCrosshair]
        });
    } catch (err) {
        console.error('渲染趋势图出错:', err);
    }
}

// ---------- 模态框打开与关闭控制 ----------
async function openModal(dataType) {
    const dbField = fieldMapping[dataType];

    const checkboxes = document.querySelectorAll('#metricCheckboxes input[type="checkbox"]');
    checkboxes.forEach(cb => {
        cb.checked = (cb.value === dbField);
        cb.disabled = false;
    });

    const cfg = paramConfig[dbField];
    document.getElementById('modalIcon').innerHTML = cfg.icon || METRIC_ICONS.chart;
    document.getElementById('modalTitle').innerHTML = `历史趋势分析`;

    document.getElementById('chartModal').style.display = 'flex';
    document.getElementById('chartModal').focus();
    await renderChartFromAPI();
}

function closeModal() {
    document.getElementById('chartModal').style.display = 'none';
    if (currentChart) currentChart.destroy();
}

function handleCheckboxLimit() {
    const checkboxes = document.querySelectorAll('#metricCheckboxes input[type="checkbox"]');
    const checkedCount = document.querySelectorAll('#metricCheckboxes input[type="checkbox"]:checked').length;
    checkboxes.forEach(cb => {
        if (!cb.checked && checkedCount >= 2) cb.disabled = true;
        else cb.disabled = false;
    });
}

function exportCsv() {
    const selectedFields = getSelectedMetrics();
    if (selectedFields.length === 0) {
        showToast("导出失败", "请先在指标列表中勾选至少一个环境监测项", "warning");
        return;
    }

    const timeUnit = document.getElementById('modalTimeUnit').value;
    const params = encodeURIComponent(selectedFields.join(','));
    let url = `/api/export?params=${params}`;

    if (timeUnit === 'custom') {
        const start = document.getElementById('customStartDate').value; // "YYYY-MM-DDTHH:MM"
        const end   = document.getElementById('customEndDate').value;
        if (!start) {
            showToast("导出失败", "自定义导出区间必须选择开始时间与日期", "warning");
            return;
        }
        if (end && new Date(end) <= new Date(start)) {
            showToast("无效区间", "结束时间必须晚于开始时间", "warning");
            return;
        }
        // datetime-local 返回值补全秒
        const formatCustom = dt => dt + ':00'; // 直接加秒，替换 T 为空格在下一步做
        url += `&start=${encodeURIComponent(formatCustom(start).replace('T', ' '))}`;
        if (end) url += `&end=${encodeURIComponent(formatCustom(end).replace('T', ' '))}`;
    } else {
        const now = new Date();
        let start = new Date();
        if (timeUnit === 'live') start.setMinutes(start.getMinutes() - 5);
        else if (timeUnit === '30m') start.setMinutes(start.getMinutes() - 30);
        else if (timeUnit === '1h') start.setHours(start.getHours() - 1);
        else if (timeUnit === '6h') start.setHours(start.getHours() - 6);
        else if (timeUnit === '12h') start.setHours(start.getHours() - 12);
        else if (timeUnit === 'hour') start.setHours(start.getHours() - 24);
        else if (timeUnit === 'day') start.setDate(start.getDate() - 7);
        else if (timeUnit === 'week') start.setDate(start.getDate() - 56);
        else if (timeUnit === 'month') start.setFullYear(start.getFullYear() - 1);
        else if (timeUnit === 'year') start.setFullYear(start.getFullYear() - 5);

        const pad = n => String(n).padStart(2, '0');
        const formatLocal = d =>
            `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

        url += `&start=${encodeURIComponent(formatLocal(start))}&end=${encodeURIComponent(formatLocal(now))}`;
    }
    window.open(url, '_blank');
}

function exportAllCsv() {
    const allFields = ['ph', 'co2', 'soil_humi', 'light', 'temp', 'air_humi'];
    const params = encodeURIComponent(allFields.join(','));
    const url = `/api/export?params=${params}`;
    window.open(url, '_blank')
}

// ---------- SSE 长连接与页面加载初始化 ----------
// 客户端心跳看门狗：追踪上次收到数据的时间，检测静默断连
let sseConnected = false;
let lastMessageTime = Date.now();
let disconnectToastShown = false;
const SSE_HEARTBEAT_TIMEOUT = 35000; // 35秒 — 服务端每25秒发一次心跳注释

document.addEventListener('DOMContentLoaded', () => {
    fetchLatestAndUpdate();
    fetchStats();

    const evtSource = new EventSource('/api/stream');

    evtSource.onopen = function () {
        sseConnected = true;
        lastMessageTime = Date.now();

        // 更新侧边栏状态指示器为”正常”
        systemStatusDot.classList.remove('offline');
        systemStatusDot.classList.add('online');
        systemStatusText.innerText = '实时正常监测';
        uploadStatusVal.innerText = '实时连接';

        if (disconnectToastShown) {
            // 之前处于断连状态，现在恢复了 → 弹出重连提示
            showToast('网络已恢复', '数据推流连接已重新建立，监测恢复正常', 'info');
            addLog('网络已恢复，数据推流连接重新建立。', 'info');
            disconnectToastShown = false;
        } else {
            addLog('已接入智慧温室数据推流层 (SSE)。', 'info');
        }
    };

    evtSource.onerror = function () {
        sseConnected = false;

        systemStatusDot.classList.remove('online');
        systemStatusDot.classList.add('offline');
        systemStatusText.innerText = '连接已被断开';
        uploadStatusVal.innerText = '重新连接中';

        if (!disconnectToastShown) {
            showToast('网络连接已断开', '正在尝试重新连接数据推流…', 'alert');
            addLog('网络断开，正在尝试重组推流连接…', 'error');
            disconnectToastShown = true;
        }
    };

    evtSource.onmessage = function (event) {
        // 更新心跳时间戳（每次收到真实数据都刷新）
        lastMessageTime = Date.now();

        // 页眉药丸：上报频率 = 最近两条消息间隔；健康度 = 5 分钟窗口内消息密度
        const nowTs = Date.now();
        if (lastMsgTime > 0) {
            const freqPill = document.getElementById('glanceFreqPill');
            if (freqPill) freqPill.innerText = `每 ${((nowTs - lastMsgTime) / 1000).toFixed(1)} 秒`;
        }
        lastMsgTime = nowTs;
        recentMsgTimes.push(nowTs);
        updateHealthPill();

        // 如果之前标记为断连但收到了数据（竞态条件保护）
        if (!sseConnected) {
            sseConnected = true;
            systemStatusDot.classList.remove('offline');
            systemStatusDot.classList.add('online');
            systemStatusText.innerText = '实时正常监测';
            uploadStatusVal.innerText = '实时连接';
            if (disconnectToastShown) {
                showToast('网络已恢复', '数据推流连接已重新建立', 'info');
                addLog('网络已恢复，数据推流连接重新建立。', 'info');
                disconnectToastShown = false;
            }
        }

        try {
            const data = JSON.parse(event.data);
            addLog(`STM32上报: 温度 ${data.temp}°C | 湿度 ${data.air_humi}% | 土湿 ${data.soil_humi}% | 光强 ${data.light}lx | CO2 ${data.co2}ppm | pH ${data.ph}`, 'info');
            updateUI(data);

            // 如果处于”实时”且 Modal 展开，流式刷新图表
            const timeUnit = document.getElementById('modalTimeUnit').value;
            if (document.getElementById('chartModal').style.display === 'flex' && currentChart && timeUnit === 'live') {
                let timeStr = '';
                const formatTime = (dateObj) => {
                    const year = dateObj.getFullYear();
                    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
                    const day = String(dateObj.getDate()).padStart(2, '0');
                    const hh = String(dateObj.getHours()).padStart(2, '0');
                    const mm = String(dateObj.getMinutes()).padStart(2, '0');
                    return `${year}-${month}-${day} ${hh}:${mm}`;
                };

                if (data.time) {
                    try {
                        const sseTime = new Date(data.time);
                        timeStr = formatTime(sseTime);
                    } catch (e) { }
                }
                if (!timeStr) {
                    timeStr = formatTime(new Date());
                }

                const lastLabel = currentChart.data.labels[currentChart.data.labels.length - 1];
                const selectedFields = getSelectedMetrics();

                if (lastLabel === timeStr) {
                    selectedFields.forEach((field, index) => {
                        const val = data[field];
                        if (currentChart.data.datasets[index]) {
                            currentChart.data.datasets[index].data[currentChart.data.datasets[index].data.length - 1] = val;
                        }
                    });
                } else {
                    currentChart.data.labels.push(timeStr);
                    if (currentChart.data.fullLabels) {
                        currentChart.data.fullLabels.push(timeStr);
                    }
                    selectedFields.forEach((field, index) => {
                        const val = data[field];
                        if (currentChart.data.datasets[index]) {
                            currentChart.data.datasets[index].data.push(val);
                        }
                    });
                }

                if (currentChart.data.labels.length > 60) {
                    currentChart.data.labels.shift();
                    if (currentChart.data.fullLabels) {
                        currentChart.data.fullLabels.shift();
                    }
                    currentChart.data.datasets.forEach(dataset => dataset.data.shift());
                }
                currentChart.update();
            }
        } catch (e) {
            console.error('解析 SSE 数据失败', e);
        }
    };

    // ---------- 客户端心跳看门狗：检测 TCP 半开连接导致的静默断连 ----------
    // 浏览器 EventSource 的 onerror 在 WiFi 断开时可能不会立即触发（TCP 半开状态），
    // 因此用一个独立定时器检查距离上次收到数据的时间，
    // 超过 35 秒（服务端心跳间隔 25 秒 + 10 秒容错）则判定为断连。
    setInterval(() => {
        const now = Date.now();
        if (sseConnected && (now - lastMessageTime) > SSE_HEARTBEAT_TIMEOUT) {
            // 超过35秒没收到任何数据，大概率是 TCP 半开连接，主动标记为断连
            sseConnected = false;
            systemStatusDot.classList.remove('online');
            systemStatusDot.classList.add('offline');
            systemStatusText.innerText = '连接超时无响应';
            uploadStatusVal.innerText = '连接超时';

            if (!disconnectToastShown) {
                showToast('数据连接超时', '超过 35 秒未收到传感器数据，网络可能已中断', 'alert');
                addLog('数据连接超时：超过 35 秒未收到任何传感器数据，网络可能已中断。', 'error');
                disconnectToastShown = true;
            }
        }
        updateHealthPill(); // 数据静默时健康度随窗口滑动自动降级
    }, 8000);

    setInterval(updateClock, 1000);
    setInterval(fetchStats, 30000);

    document.getElementById('manualRefreshBtn').addEventListener('click', manualRefresh);
    document.getElementById('exportAllCsvBtn').addEventListener('click', exportAllCsv);
    updateClock();

    // 卡片点击与键盘触发事件绑定
    document.querySelectorAll('.card').forEach(card => {
        const handler = (e) => {
            const type = card.getAttribute('data-type');
            if (type) openModal(type);
        };
        card.addEventListener('click', handler);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handler(e);
            }
        });
    });

    // 模态框关闭控制
    document.getElementById('closeModalBtn').addEventListener('click', closeModal);
    window.addEventListener('click', (e) => {
        const modal = document.getElementById('chartModal');
        if (e.target === modal) closeModal();
    });

    document.getElementById('modalTimeUnit').addEventListener('change', (e) => {
        document.getElementById('customDateGroup').style.display = e.target.value === 'custom' ? 'flex' : 'none';
        if (e.target.value !== 'custom') renderChartFromAPI();
    });

    document.getElementById('modalChartType').addEventListener('change', renderChartFromAPI);
    document.getElementById('applyCustomDateBtn').addEventListener('click', renderChartFromAPI);
    document.getElementById('exportCsvBtn').addEventListener('click', exportCsv);

    document.querySelectorAll('#metricCheckboxes input[type="checkbox"]').forEach(cb => {
        cb.addEventListener('change', () => {
            handleCheckboxLimit();
            renderChartFromAPI();
        });
    });

    // 主题已固定为翡翠绿浅色(对齐 smart-agri-dashboard),主题切换逻辑已移除
});

// ---------- 系统运行终端控制逻辑 ----------
let systemLogs = [];

// 新增日志
function addNewLog(log) {
    systemLogs.push(log);
    updateLogCounts();
    saveLogs();
}

//保存日志
function saveLogs() {
    localStorage.setItem('systemLogs', JSON.stringify(systemLogs));
}

// 初始化
document.addEventListener('DOMContentLoaded', function() {
    const saved = localStorage.getItem('systemLogs');
    if (saved) {
        systemLogs = JSON.parse(saved);
    }
    updateLogCounts();
});

//更新日志统计
function updateLogCounts() {
    const total = systemLogs.length;

    const countEl = document.getElementById('logCount');
    if (countEl) countEl.innerText = `共 ${total} 条日志`;

    const errCount = systemLogs.filter(l => l.level === 'error').length;
    const glanceErr = document.getElementById('glanceErrorCount');
    if (glanceErr) glanceErr.innerText = `${errCount} 条`;
}

function openLogModal() {
    updateLogCounts();

    // 打开模态框
    const modal = document.getElementById('logModal');
    if (modal) {
        modal.style.display = 'flex';
        // 自动聚焦到关闭按钮
        document.getElementById('closeLogModalBtn')?.focus();

        // 滚动到终端最底部
        const terminal = document.getElementById('logTerminal');
        if (terminal) {
            terminal.scrollTop = terminal.scrollHeight;
        }
    }
}

function closeLogModal() {
    const modal = document.getElementById('logModal');
    if (modal) modal.style.display = 'none';
}


// ---------- AI 助手悬浮球 + 悬浮面板交互(对齐 smart-agri-dashboard) ----------
function openAiPanel() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    panel.style.display = 'flex';
    applyAiPanelState();

    // 滚动聊天区到底部
    const chatArea = document.getElementById('aiChatArea');
    if (chatArea) chatArea.scrollTop = chatArea.scrollHeight;
}

function closeAiPanel() {
    const panel = document.getElementById('aiPanel');
    if (panel) panel.style.display = 'none';
}

function toggleAiPanel() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    if (panel.style.display === 'flex') closeAiPanel();
    else openAiPanel();
}

// 面板位置/尺寸记忆:localStorage('aiPanelState') { w, h, left, top }
function getAiPanelState() {
    try { return JSON.parse(localStorage.getItem('aiPanelState') || 'null'); }
    catch { return null; }
}

function applyAiPanelState() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    const st = getAiPanelState();
    if (st && typeof st.w === 'number' && typeof st.h === 'number') {
        panel.style.width = Math.min(Math.max(280, st.w), window.innerWidth - 16) + 'px';
        panel.style.height = Math.min(Math.max(320, st.h), window.innerHeight - 16) + 'px';
        if (typeof st.left === 'number' && typeof st.top === 'number') {
            panel.style.left = st.left + 'px';
            panel.style.top = st.top + 'px';
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
        }
    }
    requestAnimationFrame(clampAiPanelToViewport);
}

function clampAiPanelToViewport() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = r.left, top = r.top;
    left = Math.min(Math.max(8, left), Math.max(8, vw - r.width - 8));
    top = Math.min(Math.max(8, top), Math.max(8, vh - r.height - 8));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
}

function saveAiPanelState() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    localStorage.setItem('aiPanelState', JSON.stringify({ w: r.width, h: r.height, left: r.left, top: r.top }));
}

// 顶部拖动条移动面板:按下时缓存矩形,rAF 节流
// (DEVLOG 7.7:pointermove 内不调 getBoundingClientRect,避免 layout thrashing)
function initAiPanelDrag() {
    const bar = document.getElementById('aiDragBar');
    if (!bar) return;
    bar.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const panel = document.getElementById('aiPanel');
        const rect = panel.getBoundingClientRect();
        const startX = e.clientX, startY = e.clientY;
        const baseLeft = rect.left, baseTop = rect.top;
        let raf = null, lastX = startX, lastY = startY;

        const onMove = (ev) => {
            lastX = ev.clientX; lastY = ev.clientY;
            if (raf) return;
            raf = requestAnimationFrame(() => {
                panel.style.left = (baseLeft + lastX - startX) + 'px';
                panel.style.top = (baseTop + lastY - startY) + 'px';
                panel.style.right = 'auto';
                panel.style.bottom = 'auto';
                raf = null;
            });
        };
        const onUp = () => {
            if (raf) cancelAnimationFrame(raf);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            saveAiPanelState();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp, { once: true });
    });
}

// 四角缩放:对侧角固定,统一以 left/top 定位
function initAiPanelResize() {
    document.querySelectorAll('.ai-rs').forEach(handle => {
        handle.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const panel = document.getElementById('aiPanel');
            const dir = handle.dataset.dir;
            const rect = panel.getBoundingClientRect();
            const startX = e.clientX, startY = e.clientY;
            const base = { left: rect.left, top: rect.top, w: rect.width, h: rect.height };
            const MIN_W = 280, MIN_H = 320;
            let raf = null, lastX = startX, lastY = startY;

            const onMove = (ev) => {
                lastX = ev.clientX; lastY = ev.clientY;
                if (raf) return;
                raf = requestAnimationFrame(() => {
                    let { left, top, w, h } = base;
                    const dx = lastX - startX, dy = lastY - startY;
                    if (dir.includes('r')) w = base.w + dx;
                    if (dir.includes('l')) { w = base.w - dx; left = base.left + dx; }
                    if (dir.includes('b')) h = base.h + dy;
                    if (dir.includes('t')) { h = base.h - dy; top = base.top + dy; }
                    if (w < MIN_W) { if (dir.includes('l')) left -= (MIN_W - w); w = MIN_W; }
                    if (h < MIN_H) { if (dir.includes('t')) top -= (MIN_H - h); h = MIN_H; }
                    panel.style.left = left + 'px';
                    panel.style.top = top + 'px';
                    panel.style.width = w + 'px';
                    panel.style.height = h + 'px';
                    panel.style.right = 'auto';
                    panel.style.bottom = 'auto';
                    raf = null;
                });
            };
            const onUp = () => {
                if (raf) cancelAnimationFrame(raf);
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                saveAiPanelState();
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp, { once: true });
        });
    });
}

// 悬浮球:长按 120ms 激活拖拽、激活瞬间对齐指针、反馈只加深投影绝不 scale;
// 单击切换面板;位置记忆在 localStorage('aiFabPos')
function initAiFab() {
    const fab = document.getElementById('aiFab');
    if (!fab) return;

    // 恢复记忆位置
    try {
        const st = JSON.parse(localStorage.getItem('aiFabPos') || 'null');
        if (st && typeof st.left === 'number' && typeof st.top === 'number') {
            fab.style.left = st.left + 'px';
            fab.style.top = st.top + 'px';
            fab.style.right = 'auto';
            fab.style.bottom = 'auto';
        }
    } catch { }

    let pressTimer = null, dragging = false, moved = false;
    let startX = 0, startY = 0, lastX = 0, lastY = 0, baseLeft = 0, baseTop = 0, raf = null;

    fab.addEventListener('pointerdown', (e) => {
        startX = e.clientX; startY = e.clientY;
        moved = false;
        pressTimer = setTimeout(() => {
            dragging = true;
            fab.classList.add('fab-drag-arm');
            const r = fab.getBoundingClientRect();
            baseLeft = r.left; baseTop = r.top;
        }, 120);
    });

    window.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        if (Math.abs(e.clientX - startX) > 4 || Math.abs(e.clientY - startY) > 4) moved = true;
        lastX = e.clientX; lastY = e.clientY;
        if (raf) return;
        raf = requestAnimationFrame(() => {
            fab.style.left = (baseLeft + lastX - startX) + 'px';
            fab.style.top = (baseTop + lastY - startY) + 'px';
            fab.style.right = 'auto';
            fab.style.bottom = 'auto';
            raf = null;
        });
    });

    window.addEventListener('pointerup', () => {
        clearTimeout(pressTimer);
        if (dragging) {
            dragging = false;
            fab.classList.remove('fab-drag-arm');
            const r = fab.getBoundingClientRect();
            localStorage.setItem('aiFabPos', JSON.stringify({ left: r.left, top: r.top }));
            if (moved) {
                // 拖拽结束后的派生 click 应被吞掉,避免误开面板
                fab.dataset.suppress = '1';
                setTimeout(() => delete fab.dataset.suppress, 0);
            }
        }
    });

    fab.addEventListener('click', () => {
        if (fab.dataset.suppress) return;
        toggleAiPanel();
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initAiFab();
    initAiPanelDrag();
    initAiPanelResize();
    document.getElementById('closeAiPanelBtn')?.addEventListener('click', closeAiPanel);
});

// ---------- 侧边栏折叠/展开(状态记忆在 localStorage('sidebarCollapsed')) ----------
function initSidebarToggle() {
    const sidebar = document.querySelector('.sidebar');
    const btn = document.getElementById('sidebarToggleBtn');
    if (!sidebar || !btn) return;

    const stored = () => { try { return localStorage.getItem('sidebarCollapsed') === '1'; } catch { return false; } };
    const apply = (collapsed) => {
        sidebar.classList.toggle('collapsed', collapsed);
        btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        btn.title = collapsed ? '展开侧边栏' : '收起侧边栏';
    };

    apply(stored());

    btn.addEventListener('click', () => {
        const collapsed = sidebar.classList.toggle('collapsed');
        apply(collapsed);
        try { localStorage.setItem('sidebarCollapsed', collapsed ? '1' : '0'); } catch { }
    });

    // 移动端(≤768px)无折叠形态:切回桌面时恢复记忆的折叠态
    const mq = window.matchMedia('(max-width: 768px)');
    const onMq = (e) => apply(e.matches ? false : stored());
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else mq.addListener(onMq);
}

document.addEventListener('DOMContentLoaded', initSidebarToggle);

document.addEventListener('DOMContentLoaded', () => {
    try {
        const saved = localStorage.getItem('systemLogs');
        if (saved) {
            systemLogs = JSON.parse(saved);
            updateLogCounts();

            // 清空默认内容，重新渲染加载的所有日志
            const terminal = document.getElementById('logTerminal');
            if (terminal) terminal.innerHTML = '';
            systemLogs.forEach(renderLog);
        }
    } catch (e) {
        console.error('加载本地运行日志出错', e);
    }

    // 绑定侧边栏按钮和关闭按钮
    document.getElementById('openLogModalBtn')?.addEventListener('click', openLogModal);
    document.getElementById('closeLogModalBtn')?.addEventListener('click', closeLogModal);

    window.addEventListener('click', (e) => {
        const modal = document.getElementById('logModal');
        if (e.target === modal) closeLogModal();
    });

    // 键盘 Esc 关闭支持
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeModal();
            closeLogModal();
            closeAiPanel();
        }
    });

    document.getElementById('exportLogBtn')?.addEventListener('click', exportLogs);
    document.getElementById('clearLogBtn')?.addEventListener('click', clearLogs);

    document.getElementById('logLevelFilter')?.addEventListener('change', () => {
        const terminal = document.getElementById('logTerminal');
        if (terminal) terminal.innerHTML = '';
        systemLogs.forEach(renderLog);
    });

    // AI 助手事件绑定已迁移至悬浮球/面板交互模块(见 initAiFab/initAiPanelDrag/initAiPanelResize)
});

const logTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
});

function addLog(message, level = 'info') {
    const timeStr = logTimeFormatter.format(new Date());
    const logObj = { time: timeStr, message, level };
    systemLogs.push(logObj);

    if (systemLogs.length > 1000) systemLogs.shift();

    updateLogCounts();
    renderLog(logObj);
    saveLogs();
}

function renderLog(log) {
    const filter = document.getElementById('logLevelFilter');
    if (filter && filter.value !== 'all' && filter.value !== log.level) return;

    const terminal = document.getElementById('logTerminal');
    if (!terminal) return;

    const entry = document.createElement('div');
    entry.className = `log-entry log-${log.level}`;

    let prefix = '[INFO]';
    if (log.level === 'warn') prefix = '[WARN]';
    if (log.level === 'error') prefix = '[ERROR]';

    entry.innerHTML = `<span class="log-time">[${log.time}]</span> <span class="log-msg">${prefix} ${log.message}</span>`;
    terminal.appendChild(entry);

    terminal.scrollTop = terminal.scrollHeight;
}

function clearLogs() {
    systemLogs = [];
    const terminal = document.getElementById('logTerminal');
    if (terminal) terminal.innerHTML = '';
    updateLogCounts();
    saveLogs();
    addLog('运行终端已成功重置并就绪', 'info');
}

function exportLogs() {
    if (systemLogs.length === 0) {
        showToast("导出失败", "当前日志终端暂无任何数据记录可供导出", "warning");
        return;
    }

    let content = "=== Intelligent Farm System Console Logs ===\n";
    content += `导出时间: ${new Date().toLocaleString('zh-CN')}\n\n`;

    systemLogs.forEach(log => {
        let prefix = '[INFO] ';
        if (log.level === 'warn') prefix = '[WARN] ';
        if (log.level === 'error') prefix = '[ERROR]';
        content += `[${log.time}] ${prefix} ${log.message}\n`;
    });

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `farm_system_log_${new Date().getTime()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
}

// ---------- 用户设置模态框逻辑 ----------
let currentUserProfile = null;

async function fetchUserProfile() {
    try {
        const response = await fetch('/auth/profile');
        if (!response.ok) throw new Error('获取用户信息失败');
        const data = await response.json();
        if (data.code === 0) {
            currentUserProfile = data.data;
            document.getElementById('currentUsername').value = data.data.username;
        }
    } catch (err) {
        console.error('获取用户信息失败:', err);
    }
}

function openSettingsModal() {
    fetchUserProfile();
    const modal = document.getElementById('settingsModal');
    if (modal) {
        modal.style.display = 'flex';
        document.getElementById('closeSettingsModalBtn')?.focus();
    }
}

function closeSettingsModal() {
    const modal = document.getElementById('settingsModal');
    if (modal) modal.style.display = 'none';
}

function switchSettingsTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.settings-panel').forEach(panel => panel.classList.remove('active'));
    
    const btn = document.querySelector(`[data-tab="${tabName}"]`);
    const panel = document.getElementById(`panel-${tabName}`);
    
    if (btn) btn.classList.add('active');
    if (panel) panel.classList.add('active');
}

async function saveUsername() {
    const newUsername = document.getElementById('newUsername').value.trim();
    
    if (!newUsername) {
        showToast('修改失败', '请输入新用户名', 'warning');
        return;
    }
    
    if (newUsername.length < 3 || newUsername.length > 20) {
        showToast('修改失败', '用户名长度需在3-20字符之间', 'warning');
        return;
    }
    
    if (newUsername === currentUserProfile?.username) {
        showToast('修改失败', '新用户名与当前用户名相同', 'warning');
        return;
    }
    
    try {
        const response = await fetch('/auth/profile', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ new_username: newUsername })
        });
        
        const data = await response.json();
        
        if (data.code === 0) {
            showToast('修改成功', '用户名已更新', 'info');
            currentUserProfile.username = newUsername;
            document.getElementById('currentUsername').value = newUsername;
            document.getElementById('newUsername').value = '';
            
            document.querySelector('.pill-val.val-green').innerText = newUsername;
        } else {
            showToast('修改失败', data.message, 'warning');
        }
    } catch (err) {
        showToast('修改失败', '网络错误，请稍后重试', 'warning');
    }
}

async function savePassword() {
    const oldPassword = document.getElementById('oldPassword').value.trim();
    const newPassword = document.getElementById('newPassword').value.trim();
    const confirmPassword = document.getElementById('confirmPassword').value.trim();
    
    if (!oldPassword || !newPassword) {
        showToast('修改失败', '原密码和新密码不能为空', 'warning');
        return;
    }
    
    if (newPassword !== confirmPassword) {
        showToast('修改失败', '两次输入的新密码不一致', 'warning');
        return;
    }
    
    if (newPassword.length < 6) {
        showToast('修改失败', '新密码长度至少6位', 'warning');
        return;
    }
    
    try {
        const response = await fetch('/auth/password', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                old_password: oldPassword,
                new_password: newPassword,
                confirm_password: confirmPassword
            })
        });
        
        const data = await response.json();
        
        if (data.code === 0) {
            showToast('修改成功', '密码已更新，请重新登录', 'info');
            document.getElementById('oldPassword').value = '';
            document.getElementById('newPassword').value = '';
            document.getElementById('confirmPassword').value = '';
            closeSettingsModal();
        } else {
            showToast('修改失败', data.message, 'warning');
        }
    } catch (err) {
        showToast('修改失败', '网络错误，请稍后重试', 'warning');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('settingsBtn')?.addEventListener('click', openSettingsModal);
    document.getElementById('closeSettingsModalBtn')?.addEventListener('click', closeSettingsModal);

    window.addEventListener('click', (e) => {
        const modal = document.getElementById('settingsModal');
        if (e.target === modal) closeSettingsModal();
    });

    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeSettingsModal();
        }
    });

    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            switchSettingsTab(btn.dataset.tab);
        });
    });

    document.getElementById('saveUsernameBtn')?.addEventListener('click', saveUsername);
    document.getElementById('savePasswordBtn')?.addEventListener('click', savePassword);
});

// ---------- AI 农事助手逻辑 ----------
let aiChatHistory = [];
let isAiLoading = false;

async function checkAiStatus() {
    try {
        const response = await fetch('/api/ai/status');
        if (!response.ok) throw new Error('获取 AI 状态失败');
        const data = await response.json();
        const statusDot = document.getElementById('aiStatusDot');
        const statusText = document.getElementById('aiStatusText');

        if (data.code === 0 && data.data.configured) {
            if (statusDot) statusDot.classList.add('ai-status-online');
            if (statusText) statusText.innerText = '已连接';
        } else {
            if (statusDot) statusDot.classList.add('ai-status-offline');
            if (statusText) statusText.innerText = '未配置';
            addLog('AI 农事助手未配置 API Key，请在 .env 文件中设置', 'warn');
        }
    } catch (err) {
        const statusDot = document.getElementById('aiStatusDot');
        const statusText = document.getElementById('aiStatusText');
        if (statusDot) statusDot.classList.add('ai-status-offline');
        if (statusText) statusText.innerText = '不可用';
    }
}

function addAiMessage(content, isUser = false) {
    const chatArea = document.getElementById('aiChatArea');
    if (!chatArea) return;

    const messageDiv = document.createElement('div');
    messageDiv.className = isUser ? 'ai-message ai-user' : 'ai-message ai-assistant';

    const contentDiv = document.createElement('div');
    contentDiv.className = 'ai-message-content';

    if (isUser) {
        contentDiv.innerHTML = `<p>${content}</p>`;
    } else {
        // Render Markdown to HTML using marked.js
        if (typeof marked !== 'undefined') {
            marked.setOptions({ breaks: true, gfm: true });
            contentDiv.innerHTML = marked.parse(content);
        } else {
            contentDiv.innerHTML = content.replace(/\n/g, '<br>');
        }
    }

    messageDiv.appendChild(contentDiv);
    chatArea.appendChild(messageDiv);

    chatArea.scrollTop = chatArea.scrollHeight;
}

function showAiLoading() {
    isAiLoading = true;
    const chatArea = document.getElementById('aiChatArea');
    if (!chatArea) return;

    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'ai-message ai-loading';
    loadingDiv.id = 'aiLoading';
    loadingDiv.innerHTML = `
        <div class="ai-message-content">
            <div class="ai-loading-dots">
                <span class="dot"></span>
                <span class="dot"></span>
                <span class="dot"></span>
            </div>
            <p>AI 正在分析数据...</p>
        </div>
    `;
    chatArea.appendChild(loadingDiv);
    chatArea.scrollTop = chatArea.scrollHeight;

    const sendBtn = document.getElementById('aiSendBtn');
    if (sendBtn) sendBtn.disabled = true;
    document.querySelectorAll('.ai-chip').forEach(chip => chip.disabled = true);
}

function hideAiLoading() {
    isAiLoading = false;
    const loadingDiv = document.getElementById('aiLoading');
    if (loadingDiv) loadingDiv.remove();

    const sendBtn = document.getElementById('aiSendBtn');
    if (sendBtn) sendBtn.disabled = false;
    document.querySelectorAll('.ai-chip').forEach(chip => chip.disabled = false);
}

async function askAI(question = '') {
    if (isAiLoading) return;

    if (question.trim()) {
        addAiMessage(question, true);
        aiChatHistory.push({ role: 'user', content: question });
    }

    showAiLoading();

    try {
        // 一键分析（question 为空）时不传历史记录，避免孤立的 assistant
        // 消息破坏对话结构导致 AI 返回空内容
        const historyToSend = question.trim() ? aiChatHistory.slice(-3) : [];

        const response = await fetch('/api/ai/ask', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                question: question.trim(),
                history: historyToSend
            })
        });

        const data = await response.json();

        hideAiLoading();

        if (data.code === 202) {
            // Queue full — auto-retry after 3 seconds
            hideAiLoading();
            showToast('排队等待中', '当前访问人数较多，3秒后自动重试...', 'info');
            addLog(`AI 排队等待: ${data.message}`, 'info');
            setTimeout(() => askAI(''), 3000);
        } else if (data.code === 0) {
            const responseText = data.data.response;
            if (responseText && responseText.trim()) {
                addAiMessage(responseText);
                aiChatHistory.push({ role: 'assistant', content: responseText });

                if (aiChatHistory.length > 6) {
                    aiChatHistory = aiChatHistory.slice(-6);
                }

                addLog(`AI 农事助手回复: ${responseText.substring(0, 50)}...`, 'info');
            } else {
                showToast('AI 返回为空', 'AI 未返回有效内容，请重试', 'warning');
                addLog('AI 返回内容为空，请重试', 'error');
            }
        } else {
            showToast('AI 请求失败', data.message, 'warning');
            addLog(`AI 请求失败: ${data.message}`, 'error');
        }
    } catch (err) {
        hideAiLoading();
        showToast('AI 请求失败', '网络错误，请稍后重试', 'warning');
        addLog(`AI 请求异常: ${err}`, 'error');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    checkAiStatus();

    // 快捷提问芯片:data-q 为空 = 一键分析当前数据
    document.querySelectorAll('.ai-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            askAI(chip.dataset.q || '');
        });
    });

    document.getElementById('aiSendBtn')?.addEventListener('click', () => {
        const input = document.getElementById('aiInput');
        if (input && input.value.trim()) {
            askAI(input.value.trim());
            input.value = '';
        }
    });

    document.getElementById('aiInput')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            document.getElementById('aiSendBtn')?.click();
        }
    });
});
