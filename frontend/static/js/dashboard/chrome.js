// ---------- 侧边栏折叠 / 顶部用户菜单 / 退出登录 ----------
import { PAGE_URLS } from '../utils/api.js';

// 侧边栏折叠/展开(状态记忆在 localStorage('sidebarCollapsed'))
function initSidebarToggle() {
    const sidebar = document.querySelector('.sidebar');
    const btn = document.getElementById('sidebarToggleBtn');
    if (!sidebar || !btn) return;

    const stored = () => { try { return localStorage.getItem('sidebarCollapsed') === '1'; } catch { return false; } };
    const apply = (collapsed) => {
        sidebar.classList.toggle('collapsed', collapsed);
        btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        btn.title = collapsed ? '展开侧边栏' : '收起侧边栏';
    };

    apply(stored());

    btn.addEventListener('click', () => {
        const collapsed = sidebar.classList.toggle('collapsed');
        apply(collapsed);
        try { localStorage.setItem('sidebarCollapsed', collapsed ? '1' : '0'); } catch { }
    });

    // 移动端(≤768px)无折叠形态:切回桌面时恢复记忆的折叠态
    const mq = window.matchMedia('(max-width: 768px)');
    const onMq = (e) => apply(e.matches ? false : stored());
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else mq.addListener(onMq);
}

// 顶部用户头像下拉菜单
// 桌面端悬停/键盘聚焦由 CSS(:hover / :focus-within)打开;
// 点击切换 .open 主要服务触屏设备,也作为桌面端的手动开关
function initUserMenu() {
    const menu = document.getElementById('userMenu');
    const btn = document.getElementById('userAvatarBtn');
    if (!menu || !btn) return;

    const setOpen = (open) => {
        menu.classList.toggle('open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    btn.addEventListener('click', () => setOpen(!menu.classList.contains('open')));

    // 点击菜单外部任意处收起(登出按钮在菜单内,不触发收起)
    document.addEventListener('click', (e) => {
        if (!menu.contains(e.target)) setOpen(false);
    });
}

export function closeUserMenu() {
    const menu = document.getElementById('userMenu');
    const btn = document.getElementById('userAvatarBtn');
    if (menu) menu.classList.remove('open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

// 退出登录(原模板内联脚本迁入,logoutUrl 由模板 url_for 注入)
async function handleLogout() {
    try {
        const response = await fetch(PAGE_URLS.logout, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        const data = await response.json();
        if (data.code === 0) {
            window.location.href = PAGE_URLS.loginPage;
        }
    } catch (error) {
        console.error('Logout failed:', error);
        window.location.href = PAGE_URLS.loginPage;
    }
}

export function initChrome() {
    initSidebarToggle();
    initUserMenu();
    document.getElementById('logoutBtn')?.addEventListener('click', handleLogout);
}
