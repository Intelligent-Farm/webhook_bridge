// ---------- Chart.js 趋势图:参数配置 / 十字线插件 / 渲染 / 模态框 / CSV 导出 ----------
import { iconUse } from '../utils/icons.js';
import { showToast } from '../utils/toast.js';
import { API } from '../utils/api.js';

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

// 指标图标统一取自 static/img/icons.svg 雪碧图(纯描边,继承 currentColor,与卡片图标同语言)
const METRIC_ICONS = {
    ph: iconUse('icon-metric-ph'),
    co2: iconUse('icon-metric-co2'),
    soil_humi: iconUse('icon-droplet'),
    light: iconUse('icon-metric-light'),
    temp: iconUse('icon-metric-temp'),
    air_humi: iconUse('icon-metric-air-humi'),
    chart: iconUse('icon-chart')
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

export async function renderChartFromAPI() {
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
    let url = `${API.trend}?params=${params}`;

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
export async function openModal(dataType) {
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

export function closeModal() {
    document.getElementById('chartModal').style.display = 'none';
    if (currentChart) currentChart.destroy();
}

export function handleCheckboxLimit() {
    const checkboxes = document.querySelectorAll('#metricCheckboxes input[type="checkbox"]');
    const checkedCount = document.querySelectorAll('#metricCheckboxes input[type="checkbox"]:checked').length;
    checkboxes.forEach(cb => {
        if (!cb.checked && checkedCount >= 2) cb.disabled = true;
        else cb.disabled = false;
    });
}

export function exportCsv() {
    const selectedFields = getSelectedMetrics();
    if (selectedFields.length === 0) {
        showToast("导出失败", "请先在指标列表中勾选至少一个环境监测项", "warning");
        return;
    }

    const timeUnit = document.getElementById('modalTimeUnit').value;
    const params = encodeURIComponent(selectedFields.join(','));
    let url = `${API.export}?params=${params}`;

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

export function exportAllCsv() {
    const allFields = ['ph', 'co2', 'soil_humi', 'light', 'temp', 'air_humi'];
    const params = encodeURIComponent(allFields.join(','));
    const url = `${API.export}?params=${params}`;
    window.open(url, '_blank')
}

// ---------- SSE 实时追加数据点(live 模式且弹窗展开时流式刷新) ----------
// 由 sse.js 调用:图表内部数据不再被外部直接修改
export function appendLivePoint(data) {
    const timeUnitEl = document.getElementById('modalTimeUnit');
    if (!timeUnitEl) return;
    const timeUnit = timeUnitEl.value;
    if (document.getElementById('chartModal').style.display !== 'flex' || !currentChart || timeUnit !== 'live') return;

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
