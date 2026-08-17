// ---------- 验证码刷新(登录/注册页共用) ----------
import { PAGE_URLS } from '../utils/api.js';

export function refreshCaptcha() {
    const img = document.getElementById('captchaImage');
    if (!img) return;
    img.src = PAGE_URLS.captcha + "?t=" + Date.now();
    const input = document.getElementById('captcha');
    if (input) input.value = '';
}

// 绑定验证码图片与刷新按钮的点击刷新(原为模板内联 onclick,现由 JS 统一绑定)
export function initCaptcha() {
    const img = document.getElementById('captchaImage');
    const btn = document.querySelector('.captcha-refresh');
    if (img) img.addEventListener('click', refreshCaptcha);
    if (btn) btn.addEventListener('click', refreshCaptcha);
}
