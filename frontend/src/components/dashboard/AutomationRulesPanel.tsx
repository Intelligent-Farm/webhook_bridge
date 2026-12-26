import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { automationApi } from '../../api/devices';
import type {
  AutomationConfig,
  AutomationDirection,
  AutomationMode,
  AutomationRule,
  AutomationRuleDraft,
  DeviceName,
} from '../../api/devices';
import { DEVICE_LABELS } from '../../hooks/useDeviceControl';
import { errorMessage } from '../../lib/errors';
import { METRICS, SENSOR_KEYS } from '../../lib/sensors';
import type { SensorKey } from '../../types';

const DEVICE_OPTIONS: Array<{ value: DeviceName; label: string }> = [
  { value: 'pump', label: DEVICE_LABELS.pump },
  { value: 'fan', label: DEVICE_LABELS.fan },
  { value: 'light', label: DEVICE_LABELS.light },
  { value: 'valve', label: DEVICE_LABELS.valve },
  { value: 'relay', label: DEVICE_LABELS.relay },
];

const DEFAULT_DRAFT: AutomationRuleDraft = {
  name: '自定义联动规则',
  metric: 'air_humi',
  device: 'valve',
  direction: 'below',
  trigger_threshold: 40,
  release_threshold: 60,
  enabled: true,
  cooldown_seconds: 15,
};

