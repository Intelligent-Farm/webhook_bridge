import { createLocalId } from '../../lib/id';
import { useEffect, useRef, useState } from 'react';
import { Send, Sparkles, Square } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { aiApi } from '../../api/ai';
import type { AIStatus } from '../../api/ai';
import { errorMessage, isCancelled } from '../../lib/errors';
import type { ChatMessage } from '../../types';
export function ChatPanel({ messages, onMessages }: { messages: ChatMessage[]; onMessages: (messages: ChatMessage[]) => void }) {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);
  const [status, setStatus] = useState<AIStatus | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    setError('');
    aiApi.getStatus().then(result => { if (active) setStatus(result.data); }).catch(e => { if (active) setError(errorMessage(e)); });
    return () => { active = false; controller.current?.abort(); };
  }, [revision]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [messages, busy]);
  async function send(text = question) {
    if (!text.trim() || busy || controller.current || !status?.configured) return;
    const current = new AbortController();
    controller.current = current;
    const next: ChatMessage[] = [...messages, { id: createLocalId(), role: 'user', content: text.trim(), timestamp: new Date().toISOString() }];
    onMessages(next); setQuestion(''); setBusy(true); setQueued(false); setError('');
    try {
      const response = await aiApi.ask({ question: text.trim(), history: messages.filter(message => !message.isError).slice(-6).map(({ role, content }) => ({ role, content })) }, {
        signal: current.signal, timeoutMs: ((status.request_timeout_seconds ?? 130) + 20) * 1000,
        onQueued: () => setQueued(true),
      });
      if (response.code !== 0 || !response.data) throw new Error(response.message || '未收到 AI 回复');
      if (!current.signal.aborted) onMessages([...next, { id: createLocalId(), role: 'assistant', content: response.data.response, timestamp: new Date().toISOString() }]);
    } catch (e) {
      if (!isCancelled(e)) setError(errorMessage(e));
    } finally { if (controller.current === current) { controller.current = null; setBusy(false); setQueued(false); } }
  }
  return <div className="chat-panel"><div className="chat-messages" aria-live="polite">{!messages.length && <div className="chat-welcome"><span className="assistant-icon"><Sparkles size={30} /></span><h3>一起读懂温室的变化</h3><p>结合最近一次传感器读数，分析环境状态与农事建议。</p><div className="suggestions">{['分析当前温室环境', '土壤湿度需要调整吗？', '有哪些需要优先关注的问题？'].map(text => <button key={text} disabled={!status?.configured || busy} onClick={() => void send(text)}>{text}</button>)}</div></div>}{messages.map(message => <article key={message.id} className={`chat-message ${message.role}`}><small>{message.role === 'user' ? '你' : '农事助手'}</small><div className="markdown"><ReactMarkdown>{message.content}</ReactMarkdown></div></article>)}{busy && <p className="muted" role="status">{queued ? '正在排队，稍后自动重试…' : '正在分析当前环境…'}</p>}<div ref={bottom} /></div>
    {status && !status.configured && <p className="error-box">AI 服务尚未配置，请联系管理员设置服务密钥。</p>}
    {error && <div className="error-box" role="alert">{error}{!status && <button className="button small" onClick={() => setRevision(v => v + 1)}>重新连接</button>}</div>}
    <form className="chat-compose" onSubmit={e => { e.preventDefault(); void send(); }}><label className="sr-only" htmlFor="ai-question">向农事助手提问</label><textarea id="ai-question" value={question} onChange={e => setQuestion(e.target.value)} maxLength={500} rows={3} placeholder="描述你的问题…" disabled={!status?.configured} /><div className="compose-footer"><span>{question.length}/500 · 建议仅供参考</span>{busy ? <button className="button" type="button" onClick={() => controller.current?.abort()}><Square size={14} />停止等待</button> : <button className="button primary" disabled={!question.trim() || !status?.configured}><Send size={16} />发送</button>}</div></form>
  </div>;
}
