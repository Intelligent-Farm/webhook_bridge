// ---------- SSE 长连接:实时推送 / 心跳看门狗 / 连接状态指示 ----------
import { showToast } from '../utils/toast.js';
import { API } from '../utils/api.js';
import { addLog } from './logs.js';
import { updateUI } from './gauges.js';
import { appendLivePoint } from './chart.js';

// 侧边栏与页眉额外 DOM 绑定
const systemStatusDot = document.getElementById('systemStatusDot');
const systemStatusText = document.getElementById('systemStatusText');
const uploadStatusVal = document.getElementById('uploadStatusVal');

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

// 客户端心跳看门狗：追踪上次收到数据的时间，检测静默断连
let sseConnected = false;
let lastMessageTime = Date.now();
let disconnectToastShown = false;
const SSE_HEARTBEAT_TIMEOUT = 35000; // 35秒 — 服务端每25秒发一次心跳注释

export function initSSE() {
    const evtSource = new EventSource(API.stream);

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

            // 如果处于”实时”且 Modal 展开，流式刷新图表(经 chart.js 提供的接口,不直接操作图表内部)
            appendLivePoint(data);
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
}
