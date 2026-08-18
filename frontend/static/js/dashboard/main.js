// ---------- 仪表盘入口:统一初始化各功能模块 ----------
import { initLogs, closeLogModal } from './logs.js';
import { initSSE } from './sse.js';
import { fetchStats, fetchLatestAndUpdate, manualRefresh } from './stats.js';
import { openModal, closeModal, handleCheckboxLimit, renderChartFromAPI, exportCsv, exportAllCsv } from './chart.js';
import { initAiPanel, closeAiPanel } from './ai-panel.js';
import { initAiChat } from './ai-chat.js';
import { initSettings, closeSettingsModal, openSettingsModal } from './settings.js';
import { initChrome, closeUserMenu } from './chrome.js';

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

// type="module" 脚本天然延迟执行,DOM 已解析完毕,无需 DOMContentLoaded
initLogs();
initSSE();
fetchLatestAndUpdate();
fetchStats();

setInterval(updateClock, 1000);
setInterval(fetchStats, 30000);
updateClock();

// 手动刷新 / 一键导出
document.getElementById('manualRefreshBtn').addEventListener('click', manualRefresh);
document.getElementById('exportAllCsvBtn').addEventListener('click', exportAllCsv);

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

// 趋势模态框控制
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

// 键盘 Esc 统一关闭所有浮层(原分散在日志/设置/用户菜单三处,合并后行为等价)
window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeModal();
    closeLogModal();
    closeAiPanel();
    closeSettingsModal();
    closeUserMenu();
});

initAiPanel();
initAiChat();
initSettings();
initChrome();

// 头像下拉「用户设置」入口:收起下拉 + 打开设置弹窗(接线在组合根,模块间互不引用)
document.getElementById('userSettingsEntry')?.addEventListener('click', () => {
    closeUserMenu();
    openSettingsModal();
});

// 主题已固定为翡翠绿浅色(对齐 smart-agri-dashboard),主题切换逻辑已移除
