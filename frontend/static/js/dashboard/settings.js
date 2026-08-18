// ---------- 用户设置模态框逻辑 ----------
import { showToast } from '../utils/toast.js';
import { API } from '../utils/api.js';

let currentUserProfile = null;

async function fetchUserProfile() {
    try {
        const response = await fetch(API.profile);
        if (!response.ok) throw new Error('获取用户信息失败');
        const data = await response.json();
        if (data.code === 0) {
            currentUserProfile = data.data;
            document.getElementById('currentUsername').value = data.data.username;
        }
    } catch (err) {
        console.error('获取用户信息失败:', err);
    }
}

// 导出供 main.js 组合根接线(头像下拉「用户设置」入口),settings.js 与 chrome.js 互不引用
export function openSettingsModal() {
    fetchUserProfile();
    switchSettingsTab('profile'); // 每次打开回到「用户信息」页
    const modal = document.getElementById('settingsModal');
    if (modal) {
        modal.style.display = 'flex';
        document.getElementById('closeSettingsModalBtn')?.focus();
    }
}

export function closeSettingsModal() {
    const modal = document.getElementById('settingsModal');
    if (modal) modal.style.display = 'none';
}

function switchSettingsTab(tabName) {
    document.querySelectorAll('.settings-nav-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.settings-panel').forEach(panel => panel.classList.remove('active'));

    const btn = document.querySelector(`[data-tab="${tabName}"]`);
    const panel = document.getElementById(`panel-${tabName}`);

    if (btn) btn.classList.add('active');
    if (panel) panel.classList.add('active');
}

async function saveUsername() {
    const newUsername = document.getElementById('newUsername').value.trim();

    if (!newUsername) {
        showToast('修改失败', '请输入新用户名', 'warning');
        return;
    }

    if (newUsername.length < 3 || newUsername.length > 20) {
        showToast('修改失败', '用户名长度需在3-20字符之间', 'warning');
        return;
    }

    if (newUsername === currentUserProfile?.username) {
        showToast('修改失败', '新用户名与当前用户名相同', 'warning');
        return;
    }

    try {
        const response = await fetch(API.profile, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ new_username: newUsername })
        });

        const data = await response.json();

        if (data.code === 0) {
            showToast('修改成功', '用户名已更新', 'info');
            currentUserProfile.username = newUsername;
            document.getElementById('currentUsername').value = newUsername;
            document.getElementById('newUsername').value = '';

            // 同步顶栏用户菜单:下拉框用户名 + 大小头像首字 + 无障碍标签
            const firstChar = newUsername.charAt(0).toUpperCase();
            document.getElementById('userDropdownName').innerText = newUsername;
            document.getElementById('userAvatarLetter').innerText = firstChar;
            document.getElementById('userAvatarLarge').innerText = firstChar;
            document.getElementById('userAvatarBtn').setAttribute('aria-label', `打开用户菜单，当前用户 ${newUsername}`);
        } else {
            showToast('修改失败', data.message, 'warning');
        }
    } catch (err) {
        showToast('修改失败', '网络错误，请稍后重试', 'warning');
    }
}

async function savePassword() {
    const oldPassword = document.getElementById('oldPassword').value.trim();
    const newPassword = document.getElementById('newPassword').value.trim();
    const confirmPassword = document.getElementById('confirmPassword').value.trim();

    if (!oldPassword || !newPassword) {
        showToast('修改失败', '原密码和新密码不能为空', 'warning');
        return;
    }

    if (newPassword !== confirmPassword) {
        showToast('修改失败', '两次输入的新密码不一致', 'warning');
        return;
    }

    if (newPassword.length < 6) {
        showToast('修改失败', '新密码长度至少6位', 'warning');
        return;
    }

    try {
        const response = await fetch(API.password, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                old_password: oldPassword,
                new_password: newPassword,
                confirm_password: confirmPassword
            })
        });

        const data = await response.json();

        if (data.code === 0) {
            showToast('修改成功', '密码已更新，请重新登录', 'info');
            document.getElementById('oldPassword').value = '';
            document.getElementById('newPassword').value = '';
            document.getElementById('confirmPassword').value = '';
            closeSettingsModal();
        } else {
            showToast('修改失败', data.message, 'warning');
        }
    } catch (err) {
        showToast('修改失败', '网络错误，请稍后重试', 'warning');
    }
}

export function initSettings() {
    // 齿轮按钮保留为系统设置占位(后续扩展),当前仅提示
    document.getElementById('settingsBtn')?.addEventListener('click', () => {
        showToast('提示', '系统设置开发中，敬请期待', 'info');
    });
    document.getElementById('closeSettingsModalBtn')?.addEventListener('click', closeSettingsModal);

    window.addEventListener('click', (e) => {
        const modal = document.getElementById('settingsModal');
        if (e.target === modal) closeSettingsModal();
    });

    document.querySelectorAll('.settings-nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            switchSettingsTab(btn.dataset.tab);
        });
    });

    document.getElementById('saveUsernameBtn')?.addEventListener('click', saveUsername);
    document.getElementById('savePasswordBtn')?.addEventListener('click', savePassword);
}
