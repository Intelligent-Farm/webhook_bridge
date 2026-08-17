// ---------- 漂亮的非阻塞 Toast 消息框(全站唯一实现) ----------
import { TOAST_ICONS } from './icons.js';

// 兼容两种历史调用形态:
//   仪表盘三参: showToast(title, message, type)   — 标题自定义,4.5 秒后依赖 CSS .toast.hiding 动画移除
//   认证页两参: showToast(message, type)          — 标题按类型自动生成,3 秒后进入隐藏,400ms 定时移除
export function showToast(titleOrMessage, messageOrType, maybeType) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    let title, message, type;
    if (arguments.length >= 3) {
        title = titleOrMessage;
        message = messageOrType;
        type = maybeType || 'alert';
    } else {
        message = titleOrMessage;
        type = messageOrType || 'info';
        title = type === 'success' ? '成功' : type === 'alert' ? '错误' : '提示';
    }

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

    if (arguments.length >= 3) {
        // 仪表盘风格:依赖 CSS .toast.hiding 的 toastOut 动画 + animationend 事件
        setTimeout(() => {
            toast.classList.add('hiding');
            toast.addEventListener('animationend', () => {
                toast.remove();
            });
        }, 4500);
    } else {
        // 认证页风格:定时移除
        setTimeout(() => {
            toast.classList.add('hiding');
            setTimeout(() => {
                toast.remove();
            }, 400);
        }, 3000);
    }
}
