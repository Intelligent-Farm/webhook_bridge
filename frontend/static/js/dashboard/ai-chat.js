// ---------- AI 农事助手逻辑 ----------
import { showToast } from '../utils/toast.js';
import { API } from '../utils/api.js';
import { addLog } from './logs.js';

let aiChatHistory = [];
let isAiLoading = false;

async function checkAiStatus() {
    try {
        const response = await fetch(API.aiStatus);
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

        const response = await fetch(API.aiAsk, {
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

export function initAiChat() {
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
}
