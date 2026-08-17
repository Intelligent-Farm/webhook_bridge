// ---------- 图标雪碧图与 Toast 图标映射(全站共用) ----------
// 图标统一取自 static/img/icons.svg 雪碧图,颜色由 CSS .toast-{type} 控制(currentColor)
// ICON_SPRITE 由各页面模板内联 <script> 经 url_for 注入 window.ICON_SPRITE,此处提供硬编码回退
export const ICON_SPRITE = window.ICON_SPRITE || '/static/img/icons.svg';

export const iconUse = (id) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="${ICON_SPRITE}#${id}"/></svg>`;

export const TOAST_ICONS = {
    info: iconUse('icon-toast-info'),
    success: iconUse('icon-toast-success'),
    warning: iconUse('icon-alert-triangle'),
    alert: iconUse('icon-toast-alert')
};
