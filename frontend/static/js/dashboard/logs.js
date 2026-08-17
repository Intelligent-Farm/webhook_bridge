// ---------- 系统运行终端控制逻辑 ----------
import { showToast } from '../utils/toast.js';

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

export function closeLogModal() {
    const modal = document.getElementById('logModal');
    if (modal) modal.style.display = 'none';
}

const logTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
});

export function addLog(message, level = 'info') {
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

// 初始化:恢复 localStorage 历史日志并绑定日志弹窗交互
export function initLogs() {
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
    updateLogCounts();

    // 绑定侧边栏按钮和关闭按钮
    document.getElementById('openLogModalBtn')?.addEventListener('click', openLogModal);
    document.getElementById('closeLogModalBtn')?.addEventListener('click', closeLogModal);

    window.addEventListener('click', (e) => {
        const modal = document.getElementById('logModal');
        if (e.target === modal) closeLogModal();
    });

    document.getElementById('exportLogBtn')?.addEventListener('click', exportLogs);
    document.getElementById('clearLogBtn')?.addEventListener('click', clearLogs);

    document.getElementById('logLevelFilter')?.addEventListener('change', () => {
        const terminal = document.getElementById('logTerminal');
        if (terminal) terminal.innerHTML = '';
        systemLogs.forEach(renderLog);
    });
}
