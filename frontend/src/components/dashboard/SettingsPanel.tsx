import { useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import { authApi } from '../../api/auth';
import { useAuth } from '../../hooks/useAuth';
import { errorMessage } from '../../lib/errors';
export function SettingsPanel() {
  const { user, refreshProfile } = useAuth();
  const [username, setUsername] = useState(user?.username ?? '');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent, password: boolean) {
    event.preventDefault();
    if (busy) return;
    if (password && newPassword !== confirm) { setError('两次输入的新密码不一致'); return; }
    setBusy(true); setError('');
    try {
      const result = password ? await authApi.changePassword(oldPassword, newPassword, confirm) : await authApi.updateProfile(username.trim());
      if (result.code !== 0) throw new Error(result.message);
      if (password) { setOldPassword(''); setNewPassword(''); setConfirm(''); }
      else await refreshProfile();
      toast.success(password ? '密码已更新' : '用户名已更新');
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return <div className="settings-panel">{error && <p className="error-box" role="alert">{error}</p>}<form onSubmit={e => void save(e, false)}><h3>个人资料</h3><p className="muted">更新登录和页面展示使用的用户名。</p><label>用户名<input value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={20} autoComplete="username" /></label><button className="button primary" disabled={busy}>保存资料</button></form><form onSubmit={e => void save(e, true)}><h3>修改密码</h3><label>原密码<input type="password" value={oldPassword} onChange={e => setOldPassword(e.target.value)} required autoComplete="current-password" /></label><label>新密码<input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} required minLength={6} autoComplete="new-password" /></label><label>确认新密码<input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required minLength={6} autoComplete="new-password" /></label><button className="button primary" disabled={busy}>更新密码</button></form></div>;
}
