// ---------- 后端 API 路径集中管理 ----------
// 登录/注册/退出等由模板内联 <script> 经 url_for 注入 window.* 的路径优先,
// 其余接口按后端路由硬编码(与 routes/ 蓝图注册保持一致)

// 仪表盘数据接口
export const API = {
    latest: '/api/latest',
    stats: '/api/stats',
    stream: '/api/stream',
    trend: '/api/trend',
    export: '/api/export',
    aiAsk: '/api/ai/ask',
    aiStatus: '/api/ai/status',
    profile: '/auth/profile',
    password: '/auth/password'
};

// 页面跳转与表单提交地址(模板注入优先,硬编码回退)
export const PAGE_URLS = {
    captcha: window.captchaUrl || '/auth/captcha',
    login: window.loginUrl || '/auth/login',
    register: window.registerUrl || '/auth/register',
    dashboard: window.dashboardUrl || '/dashboard',
    logout: window.logoutUrl || '/auth/logout',
    loginPage: '/auth/login_page'
};
