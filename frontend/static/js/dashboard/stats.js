// ---------- 24h 统计与最新数值拉取 ----------
import { API } from '../utils/api.js';
import { updateUI, pulseAllMetrics } from './gauges.js';

// 拉取全局 24h 统计
export async function fetchStats() {
    try {
        const response = await fetch(API.stats);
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

// 拉取单次最新数值
export async function fetchLatestAndUpdate() {
    try {
        const response = await fetch(API.latest);
        if (!response.ok) return;
        const data = await response.json();
        if (data.error) return;
        updateUI(data);
    } catch (err) {
        console.error('拉取最新数值失败:', err);
    }
}

// 手动一键强拉刷新
export function manualRefresh() {
    fetchLatestAndUpdate();
    fetchStats();

    // 强制触发全部卡片跳跃动画
    pulseAllMetrics();

    const btn = document.getElementById('manualRefreshBtn');
    if (!btn) return;
    const btnText = btn.querySelector('.btn-text');
    if (!btnText) return;
    const orig = btnText.textContent;
    btnText.textContent = '已校正最新数据';
    setTimeout(() => { btnText.textContent = orig; }, 1200);
}
