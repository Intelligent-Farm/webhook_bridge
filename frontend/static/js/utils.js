//公共工具函数-验证码刷新-Toast提示
function refreshCaptcha() {
    const img = document.getElementById('captchaImage');
    img.src = window.captchaUrl + "?t=" + Date.now();
    document.getElementById('captcha').value = '';
}

// 图标统一取自 static/img/icons.svg 雪碧图,颜色由 CSS .toast-{type} 控制(currentColor)
const ICON_SPRITE = window.ICON_SPRITE || '/static/img/icons.svg';
const iconUse = (id) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="${ICON_SPRITE}#${id}"/></svg>`;
const TOAST_ICONS = {
    info: iconUse('icon-toast-info'),
    success: iconUse('icon-toast-success'),
    warning: iconUse('icon-alert-triangle'),
    alert: iconUse('icon-toast-alert')
};

function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    toast.innerHTML = `
        <div class="toast-icon">${TOAST_ICONS[type] || TOAST_ICONS.info}</div>
        <div class="toast-content">
            <div class="toast-title">${type === 'success' ? '成功' : type === 'alert' ? '错误' : '提示'}</div>
            <div class="toast-desc">${message}</div>
        </div>
    `;

    container.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('hiding');
        setTimeout(() => {
            toast.remove();
        }, 400);
    }, 3000);
}