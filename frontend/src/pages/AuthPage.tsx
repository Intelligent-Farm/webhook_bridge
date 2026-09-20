import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Leaf, ArrowUpRight, Sprout } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { authApi } from '../api/auth';
import { errorMessage } from '../lib/errors';
import { ThemeToggle } from '../components/ThemeToggle';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const auth = useAuth();
  const register = mode === 'register';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [captcha, setCaptcha] = useState('');
  const [captchaVersion, setCaptchaVersion] = useState(0);
  const [captchaUrl, setCaptchaUrl] = useState(authApi.getCaptchaUrl);
  const [captchaError, setCaptchaError] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function refreshCaptcha() {
    setCaptchaVersion(value => value + 1);
    setCaptchaUrl(authApi.getCaptchaUrl());
    setCaptchaError(false);
    setCaptcha('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (register && password !== confirm) { setError('两次输入的密码不一致'); return; }
    setBusy(true); setError('');
    try {
      await auth[mode]({ username: username.trim(), password, captcha });
    } catch (e) { setError(errorMessage(e)); refreshCaptcha(); }
    finally { setBusy(false); }
  }
  if (auth.user) return <Navigate to="/dashboard" replace />;
  return <main className="auth-shell">
    <section className="auth-story">
      <Link to="/" className="brand"><span className="brand-mark"><Leaf size={24} /></span><span>智农云枢<small>AGROPULSE</small></span></Link>
      <div className="auth-intro"><div className="eyebrow">从每一次感知，到每一季生长</div><h1>让生长，<br />有据可循。</h1><p>连接温室里的每一次变化，<br />让环境数据成为日常管理的依据。</p><div className="auth-illustration" aria-hidden="true"><Sprout strokeWidth={0.8} /><div className="plant-ring" /></div></div>
      <div className="auth-caption">智慧农业监测系统 <span>感知 · 分析 · 决策</span></div>
    </section>
    <section className="auth-form-area"><div className="auth-theme"><ThemeToggle /></div><div className="auth-form-card">
      <div className="eyebrow">欢迎来到智农云枢</div><h2>{register ? '创建你的账户' : '登录监测工作台'}</h2><p className="muted">{register ? '注册后即可查看温室环境与实时变化。' : '查看实时读数，掌握温室当前状态。'}</p>
      <form onSubmit={submit}>
        <label>用户名<input name="username" value={username} onChange={e => setUsername(e.target.value)} required minLength={register ? 3 : 1} maxLength={register ? 20 : 50} autoComplete="username" placeholder="请输入用户名" /></label>
        <label>密码<input name="password" type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={register ? 6 : 1} autoComplete={register ? 'new-password' : 'current-password'} placeholder={register ? '至少 6 位密码' : '请输入密码'} /></label>
        {register && <label>确认密码<input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required autoComplete="new-password" placeholder="再次输入密码" /></label>}
        <label>验证码<div className="captcha-row"><input aria-label="验证码" name="captcha" value={captcha} onChange={e => setCaptcha(e.target.value)} required maxLength={4} autoComplete="off" placeholder="图中 4 位字符" /><button type="button" className="captcha" onClick={refreshCaptcha} aria-label="刷新验证码"><img src={`${captchaUrl}&v=${captchaVersion}`} alt="图形验证码" onError={() => setCaptchaError(true)} /></button></div></label>
        {captchaError && <p className="error-text">验证码加载失败，请检查后端服务后点击图片重试。</p>}
        {error && <p className="error-box" role="alert">{error}</p>}
        <button className="button primary auth-submit" type="submit" disabled={busy || auth.loading}>{busy ? '正在提交…' : register ? '注册' : '登录'}<ArrowUpRight size={18} /></button>
      </form>
      <p className="auth-switch">{register ? '已有账户？' : '还没有账户？'} <Link to={register ? '/login' : '/register'}>{register ? '返回登录' : '创建账户'}</Link></p>
    </div><p className="auth-footer">以数据守护生长</p></section>
  </main>;
}