function formatRuleTime(value: string | null) {
  if (!value) return '尚未触发';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function hysteresisHint(rule: Pick<AutomationRule, 'direction' | 'trigger_threshold' | 'release_threshold' | 'metric'>) {
  const unit = METRICS[rule.metric]?.unit ?? '';
  const trig = rule.trigger_threshold;
  const rel = rule.release_threshold;
  if (!Number.isFinite(trig) || !Number.isFinite(rel)) {
    return { valid: false, text: '请输入有效的开启与关闭阈值' };
  }
  if (rule.direction === 'below') {
    if (trig >= rel) {
      return { valid: false, text: `低值触发要求开启阈值（${trig}）< 关闭阈值（${rel}）` };
    }
    return {
      valid: true,
      text: `< ${trig}${unit} 开启 · > ${rel}${unit} 关闭（回差防抖区间 ${trig}~${rel}${unit}）`,
    };
  }
  if (trig <= rel) {
    return { valid: false, text: `高值触发要求开启阈值（${trig}）> 关闭阈值（${rel}）` };
  }
  return {
    valid: true,
    text: `> ${trig}${unit} 开启 · < ${rel}${unit} 关闭（回差防抖区间 ${rel}~${trig}${unit}）`,
  };
}

interface AutomationRulesPanelProps {
  onSaved: (config: AutomationConfig) => void;
  onClose: () => void;
}

export function AutomationRulesPanel({ onSaved, onClose }: AutomationRulesPanelProps) {
  const [mode, setMode] = useState<AutomationMode>('manual');
  const [rules, setRules] = useState<AutomationRule[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [draft, setDraft] = useState<AutomationRuleDraft>(DEFAULT_DRAFT);
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const config = await automationApi.getConfig(controller.signal);
      if (!controller.signal.aborted) {
        setMode(config.mode);
        setRules(config.rules);
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(errorMessage(reason));
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const updateRule = (id: number, patch: Partial<AutomationRule>) => {
    setRules(previous => (previous ?? []).map(item => (item.id === id ? { ...item, ...patch } : item)));
  };

  async function handleModeSwitch(nextMode: AutomationMode) {
    if (saving || nextMode === mode) return;
    setSaving(true);
    setError('');
    try {
      const updated = await automationApi.setMode(nextMode);
      setMode(updated.mode);
      setRules(updated.rules);
      onSaved(updated);
      toast.success(nextMode === 'auto' ? '已切换为自动联动模式' : '已切换为手动控制模式');
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveRules() {
    if (!rules || !rules.length || saving) return;
    for (const rule of rules) {
      const check = hysteresisHint(rule);
      if (!check.valid) {
        setError(`规则「${rule.name || '未命名'}」：${check.text}`);
        return;
      }
    }
    setSaving(true);
    setError('');
    try {
      const updated = await automationApi.saveRules(rules);
      setMode(updated.mode);
      setRules(updated.rules);
      onSaved(updated);
      toast.success('智能联动规则已保存');
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateRule() {
    const check = hysteresisHint(draft);
    if (!check.valid) {
      setError(`新增规则：${check.text}`);
      return;
    }
    setAdding(true);
    setError('');
    try {
      const response = await automationApi.createRule(draft);
      setRules(response.config.rules);
      setMode(response.config.mode);
      onSaved(response.config);
      setDraft(DEFAULT_DRAFT);
      setShowAddForm(false);
      toast.success(`已添加规则「${response.data.name}」`);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setAdding(false);
    }
  }

  async function handleDeleteRule(rule: AutomationRule) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await automationApi.deleteRule(rule.id);
      setRules(updated.rules);
      setMode(updated.mode);
      onSaved(updated);
      toast.success(`已删除规则「${rule.name}」`);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  const draftHint = hysteresisHint(draft);

  return (
    <div className="alert-dialog-body automation-dialog-body">
      <div className="automation-mode-bar">
        <div>
          <strong>控制模式</strong>
          <p className="muted">
            开启自动模式后，每次传感器上报将按下方阈值规则自动执行联动；开启与关闭阈值之间保留回差死区，防止继电器在临界点反复通断。
          </p>
        </div>
        <div className="mode-toggle" role="group" aria-label="弹窗内控制模式切换">
          <button
            type="button"
            className={mode === 'manual' ? 'is-active' : ''}
            aria-pressed={mode === 'manual'}
            disabled={saving}
            onClick={() => void handleModeSwitch('manual')}
          >
            手动模式
          </button>
          <button
            type="button"
            className={mode === 'auto' ? 'is-active' : ''}
            aria-pressed={mode === 'auto'}
            disabled={saving}
            onClick={() => void handleModeSwitch('auto')}
          >
            自动模式
          </button>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
          <button type="button" className="text-button" onClick={() => void load()}>重新加载</button>
        </div>
      )}

      {loading && !rules ? (
        <div className="empty-state">正在加载联动规则…</div>
      ) : (
        <form
          onSubmit={event => {
            event.preventDefault();
            void handleSaveRules();
          }}
        >
          <div className="automation-toolbar">
            <span className="muted">共 {rules?.length ?? 0} 条联动规则（已启用 {(rules ?? []).filter(r => r.enabled).length} 条）</span>
            <button
              type="button"
              className="button small"
              disabled={saving || adding}
              onClick={() => setShowAddForm(prev => !prev)}
            >
              <Plus size={14} />
              {showAddForm ? '收起新增' : '新增规则'}
            </button>
          </div>

          {showAddForm && (
            <fieldset className="alert-rule automation-draft-card" disabled={adding}>
              <legend>新增自定义规则</legend>
              <div className="automation-fields-row">
                <label>
                  规则名称
                  <input
                    type="text"
                    maxLength={64}
                    value={draft.name}
                    aria-label="新增规则名称"
                    onChange={e => setDraft(prev => ({ ...prev, name: e.target.value }))}
                  />
                </label>
                <label>
                  监测指标
                  <select
                    aria-label="新增规则监测指标"
                    value={draft.metric}
                    onChange={e => setDraft(prev => ({ ...prev, metric: e.target.value as SensorKey }))}
                  >
                    {SENSOR_KEYS.map(key => (
                      <option key={key} value={key}>{METRICS[key].name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  目标设备
                  <select
                    aria-label="新增规则目标设备"
                    value={draft.device}
                    onChange={e => setDraft(prev => ({ ...prev, device: e.target.value as DeviceName }))}
                  >
                    {DEVICE_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  触发方向
                  <select
                    aria-label="新增规则触发方向"
                    value={draft.direction}
                    onChange={e => setDraft(prev => ({ ...prev, direction: e.target.value as AutomationDirection }))}
                  >
                    <option value="below">低值开启 / 高值关闭</option>
                    <option value="above">高值开启 / 低值关闭</option>
                  </select>
                </label>
              </div>
              <div className="automation-thresholds-row">
                <label>
                  开启阈值（{METRICS[draft.metric].unit || '数值'}）
                  <input
                    type="number"
                    step="any"
                    value={Number.isFinite(draft.trigger_threshold) ? draft.trigger_threshold : ''}
                    aria-label="新增规则开启阈值"
                    onChange={e => setDraft(prev => ({ ...prev, trigger_threshold: Number(e.target.value) }))}
                  />
                </label>
                <label>
                  关闭阈值（{METRICS[draft.metric].unit || '数值'}）
                  <input
                    type="number"
                    step="any"
                    value={Number.isFinite(draft.release_threshold) ? draft.release_threshold : ''}
                    aria-label="新增规则关闭阈值"
                    onChange={e => setDraft(prev => ({ ...prev, release_threshold: Number(e.target.value) }))}
                  />
                </label>
                <label>
                  防抖冷却（秒）
                  <input
                    type="number"
                    min={0}
                    max={3600}
                    step={1}
                    value={draft.cooldown_seconds}
                    aria-label="新增规则冷却秒数"
                    onChange={e => setDraft(prev => ({ ...prev, cooldown_seconds: Math.max(0, Math.round(Number(e.target.value))) }))}
                  />
                </label>
              </div>
              <p className={draftHint.valid ? 'automation-hint' : 'error-text'}>{draftHint.text}</p>
              <div className="alert-dialog-actions">
                <button type="button" className="button small" onClick={() => setShowAddForm(false)}>取消</button>
                <button
                  type="button"
                  className="button primary small"
                  disabled={adding || !draftHint.valid}
                  onClick={() => void handleCreateRule()}
                >
                  {adding ? '正在添加…' : '确认添加'}
                </button>
              </div>
            </fieldset>
          )}

          {!rules?.length ? (
            <div className="empty-state">暂无联动规则，点击上方“新增规则”创建。</div>
          ) : (
            <div className="automation-rules-grid">
              {rules.map(rule => {
                const hint = hysteresisHint(rule);
                const unit = METRICS[rule.metric]?.unit || '数值';
                return (
                  <fieldset className="alert-rule automation-rule-card" key={rule.id} disabled={saving}>
                    <legend>{rule.name || `规则 #${rule.id}`}</legend>
                    <div className="automation-card-top">
                      <label className="alert-checkbox">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          aria-label={`启用${rule.name}`}
                          onChange={e => updateRule(rule.id, { enabled: e.target.checked })}
                        />
                        启用规则
                      </label>
                      <button
                        type="button"
                        className="icon-button"
                        title={`删除${rule.name}`}
                        aria-label={`删除${rule.name}`}
                        onClick={() => void handleDeleteRule(rule)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <div className="automation-fields-row">
                      <label>
                        规则名称
                        <input
                          type="text"
                          required
                          maxLength={64}
                          value={rule.name}
                          aria-label={`${rule.name}名称`}
                          onChange={e => updateRule(rule.id, { name: e.target.value })}
                        />
                      </label>
                      <label>
                        监测指标
                        <select
                          aria-label={`${rule.name}监测指标`}
                          value={rule.metric}
                          onChange={e => updateRule(rule.id, { metric: e.target.value as SensorKey })}
                        >
                          {SENSOR_KEYS.map(key => (
                            <option key={key} value={key}>{METRICS[key].name}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        联动设备
                        <select
                          aria-label={`${rule.name}联动设备`}
                          value={rule.device}
                          onChange={e => updateRule(rule.id, { device: e.target.value as DeviceName })}
                        >
                          {DEVICE_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        触发方向
                        <select
                          aria-label={`${rule.name}触发方向`}
                          value={rule.direction}
                          onChange={e => updateRule(rule.id, { direction: e.target.value as AutomationDirection })}
                        >
                          <option value="below">低值开启 / 高值关闭</option>
                          <option value="above">高值开启 / 低值关闭</option>
                        </select>
                      </label>
                    </div>

                    <div className="automation-thresholds-row">
                      <label>
                        开启阈值（{unit}）
                        <input
                          type="number"
                          required
                          step="any"
                          value={Number.isFinite(rule.trigger_threshold) ? rule.trigger_threshold : ''}
                          aria-label={`${rule.name}开启阈值`}
                          onChange={e => updateRule(rule.id, { trigger_threshold: Number(e.target.value) })}
                        />
                      </label>
                      <label>
                        关闭阈值（{unit}）
                        <input
                          type="number"
                          required
                          step="any"
                          value={Number.isFinite(rule.release_threshold) ? rule.release_threshold : ''}
                          aria-label={`${rule.name}关闭阈值`}
                          onChange={e => updateRule(rule.id, { release_threshold: Number(e.target.value) })}
                        />
                      </label>
                      <label>
                        防抖冷却（秒）
                        <input
                          type="number"
                          required
                          min={0}
                          max={3600}
                          step={1}
                          value={rule.cooldown_seconds}
                          aria-label={`${rule.name}冷却秒数`}
                          onChange={e => updateRule(rule.id, { cooldown_seconds: Math.max(0, Math.round(Number(e.target.value))) })}
                        />
                      </label>
                    </div>

                    <p className={hint.valid ? 'automation-hint' : 'error-text'}>{hint.text}</p>
                    <p className="muted small-text">
                      最近触发：{formatRuleTime(rule.last_triggered_at)}
                    </p>
                  </fieldset>
                );
              })}
            </div>
          )}

          <div className="alert-dialog-actions">
            <button type="button" className="button" onClick={onClose}>取消</button>
            <button
              type="submit"
              className="button primary"
              disabled={saving || !rules?.length}
            >
              {saving ? '正在保存…' : '保存规则'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
